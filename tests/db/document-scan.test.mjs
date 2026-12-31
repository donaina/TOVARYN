// Scanning against a real PostgreSQL, with storage and the scanner pretended (W4.2).
//     DATABASE_URL=... npm run test:db
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";

import { S3DocumentStoreError } from "../../packages/document-store-s3/src/index.ts";
import { ScannerError } from "../../packages/document-scanner/src/index.ts";
import { parseMasterKeys, sealFile } from "../../apps/api/src/domain/document-crypto.ts";
import { scanDocuments } from "../../apps/api/src/persistence/document-scan.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const DB = "tovaryn_document_scan_test";
const T = "11111111-1111-1111-1111-111111111111";
const STAFF = "22222222-0000-0000-0000-000000000001";
const HOUR = 3_600_000;
const event = JSON.parse(readFileSync(new URL("../../schemas/events/document-version-state.v0.1.schema.json", import.meta.url), "utf8"));

describe("document scanning (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool, objects, keys, scanner, clock, scanned;

  before(async () => { pool = await createScratchDatabase(DB); await applyMigrations(pool); });
  after(async () => { if (pool) await pool.end(); await dropScratchDatabase(DB); });
  beforeEach(async () => {
    await truncateAll(pool, "staff_user, tenant");
    await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test')`, [T]);
    await pool.query(`INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES ($1, $2, 'user:a', 'A')`, [STAFF, T]);
    await pool.query(`INSERT INTO document_type (tenant_id, code, label) VALUES ($1, 'letter', 'Letter')`, [T]);
    objects = new Map();
    scanned = [];
    keys = parseMasterKeys(`k1:${randomBytes(32).toString("base64")}`);
    clock = Date.now();
    scanner = {
      status: async () => ({ engine: "Test 1", signatures: "42", signaturesAt: new Date(clock - HOUR) }),
      selfCheck: async () => {},
      scan: async (bytes) => {
        const text = Buffer.from(bytes).toString();
        scanned.push(text);
        if (text.includes("virus")) return { verdict: "malware", name: "Test.Virus" };
        if (text.includes("locked")) return { verdict: "uncheckable", name: "Heuristics.Encrypted.PDF" };
        return { verdict: "clean" };
      }
    };
  });

  const store = { get: async (key) => objects.get(key) ?? Promise.reject(new S3DocumentStoreError("not_found", "missing")) };
  const run = (overrides = {}) => scanDocuments(pool, { store, keys, scanner, batchLimit: 20, now: () => new Date(clock), ...overrides });
  const row = async (id) => (await pool.query(`SELECT * FROM document_version WHERE id = $1`, [id])).rows[0];
  const count = async (table) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

  async function add(text, { ageMs = 1000, sha = text } = {}) {
    const [document, id] = [randomUUID(), randomUUID()];
    const at = new Date(clock - ageMs);
    await pool.query(`INSERT INTO document (id, tenant_id, document_type, classification, title, created_by) VALUES ($1, $2, 'letter', 'RESTRICTED', 'Secret title', $3)`, [document, T, STAFF]);
    await pool.query(`INSERT INTO document_version (id, tenant_id, document_id, version_number, original_name, uploaded_by, created_at) VALUES ($1, $2, $3, 1, 'secret-name.pdf', $4, $5)`, [id, T, document, STAFF, at]);
    if (text === null) return id;
    const sealed = sealFile(keys, T, id, Buffer.from(text));
    objects.set(id, sealed.bytes);
    await pool.query(
      `UPDATE document_version SET content_state = 'SCANNING', object_key = $1::text, media_type = 'application/pdf', size_bytes = $2, sha256 = $3,
              key_id = $4, wrapped_key = $5, nonce = $6, stored_at = $7, scan_due_at = $7 WHERE id = $1::uuid`,
      [id, text.length, createHash("sha256").update(sha).digest(), sealed.keyId, sealed.wrappedKey, sealed.nonce, at]);
    return id;
  }

  it("records clean, malware and unreadable, with evidence that names no document", async () => {
    const [clean, virus, locked] = [await add("fine"), await add("virus"), await add("locked")];
    const summary = await run();
    assert.deepEqual([summary.available, summary.quarantined, summary.refused, summary.waiting], [1, 1, 1, 0]);
    assert.deepEqual([(await row(clean)).content_state, (await row(virus)).content_state, (await row(locked)).content_state], ["AVAILABLE", "QUARANTINED", "REFUSED"]);
    const done = await row(clean);
    assert.deepEqual([done.scan_result, done.scan_engine, done.scan_signatures, done.scanned_at.getTime()], ["CLEAN", "Test 1", "42", clock]);
    assert.deepEqual(summary.findings.map((finding) => finding.name).sort(), ["Heuristics.Encrypted.PDF", "Test.Virus"]);

    const audit = (await pool.query(`SELECT * FROM audit_event ORDER BY action`)).rows;
    assert.deepEqual(audit.map((entry) => entry.action), ["document.quarantined", "document.scan_passed", "document.scan_refused"]);
    assert.equal(audit[0].event_type, "SECURITY");
    assert.equal(audit[0].actor_type, "SERVICE");
    const events = (await pool.query(`SELECT * FROM outbox_event`)).rows;
    assert.equal(events.length, 3);
    for (const entry of events) {
      assert.equal(entry.event_type, event.properties.event_type.const);
      assert.deepEqual(Object.keys(entry.payload.data ?? entry.payload).sort(), event.properties.data.required.toSorted());
    }
    assert.doesNotMatch(JSON.stringify([audit, events, summary]), /[Ss]ecret/);
    assert.deepEqual([(await run()).available, scanned.length], [0, 3]);
  });

  it("waits, more slowly each time, while the scanner gives no answer, then finishes", async () => {
    const id = await add("fine");
    const working = scanner.scan;
    scanner.scan = async () => { throw new ScannerError("unavailable", "down"); };
    for (const delay of [30_000, 60_000, 120_000]) {
      const summary = await run();
      assert.deepEqual([summary.retried, summary.alerts], [1, ["scanner_not_ready"]]);
      const now = await row(id);
      assert.deepEqual([now.content_state, now.scan_due_at.getTime() - clock, now.scan_lease_until], ["SCANNING", delay, null]);
      assert.equal((await run()).retried, 0, "not before it is due");
      clock += delay;
    }
    assert.equal(await count("audit_event"), 0);
    scanner.scan = working;
    assert.equal((await run()).available, 1);
  });

  it("touches nothing when the scanner is down, distrusted or out of date", async () => {
    const id = await add("virus");
    const { status, selfCheck } = scanner;
    scanner.status = async () => { throw new ScannerError("unavailable", "down"); };
    assert.deepEqual((await run()).alerts, ["scanner_not_ready"]);
    scanner.status = async () => ({ ...(await status()), signaturesAt: new Date(clock - 169 * HOUR) });
    assert.deepEqual((await run()).alerts, ["signatures_old", "signatures_too_old"]);
    assert.equal((await row(id)).scan_attempts, 0);

    scanner.status = async () => ({ ...(await status()), signaturesAt: new Date(clock - 49 * HOUR) });
    scanner.selfCheck = async () => { throw new ScannerError("configuration", "missed"); };
    assert.deepEqual((await run()).alerts, ["scanner_not_ready", "signatures_old"]);
    assert.deepEqual([scanned.length, (await row(id)).content_state], [0, "SCANNING"]);

    scanner.selfCheck = selfCheck;
    clock += 30_000;
    const summary = await run();
    assert.deepEqual([summary.quarantined, summary.alerts], [1, ["signatures_old"]]);
  });

  it("does not let one bad file hold up the others", async () => {
    const [missing, changed, wrongHash] = [await add("gone", { ageMs: 9000 }), await add("changed", { ageMs: 8000 }), await add("fine", { ageMs: 7000, sha: "other" })];
    objects.delete(missing);
    objects.get(changed)[0] ^= 1;
    const good = await add("fine");
    const summary = await run();
    assert.deepEqual([summary.available, summary.retried, summary.alerts], [1, 3, ["file_not_opened"]]);
    assert.equal((await row(good)).content_state, "AVAILABLE");
    for (const id of [missing, changed, wrongHash]) assert.equal((await row(id)).content_state, "SCANNING");
    assert.deepEqual(scanned, ["fine"]);
  });

  it("stops the batch when storage is down, and tests the scanner again after trouble", async () => {
    await add("one", { ageMs: 3000 });
    await add("two", { ageMs: 2000 });
    const down = await run({ store: { get: async () => { throw new S3DocumentStoreError("unavailable", "down"); } } });
    assert.deepEqual([down.retried, down.waiting, down.alerts], [1, 2, ["storage_failed"]]);
    clock += 30_000;
    let checks = 0;
    scanner.selfCheck = async () => { checks += 1; if (checks > 1) throw new ScannerError("unavailable", "down"); };
    scanner.scan = async () => { throw new ScannerError("unavailable", "down"); };
    await add("three", { ageMs: 1000 });
    assert.deepEqual([(await run()).retried, checks], [2, 2]);
  });

  it("gives each file to one worker only", async () => {
    for (let index = 0; index < 12; index += 1) await add(`file ${index}`);
    const totals = await Promise.all([run(), run(), run(), run()]);
    assert.equal(totals.reduce((sum, entry) => sum + entry.available, 0), 12);
    assert.equal(new Set(scanned).size, 12);
    assert.deepEqual([scanned.length, await count("audit_event"), await count("outbox_event")], [12, 12, 12]);
  });

  it("hands a dead worker's file to the next, and ignores the late result", async () => {
    const id = await add("fine");
    const answer = scanner.scan;
    let finishFirst;
    let reached;
    const started = new Promise((resolve) => { reached = resolve; });
    const slow = { ...scanner, scan: () => { reached(); return new Promise((resolve) => { finishFirst = () => resolve({ verdict: "clean" }); }); } };
    const first = run({ scanner: slow });
    await started;
    assert.equal((await run()).available, 0, "still leased");
    clock += 5 * 60_000 + 1;
    scanner.scan = async (bytes) => { await answer(bytes); return { verdict: "malware", name: "Late.Virus" }; };
    assert.equal((await run()).quarantined, 1);
    finishFirst();
    assert.deepEqual([(await first).lost, (await first).available], [1, 0]);
    assert.equal((await row(id)).content_state, "QUARANTINED");
    assert.equal(await count("audit_event"), 1);
  });

  it("records nothing if the evidence cannot be written", async () => {
    const id = await add("fine");
    await pool.query(`ALTER TABLE outbox_event ADD CONSTRAINT stop_here CHECK (false) NOT VALID`);
    try {
      await assert.rejects(run());
    } finally {
      await pool.query(`ALTER TABLE outbox_event DROP CONSTRAINT stop_here`);
    }
    assert.equal((await row(id)).content_state, "SCANNING");
    assert.equal(await count("audit_event"), 0);
    clock += 30_000;
    assert.equal((await run()).available, 1);
  });

  it("closes uploads with no file after 24 hours, even while the scanner is down", async () => {
    const [old, recent] = [await add(null, { ageMs: 24 * HOUR + 1000 }), await add(null, { ageMs: 23 * HOUR })];
    scanner.status = async () => { throw new ScannerError("unavailable", "down"); };
    assert.equal((await run()).abandoned, 1);
    assert.deepEqual([(await row(old)).content_state, (await row(recent)).content_state], ["ABANDONED", "AWAITING_CONTENT"]);
    assert.equal((await pool.query(`SELECT action FROM audit_event`)).rows[0].action, "document.upload_abandoned");
  });

  it("keeps scanning, and raises an alert, while storage is nearly full", async () => {
    await add("fine");
    const space = (free) => ({ minFreeBytes: 50, freeBytes: async () => free });
    const summary = await run({ space: space(49) });
    assert.deepEqual([summary.available, summary.alerts], [1, ["space_low"]]);
    assert.deepEqual((await run({ space: space(50) })).alerts, []);
  });

  it("raises an alert when a file has waited over 15 minutes, and stops between files", async () => {
    await add("one", { ageMs: 16 * 60_000 });
    await add("two");
    const stopped = await run({ stopping: () => true });
    assert.deepEqual([stopped.waiting, stopped.alerts], [2, ["oldest_wait"]]);
    let asked = 0;
    assert.equal((await run({ stopping: () => (asked += 1) > 1 })).available, 1);
  });

  it("the database refuses a state without its scan, and any change to a result", async () => {
    const id = await add("fine");
    const refused = (sql) => assert.rejects(pool.query(sql), (error) => error.code.startsWith("23"));
    const result = (name) => `scan_result = '${name}', scan_engine = 'e', scan_signatures = '1', scanned_at = now()`;
    await refused(`UPDATE document_version SET content_state = 'AVAILABLE'`);
    await refused(`UPDATE document_version SET content_state = 'AVAILABLE', ${result("MALWARE")}`);
    await refused(`UPDATE document_version SET content_state = 'AVAILABLE', scan_result = 'CLEAN'`);
    await refused(`UPDATE document_version SET ${result("CLEAN")}`);
    await run();
    assert.equal((await row(id)).content_state, "AVAILABLE");
    await refused(`UPDATE document_version SET scan_signatures = '99'`);
    await refused(`UPDATE document_version SET scanned_at = now() + interval '1 day'`);
  });
});
