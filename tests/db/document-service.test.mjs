// Documents against a real PostgreSQL, with storage held in memory (W4.1).
//     DATABASE_URL=... npm run test:db
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";

import { S3DocumentStoreError as DocumentStoreError } from "../../packages/document-store-s3/src/index.ts";
import { openFile, parseMasterKeys } from "../../apps/api/src/domain/document-crypto.ts";
import { createDocumentAccess } from "../../apps/api/src/persistence/document-access.ts";
import { createDocumentService } from "../../apps/api/src/persistence/document-service.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const DB = "tovaryn_document_test";
const T = "11111111-1111-1111-1111-111111111111";
const OTHER = "99999999-9999-9999-9999-999999999999";
const CASE = "44444444-0000-0000-0000-000000000001";
const REQUEST = "44444444-0000-0000-0000-000000000002";
const PDF = Buffer.from("%PDF-1.7 made-up passport");
const event = JSON.parse(readFileSync(new URL("../../schemas/events/document-version-state.v0.1.schema.json", import.meta.url), "utf8"));

const person = (subject = "user:a", overrides = {}) => ({
  subject, tenantId: T, branchIds: [], roles: [], kind: "staff", clientId: "web", expiresAt: 9_999_999_999,
  permissions: ["document.view", "document.upload", "case.view", "request.view", "customer.read"], ...overrides
});
const request = (overrides = {}) => ({
  documentType: "identity_document", title: "Passport of Ada Example", link: { linkedType: "CASE", linkedId: CASE },
  originalName: "ada.pdf", issueDate: "2020-01-01", expiryDate: "2030-01-01", ...overrides
});

describe("document service (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;
  let objects;
  let service;
  let keys;
  let sequence = 0;
  let beforePut;
  let free;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
  });
  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });
  beforeEach(async () => {
    await truncateAll(pool, "operational_request, case_record, staff_user, tenant");
    await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test'), ($2, 'T2', 'Other')`, [T, OTHER]);
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES
        ('22222222-0000-0000-0000-000000000001', $1, 'user:a', 'A'), ('22222222-0000-0000-0000-000000000002', $1, 'user:b', 'B'),
        ('22222222-0000-0000-0000-000000000003', $2, 'user:a', 'A elsewhere')`, [T, OTHER]);
    await pool.query(`INSERT INTO case_record (id, tenant_id, case_type, summary, status, opened_by) VALUES ($1, $2, 'CUSTOMER_COMPLAINT', 'Test', 'NEW', '22222222-0000-0000-0000-000000000001')`, [CASE, T]);
    await pool.query(
      `INSERT INTO operational_request (id, tenant_id, request_type, status, outcome_status, version, created_by, branch_reference)
       VALUES ($1, $2, 'PHONE_CHANGE', 'PENDING_APPROVAL', 'NOT_ATTEMPTED', 0, '22222222-0000-0000-0000-000000000001', 'north')`, [REQUEST, T]);
    await pool.query(
      `INSERT INTO document_type (tenant_id, code, label, classification, expiry_rule, status) VALUES
        ($1, 'identity_document', 'Identity document', 'RESTRICTED', 'REQUIRED', 'ACTIVE'),
        ($1, 'letter', 'Letter', 'CONFIDENTIAL', 'NONE', 'ACTIVE'), ($1, 'old_form', 'Old form', 'CONFIDENTIAL', 'NONE', 'RETIRED')`, [T]);
    objects = new Map();
    beforePut = async () => {};
    keys = parseMasterKeys(`k1:${randomBytes(32).toString("base64")}`);
    const store = {
      putOnce: async (key, bytes) => {
        await beforePut();
        if (objects.has(key)) throw new DocumentStoreError("exists", "exists");
        objects.set(key, Buffer.from(bytes));
      }
    };
    free = 100;
    const space = { minFreeBytes: 50, freeBytes: async () => free };
    service = createDocumentService({ pool, store, keys, space, access: createDocumentAccess(pool, async (_t, id) => id === "7") });
  });

  const create = (who = person(), body = request(), key = `key-${sequence++}-abcdef`, fingerprint = JSON.stringify(body)) =>
    service.create(who, T, body, { key, operation: "document.create", fingerprint, at: new Date().toISOString() }, "corr-1");
  const send = (doc, bytes = PDF, who = person()) =>
    service.storeContent(who, T, doc.documentId, doc.versions[0].versionId, { bytes, mediaType: "application/pdf" }, "corr-2");
  const created = async (...args) => {
    const result = await create(...args);
    assert.equal(result.ok, true, JSON.stringify(result.error));
    return result.value;
  };
  const count = async (table) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

  it("adds nothing while storage is nearly full, and carries on afterwards", async () => {
    const doc = await created();
    for (const left of [49, null]) {
      free = left;
      assert.equal((await create()).error.code, "storage_full");
      assert.equal((await send(doc)).error.code, "storage_full");
    }
    assert.deepEqual([await count("document"), objects.size], [1, 0]);
    free = 50;
    assert.equal((await send(doc)).value.contentState, "SCANNING");
  });

  it("creates a document, stores its file unreadable, and records who did it", async () => {
    const doc = await created();
    assert.equal(doc.classification, "RESTRICTED");
    assert.equal(doc.versions[0].contentState, "AWAITING_CONTENT");
    assert.equal(doc.versions[0].expiryDate, "2030-01-01");

    const stored = await send(doc);
    assert.equal(stored.value.contentState, "SCANNING");
    assert.equal(stored.value.sizeBytes, PDF.length);

    const { rows: [row] } = await pool.query(`SELECT * FROM document_version`);
    const [[key, bytes]] = [...objects];
    assert.equal(row.object_key, key);
    assert.equal(bytes.includes("passport"), false);
    assert.deepEqual(openFile(keys, T, row.id, { bytes, keyId: row.key_id, wrappedKey: row.wrapped_key, nonce: row.nonce }), PDF);

    const audit = await pool.query(`SELECT action, actor_id, correlation_id FROM audit_event ORDER BY recorded_at, action`);
    assert.deepEqual(audit.rows.map((r) => [r.action, r.actor_id, r.correlation_id]), [["document.created", "user:a", "corr-1"], ["document.file_stored", "user:a", "corr-2"]]);
    const outbox = await pool.query(`SELECT event_type, event_version, aggregate_type, payload FROM outbox_event ORDER BY occurred_at, created_at`);
    assert.equal(outbox.rows.length, 2);
    for (const sent of outbox.rows) {
      assert.equal(sent.event_type, event.properties.event_type.const);
      assert.equal(sent.event_version, event.properties.event_version.const);
      assert.equal(sent.aggregate_type, event.properties.aggregate_type.const);
      assert.deepEqual(Object.keys(sent.payload).sort(), [...event.properties.data.required].sort());
    }
    const written = JSON.stringify([(await pool.query(`SELECT * FROM audit_event`)).rows, (await pool.query(`SELECT * FROM outbox_event`)).rows]);
    for (const personal of ["Ada", "ada.pdf", row.sha256.toString("hex")]) assert.equal(written.includes(personal), false, personal);
  });

  it("replays the same create once, and refuses a changed one", async () => {
    const first = await create(person(), request(), "same-key-1");
    const again = await create(person(), request(), "same-key-1");
    assert.equal(again.replayed, true);
    assert.equal(again.value.documentId, first.value.documentId);
    assert.equal((await create(person(), request({ title: "Other" }), "same-key-1")).error.code, "idempotency_conflict");
    assert.equal(await count("document"), 1);
  });

  it("attaches only to records the person can open", async () => {
    const link = (linkedType, linkedId) => request({ link: { linkedType, linkedId } });
    for (const [type, id] of [["CASE", REQUEST], ["CASE", "nonsense"], ["CUSTOMER", "8"], ["REQUEST", CASE]]) {
      assert.equal((await create(person(), link(type, id))).error.code, "linked_record_not_found", `${type} ${id}`);
    }
    for (const [type, id, permission] of [["CASE", CASE, "case.view"], ["CUSTOMER", "7", "customer.read"], ["REQUEST", REQUEST, "request.view"]]) {
      const without = person("user:a", { permissions: person().permissions.filter((p) => p !== permission) });
      assert.equal((await create(without, link(type, id))).error.code, "linked_record_not_found", permission);
      await created(person(), link(type, id));
    }
    assert.equal((await create(person("user:a", { branchIds: ["south"] }), link("REQUEST", REQUEST))).ok, false);
    await created(person("user:a", { branchIds: ["north"] }), link("REQUEST", REQUEST));
    assert.equal((await create(person("user:a", { tenantId: OTHER }))).error.code, "missing_permission");
    assert.equal((await create(person("user:a", { permissions: ["case.view"] }))).error.code, "missing_permission");
    assert.equal((await create(person("user:nobody"))).error.code, "unknown_actor");
  });

  it("follows the institution's own document types", async () => {
    assert.deepEqual((await service.listTypes(T)).map((t) => t.code), ["identity_document", "letter"]);
    assert.deepEqual(await service.listTypes(OTHER), []);
    for (const documentType of ["old_form", "made_up"]) assert.equal((await create(person(), request({ documentType }))).error.code, "unknown_document_type");
    assert.equal((await create(person(), request({ expiryDate: null }))).error.code, "expiry_date_required");
    assert.equal((await create(person(), request({ documentType: "letter" }))).error.code, "expiry_date_not_allowed");
    // Loosening a type later must not loosen a document already filed under it.
    await created();
    await pool.query(`UPDATE document_type SET classification = 'CONFIDENTIAL'`);
    assert.equal((await pool.query(`SELECT classification FROM document`)).rows[0].classification, "RESTRICTED");
  });

  it("lets only the uploader send the file, while they can still open the record", async () => {
    const doc = await created();
    for (const who of [person("user:b"), person("user:a", { tenantId: OTHER }), person("user:a", { permissions: ["document.upload"] }), person("user:a", { permissions: ["case.view"] })]) {
      assert.equal((await send(doc, PDF, who)).error.code, "not_found");
      assert.equal(await service.findUpload(who, T, doc.documentId, doc.versions[0].versionId), null);
    }
    assert.equal(objects.size, 0);
  });

  it("answers a repeat calmly and refuses a different file", async () => {
    const doc = await created();
    await send(doc);
    assert.equal((await send(doc)).replayed, true);
    assert.equal((await send(doc, Buffer.from("%PDF-1.7 other"))).error.code, "content_conflict");
    assert.equal(objects.size, 1);
  });

  it("keeps exactly one file when several arrive at once", async () => {
    const doc = await created();
    let waiting = 0;
    let open;
    const all = new Promise((resolve) => { open = resolve; });
    beforePut = async () => { if (++waiting === 4) open(); await all; };
    const files = [PDF, PDF, Buffer.from("%PDF-1.7 b"), Buffer.from("%PDF-1.7 c")];
    const results = await Promise.all(files.map((bytes) => send(doc, bytes)));
    const fresh = results.filter((r) => r.ok && !r.replayed);
    assert.equal(fresh.length, 1);
    assert.ok(results.every((r) => r.ok || r.error.code === "content_conflict"));
    const { rows: [row] } = await pool.query(`SELECT * FROM document_version`);
    const opened = openFile(keys, T, row.id, { bytes: objects.get(row.object_key), keyId: row.key_id, wrappedKey: row.wrapped_key, nonce: row.nonce });
    assert.equal(opened.length, fresh[0].value.sizeBytes);
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM audit_event WHERE action = 'document.file_stored'`)).rows[0].n, 1);
  });

  it("leaves the upload unfinished when storage fails, and a new try succeeds", async () => {
    const doc = await created();
    beforePut = async () => { throw new DocumentStoreError("unavailable", "down"); };
    await assert.rejects(send(doc), (error) => error.type === "unavailable");
    assert.equal((await service.findUpload(person(), T, doc.documentId, doc.versions[0].versionId)).contentState, "AWAITING_CONTENT");
    beforePut = async () => {};
    assert.equal((await send(doc)).value.contentState, "SCANNING");
  });

  it("keeps the upload unfinished if its audit record cannot be written", async () => {
    const doc = await created();
    await pool.query(`ALTER TABLE audit_event ADD CONSTRAINT refuse_for_test CHECK (action <> 'document.file_stored') NOT VALID`);
    try {
      await assert.rejects(send(doc));
    } finally {
      await pool.query(`ALTER TABLE audit_event DROP CONSTRAINT refuse_for_test`);
    }
    assert.equal((await pool.query(`SELECT content_state, object_key FROM document_version`)).rows[0].content_state, "AWAITING_CONTENT");
    assert.equal((await send(doc)).ok, true);
  });

  it("limits one person to 60 uploads an hour", async () => {
    const doc = await created();
    await pool.query(
      `INSERT INTO document_version (id, tenant_id, document_id, version_number, original_name, uploaded_by)
       SELECT gen_random_uuid(), $1, $2, n, 'x', '22222222-0000-0000-0000-000000000001' FROM generate_series(2, 60) n`, [T, doc.documentId]);
    assert.equal((await create()).error.code, "too_many_uploads");
    assert.equal((await create(person("user:b"))).ok, true);
  });

  it("the database refuses to delete, replace or skip a step", async () => {
    const doc = await created();
    await send(doc);
    const refused = async (sql) => assert.rejects(pool.query(sql), (error) => ["23000", "23514"].includes(error.code), sql);
    for (const table of ["document", "document_version", "document_link"]) {
      await refused(`DELETE FROM ${table}`);
      await refused(`TRUNCATE ${table} CASCADE`);
    }
    await refused(`UPDATE document SET classification = 'CONFIDENTIAL'`);
    await refused(`UPDATE document_link SET linked_id = 'x'`);
    await refused(`UPDATE document_version SET object_key = 'x'`);
    await refused(`UPDATE document_version SET sha256 = decode(repeat('00', 32), 'hex')`);
    await refused(`UPDATE document_version SET expiry_date = '2040-01-01'`);
    await refused(`UPDATE document_version SET content_state = 'AWAITING_CONTENT'`);
    const verify = (by) => `UPDATE document_version SET check_state = 'VERIFIED', checked_at = now(), checked_by = '22222222-0000-0000-0000-00000000000${by}'`;
    await refused(verify(2)); // not scanned yet
    await pool.query(`UPDATE document_version SET content_state = 'AVAILABLE', scan_result = 'CLEAN', scan_engine = 'test', scan_signatures = '1', scanned_at = now()`);
    await refused(verify(1)); // the uploader
    await pool.query(verify(2));
    await refused(`UPDATE document_version SET content_state = 'QUARANTINED'`);
    await refused(`UPDATE document_version SET check_state = 'UNVERIFIED', checked_by = NULL, checked_at = NULL`);
  });
});
