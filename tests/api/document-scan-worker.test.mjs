// Scan worker settings and what it writes to its log (W4.2).
import assert from "node:assert/strict";
import test from "node:test";

import { SCAN_LEASE_MS, retryDelayMs } from "../../apps/api/src/persistence/document-scan.ts";
import { createDocumentScanReport } from "../../apps/api/src/worker/document-scan-report.ts";
import { parseDocumentScanWorkerConfig } from "../../apps/api/src/worker/document-scan-worker-config.ts";

const env = { TOVARYN_DOCUMENTS: "on", DATABASE_URL: "postgres://x", TOVARYN_DOCUMENT_SCANNER_HOST: "scanner" };
const summary = (overrides = {}) => ({
  abandoned: 0, available: 0, quarantined: 0, refused: 0, retried: 0, lost: 0, waiting: 0, oldestWaitMs: 0,
  signaturesAgeMs: 0, alerts: [], findings: [], problems: [], ...overrides
});
function recorder() {
  const lines = [];
  const at = (level) => (event, fields) => lines.push({ level, event, ...fields });
  return { lines, logger: { info: at("info"), warn: at("warn"), error: at("error") } };
}

test("the worker refuses to start half configured", () => {
  assert.deepEqual({ ...parseDocumentScanWorkerConfig(env), workerId: "" }, {
    databaseUrl: "postgres://x", scannerHost: "scanner", scannerPort: 3310, workerId: "", pollIntervalMs: 5000, batchLimit: 20, once: false
  });
  for (const bad of [
    { TOVARYN_DOCUMENTS: "off" }, { TOVARYN_DOCUMENTS: undefined }, { DATABASE_URL: "" }, { TOVARYN_DOCUMENT_SCANNER_HOST: " " },
    { TOVARYN_DOCUMENT_SCANNER_PORT: "0" }, { TOVARYN_DOCUMENT_SCANNER_PORT: "1.5" }, { DOCUMENT_SCAN_WORKER_BATCH: "-1" },
    { DOCUMENT_SCAN_WORKER_POLL_MS: "fast" }, { DOCUMENT_SCAN_WORKER_ONCE: "maybe" }
  ]) assert.throws(() => parseDocumentScanWorkerConfig({ ...env, ...bad }), { name: "DocumentScanWorkerConfigError" }, JSON.stringify(bad));
});

test("retries slow down, up to an hour, and a lease outlasts one file", () => {
  assert.deepEqual([1, 2, 3, 8, 500].map(retryDelayMs), [30_000, 60_000, 120_000, 3_600_000, 3_600_000]);
  assert.ok(SCAN_LEASE_MS > 2 * (10_000 + 90_000));
});

test("every quarantine is an alert; a quiet run says nothing", () => {
  const { lines, logger } = recorder();
  const report = createDocumentScanReport(logger, "w");
  report(summary());
  assert.deepEqual(lines, []);
  const finding = { tenantId: "t", versionId: "v", contentState: "QUARANTINED", name: "Eicar" };
  report(summary({ quarantined: 1, findings: [finding] }));
  report(summary({ quarantined: 1, findings: [finding] }));
  assert.equal(lines.filter((line) => line.level === "error" && line.alert === "malware_found").length, 2);
});

test("a lasting alert repeats every 15 minutes and says when it ends", () => {
  const { lines, logger } = recorder();
  let time = 0;
  const report = createDocumentScanReport(logger, "w", () => time);
  const down = summary({ alerts: ["scanner_not_ready"], waiting: 2, problems: [{ versionId: "", attempt: 0, reason: "scanner_unavailable" }] });
  report(down); time += 60_000; report(down); time += 15 * 60_000; report(down);
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0].reasons, ["scanner_unavailable"]);
  report(summary());
  assert.deepEqual(lines[2], { level: "info", event: "document_alert_ended", worker_id: "w", alert: "scanner_not_ready" });
});

test("a storage alert does not end just because nothing was tried", () => {
  const { lines, logger } = recorder();
  const report = createDocumentScanReport(logger, "w");
  report(summary({ alerts: ["storage_failed"], waiting: 1 }));
  report(summary({ waiting: 1 }));
  assert.equal(lines.filter((line) => line.event === "document_alert_ended").length, 0);
  report(summary({ available: 1 }));
  assert.equal(lines.filter((line) => line.event === "document_alert_ended").length, 1);
});
