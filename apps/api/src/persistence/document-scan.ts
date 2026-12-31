// Scanning stored documents for viruses (W4.2).
// Design: docs/11-Build-Packs/document-management/r1/
//
// A file becomes available only on a definite "clean". Everything uncertain
// leaves it waiting: no scanner, old signatures, no storage, a file that will
// not open. A claim is a lease plus an attempt number. When a run dies, its
// lease ends and another run takes the file; if the first then comes back, its
// attempt number is old and its result is ignored.

import { createHash } from "node:crypto";

import type { DocumentScanner, DocumentScannerStatus, DocumentScanResult, DocumentStore } from "@tovaryn/contracts";
import type { Pool } from "pg";

import { hasRoom, type DocumentSpace } from "../documents-config.js";
import { DocumentIntegrityError, openFile, type MasterKeys } from "../domain/document-crypto.js";
import type { ContentState } from "../domain/document.js";
import { runInTransaction } from "./case-support.js";
import { recordDocumentChange } from "./document-changes.js";

const SOURCE = "tovaryn-document-scan-worker";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Longer than fetching and scanning one file can take (10 s and 90 s). */
export const SCAN_LEASE_MS = 5 * MINUTE;
export const UPLOAD_WAIT_MS = 24 * HOUR;
export const SIGNATURES_OLD_MS = 48 * HOUR;
export const SIGNATURES_TOO_OLD_MS = 7 * 24 * HOUR;
export const OLDEST_WAIT_ALERT_MS = 15 * MINUTE;

/** 30 seconds, doubling, at most an hour. */
export function retryDelayMs(attempt: number): number {
  return Math.min(HOUR, 30_000 * 2 ** Math.min(attempt - 1, 10));
}

export type ScanAlert =
  | "scanner_not_ready"
  | "signatures_old"
  | "signatures_too_old"
  | "oldest_wait"
  | "file_not_opened"
  | "storage_failed"
  | "space_low";

export interface ScanBatchSummary {
  abandoned: number;
  available: number;
  quarantined: number;
  refused: number;
  retried: number;
  /** Results ignored because another run had taken the file over. */
  lost: number;
  waiting: number;
  oldestWaitMs: number;
  signaturesAgeMs: number | null;
  /** Conditions that hold now. A quarantine is in `findings`. */
  alerts: ScanAlert[];
  findings: Array<{ tenantId: string; versionId: string; contentState: ContentState; name: string }>;
  problems: Array<{ versionId: string; attempt: number; reason: string }>;
}

export interface ScanBatchOptions {
  store: Pick<DocumentStore, "get">;
  keys: MasterKeys;
  space?: DocumentSpace;
  scanner: DocumentScanner;
  batchLimit: number;
  now?: () => Date;
  /** Asked between files, so shutting down waits for one file at most. */
  stopping?: () => boolean;
}

interface Claim {
  id: string;
  tenant_id: string;
  document_id: string;
  object_key: string;
  size_bytes: string;
  sha256: Buffer;
  key_id: string;
  wrapped_key: Buffer;
  nonce: Buffer;
  scan_attempts: number;
}

const STATES = {
  clean: { contentState: "AVAILABLE", scanResult: "CLEAN", action: "document.scan_passed" },
  malware: { contentState: "QUARANTINED", scanResult: "MALWARE", action: "document.quarantined" },
  uncheckable: { contentState: "REFUSED", scanResult: "UNCHECKABLE", action: "document.scan_refused" }
} as const;

function failure(error: unknown): { name: string; type: string } {
  const { name, type } = (error ?? {}) as { name?: unknown; type?: unknown };
  return { name: typeof name === "string" ? name : "UnknownError", type: typeof type === "string" ? type : "unknown" };
}

/** Uploads that never got their file. */
async function closeUnfinished(pool: Pool, now: Date, limit: number): Promise<number> {
  return runInTransaction(pool, async (client) => {
    const { rows } = await client.query<{ id: string; tenant_id: string; document_id: string }>(
      `UPDATE document_version SET content_state = 'ABANDONED'
        WHERE id IN (SELECT id FROM document_version
                      WHERE content_state = 'AWAITING_CONTENT' AND created_at < $1
                      ORDER BY created_at LIMIT $2 FOR UPDATE SKIP LOCKED)
          AND content_state = 'AWAITING_CONTENT'
        RETURNING id, tenant_id, document_id`,
      [new Date(now.getTime() - UPLOAD_WAIT_MS), limit]
    );
    for (const row of rows) {
      await recordDocumentChange(client, {
        actor: { type: "SERVICE", id: SOURCE }, source: SOURCE,
        tenantId: row.tenant_id, documentId: row.document_id, versionId: row.id,
        action: "document.upload_abandoned", contentState: "ABANDONED",
        at: now.toISOString(), correlationId: row.id, metadata: {}
      });
    }
    return rows.length;
  });
}

async function claimNext(pool: Pool, now: Date): Promise<Claim | null> {
  const { rows } = await pool.query<Claim>(
    `UPDATE document_version
        SET scan_lease_until = $2, scan_attempts = scan_attempts + 1
      WHERE id = (SELECT id FROM document_version
                   WHERE content_state = 'SCANNING' AND scan_due_at <= $1
                     AND (scan_lease_until IS NULL OR scan_lease_until <= $1)
                   ORDER BY scan_due_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id, tenant_id, document_id, object_key, size_bytes, sha256, key_id, wrapped_key, nonce, scan_attempts`,
    [now, new Date(now.getTime() + SCAN_LEASE_MS)]
  );
  return rows[0] ?? null;
}

async function release(pool: Pool, claim: Claim, dueAt: Date): Promise<void> {
  await pool.query(
    `UPDATE document_version SET scan_lease_until = NULL, scan_due_at = $3
      WHERE id = $1 AND content_state = 'SCANNING' AND scan_attempts = $2`,
    [claim.id, claim.scan_attempts, dueAt]
  );
}

/** False when another run has taken the file over. */
async function recordResult(
  pool: Pool, claim: Claim, result: DocumentScanResult, status: DocumentScannerStatus, now: Date
): Promise<boolean> {
  const { contentState, scanResult, action } = STATES[result.verdict];
  return runInTransaction(pool, async (client) => {
    const { rowCount } = await client.query(
      `UPDATE document_version
          SET content_state = $3, scan_result = $4, scan_engine = $5, scan_signatures = $6, scanned_at = $7,
              scan_lease_until = NULL
        WHERE id = $1 AND content_state = 'SCANNING' AND scan_attempts = $2`,
      [claim.id, claim.scan_attempts, contentState, scanResult, status.engine, status.signatures, now]
    );
    if (rowCount !== 1) return false;
    await recordDocumentChange(client, {
      actor: { type: "SERVICE", id: SOURCE }, source: SOURCE,
      tenantId: claim.tenant_id, documentId: claim.document_id, versionId: claim.id,
      action, contentState, at: now.toISOString(), correlationId: claim.id,
      eventType: result.verdict === "malware" ? "SECURITY" : "BUSINESS_CONTROL",
      metadata: {
        scan_engine: status.engine,
        scan_signatures: status.signatures,
        ...(result.verdict === "clean" ? {} : { found: result.name })
      }
    });
    return true;
  });
}

export async function scanDocuments(pool: Pool, options: ScanBatchOptions): Promise<ScanBatchSummary> {
  const { store, keys, scanner, batchLimit } = options;
  const now = options.now ?? (() => new Date());
  const alerts = new Set<ScanAlert>();
  const summary: ScanBatchSummary = {
    abandoned: await closeUnfinished(pool, now(), batchLimit),
    available: 0, quarantined: 0, refused: 0, retried: 0, lost: 0,
    waiting: 0, oldestWaitMs: 0, signaturesAgeMs: null, alerts: [], findings: [], problems: []
  };

  let status: DocumentScannerStatus | null = null;
  try {
    status = await scanner.status();
    const age = now().getTime() - status.signaturesAt.getTime();
    summary.signaturesAgeMs = age;
    if (age > SIGNATURES_OLD_MS) alerts.add("signatures_old");
    if (age > SIGNATURES_TOO_OLD_MS) {
      alerts.add("signatures_too_old");
      status = null;
    }
  } catch (error) {
    status = null;
    alerts.add("scanner_not_ready");
    summary.problems.push({ versionId: "", attempt: 0, reason: `scanner_${failure(error).type}` });
  }

  let trusted = false;
  for (let taken = 0; status !== null && taken < batchLimit && options.stopping?.() !== true; taken += 1) {
    const claim = await claimNext(pool, now());
    if (claim === null) break;
    try {
      // Before the first file of each batch, and after any trouble: a scanner that misses known samples
      // would call everything clean.
      if (!trusted) await scanner.selfCheck();
      trusted = true;

      const size = Number(claim.size_bytes);
      const sealed = await store.get(claim.object_key, size + 16);
      const file = openFile(keys, claim.tenant_id, claim.id, {
        bytes: sealed, keyId: claim.key_id, wrappedKey: claim.wrapped_key, nonce: claim.nonce
      });
      if (!createHash("sha256").update(file).digest().equals(claim.sha256)) throw new DocumentIntegrityError();

      const result = await scanner.scan(file);
      if (!(await recordResult(pool, claim, result, status, now()))) {
        summary.lost += 1;
        continue;
      }
      const { contentState } = STATES[result.verdict];
      if (result.verdict === "clean") summary.available += 1;
      else {
        summary[result.verdict === "malware" ? "quarantined" : "refused"] += 1;
        summary.findings.push({ tenantId: claim.tenant_id, versionId: claim.id, contentState, name: result.name });
      }
    } catch (error) {
      const { name, type } = failure(error);
      const known = name === "DocumentScannerError" ? "scanner" : name === "DocumentStoreError" ? "storage" : name === "DocumentIntegrityError" ? "file" : null;
      await release(pool, claim, new Date(now().getTime() + retryDelayMs(claim.scan_attempts)));
      if (known === null) throw error;

      summary.retried += 1;
      summary.problems.push({ versionId: claim.id, attempt: claim.scan_attempts, reason: known === "file" ? "file_not_opened" : `${known}_${type}` });
      // A missing or altered file is that file's own problem; the next may be fine.
      if (known === "file" || (known === "storage" && (type === "not_found" || type === "invalid_response"))) {
        alerts.add("file_not_opened");
        continue;
      }
      alerts.add(known === "scanner" ? "scanner_not_ready" : "storage_failed");
      // One file can upset the scanner. Test it again before the next, and stop
      // when the test itself fails.
      if (known === "storage" || !trusted) break;
      trusted = false;
    }
  }

  const { rows } = await pool.query<{ waiting: number; oldest: Date | null }>(
    `SELECT count(*)::int AS waiting, min(stored_at) AS oldest FROM document_version WHERE content_state = 'SCANNING'`
  );
  summary.waiting = rows[0]?.waiting ?? 0;
  summary.oldestWaitMs = rows[0]?.oldest ? Math.max(0, now().getTime() - rows[0].oldest.getTime()) : 0;
  if (summary.oldestWaitMs > OLDEST_WAIT_ALERT_MS) alerts.add("oldest_wait");
  if (!(await hasRoom(options.space))) alerts.add("space_low");
  summary.alerts = [...alerts].sort();
  return summary;
}
