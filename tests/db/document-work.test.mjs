// Opening, replacing, checking and linking documents, against a real PostgreSQL (W4.3).
//     DATABASE_URL=... npm run test:db
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";

import { S3DocumentStoreError } from "../../packages/document-store-s3/src/index.ts";
import { permissionsFromRoles } from "../../apps/api/src/auth/model.ts";
import { parseMasterKeys } from "../../apps/api/src/domain/document-crypto.ts";
import { createCaseService } from "../../apps/api/src/persistence/case-store.ts";
import { createDocumentAccess } from "../../apps/api/src/persistence/document-access.ts";
import { createDocumentService } from "../../apps/api/src/persistence/document-service.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const DB = "tovaryn_document_work_test";
const T = "11111111-1111-1111-1111-111111111111";
const OTHER = "99999999-9999-9999-9999-999999999999";
const CASE = "44444444-0000-0000-0000-00000000000a";
const CASE2 = "44444444-0000-0000-0000-00000000000b";
const CLOSED = "44444444-0000-0000-0000-00000000000c";
const REQUEST = "44444444-0000-0000-0000-00000000000d";
const ABSENT = "44444444-0000-0000-0000-0000000000ff";
const PDF = Buffer.from("%PDF-1.7 made-up passport");

const staff = (subject, role, overrides = {}) => ({
  subject, tenantId: T, branchIds: [], roles: [role], kind: "staff", clientId: "web", expiresAt: 9_999_999_999,
  permissions: permissionsFromRoles([`staff.${role}`]), ...overrides
});
const officer = staff("officer", "operations_officer");
const colleague = staff("colleague", "operations_officer");
const manager = staff("manager", "operations_manager");
const manager2 = staff("manager2", "operations_manager");
const compliance = staff("compliance", "compliance_officer");
const without = (who, ...names) => ({ ...who, permissions: who.permissions.filter((name) => !names.includes(name)) });

describe("working with documents (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool, objects, service, cases, customer, storage;
  let sequence = 0;

  before(async () => { pool = await createScratchDatabase(DB); await applyMigrations(pool); });
  after(async () => { if (pool) await pool.end(); await dropScratchDatabase(DB); });
  beforeEach(async () => {
    await truncateAll(pool, "case_evidence, operational_request, case_record, staff_user, tenant");
    await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test'), ($2, 'T2', 'Other')`, [T, OTHER]);
    for (const [index, subject] of ["officer", "colleague", "manager", "manager2", "compliance"].entries()) {
      await pool.query(`INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES ($1, $2, $3, $3)`, [`22222222-0000-0000-0000-00000000000${index}`, T, subject]);
    }
    const opener = "22222222-0000-0000-0000-000000000000";
    for (const id of [CASE, CASE2, CLOSED]) {
      await pool.query(`INSERT INTO case_record (id, tenant_id, case_type, summary, status, opened_by) VALUES ($1, $2, 'CUSTOMER_COMPLAINT', 'Test', 'NEW', $3)`, [id, T, opener]);
    }
    await pool.query(`INSERT INTO operational_request (id, tenant_id, request_type, status, outcome_status, version, created_by, branch_reference)
                      VALUES ($1, $2, 'PHONE_CHANGE', 'PENDING_APPROVAL', 'NOT_ATTEMPTED', 0, $3, 'north')`, [REQUEST, T, opener]);
    await pool.query(`INSERT INTO document_type (tenant_id, code, label, classification, expiry_rule) VALUES
      ($1, 'identity', 'Identity', 'RESTRICTED', 'OPTIONAL'), ($1, 'letter', 'Letter', 'CONFIDENTIAL', 'OPTIONAL'), ($1, 'pass', 'Pass', 'CONFIDENTIAL', 'REQUIRED')`, [T]);
    objects = new Map();
    storage = async () => {};
    customer = async (_tenant, id) => id === "7" || id === "8";
    const store = {
      putOnce: async (key, bytes) => { objects.set(key, Buffer.from(bytes)); },
      get: async (key) => { await storage(); return objects.get(key) ?? Promise.reject(new S3DocumentStoreError("not_found", "missing")); }
    };
    const access = createDocumentAccess(pool, (...args) => customer(...args));
    service = createDocumentService({ pool, store, keys: parseMasterKeys(`k1:${randomBytes(32).toString("base64")}`), access });
    cases = createCaseService(pool, access);
  });

  const key = (operation = "op", id = `key-${sequence++}-abcdef`, fingerprint = id) => ({ key: id, operation, fingerprint, at: new Date().toISOString() });
  const link = (linkedType, linkedId) => ({ linkedType, linkedId });
  const good = (result) => { assert.equal(result.ok, true, JSON.stringify(result.error)); return result.value; };
  const code = (result) => (result.ok ? "ok" : result.error.code);
  const scanned = (versionId, state = "AVAILABLE", result = "CLEAN") => pool.query(
    `UPDATE document_version SET content_state = $2, scan_result = $3, scan_engine = 'e', scan_signatures = '1', scanned_at = now() WHERE id = $1`, [versionId, state, result]);
  const audits = async (action) => (await pool.query(`SELECT * FROM audit_event WHERE action = $1 ORDER BY recorded_at, id`, [action])).rows;

  async function add({ who = officer, to = link("CASE", CASE), type = "letter", bytes = PDF, state = "AVAILABLE", expiryDate = null, title = "Paper" } = {}) {
    const doc = good(await service.create(who, T, { documentType: type, title, link: to, originalName: "ada.pdf", issueDate: null, expiryDate }, key("document.create"), "c"));
    const versionId = doc.latestVersion.versionId;
    if (state !== "AWAITING_CONTENT") good(await service.storeContent(who, T, doc.documentId, versionId, { bytes, mediaType: "application/pdf" }, "c"));
    if (state === "AVAILABLE") await scanned(versionId);
    return { id: doc.documentId, v: versionId, linkId: doc.links[0].linkId };
  }
  const download = (who, doc, version = doc.v) => service.readContent(who, T, doc.id, version, "corr-d");
  const list = async (who, query = {}) => good(await service.list(who, T, { link: null, documentType: null, checkState: null, expiresBefore: null, limit: 50, cursor: null, ...query }));
  const replace = (who, doc, extra = {}, k = key("document.version.add")) => service.addVersion(who, T, doc.id, { originalName: "new.pdf", issueDate: null, expiryDate: null, ...extra }, k, "c");
  const verify = (who, doc, k = key("document.verify")) => service.decide(who, T, doc.id, doc.v, { state: "VERIFIED", reason: null }, k, "c");
  const reject = (who, doc, k = key("document.reject")) => service.decide(who, T, doc.id, doc.v, { state: "REJECTED", reason: "Blurred photo of Ada" }, k, "c");
  const unlink = (who, doc, linkId, k = key("document.unlink")) => service.unlink(who, T, doc.id, linkId, "Wrong record", k, "c");
  const relate = (who, doc, to, k = key("document.link")) => service.link(who, T, doc.id, to, k, "c");

  it("sends the exact file back, and records who opened it first", async () => {
    const doc = await add();
    const file = good(await download(colleague, doc));
    assert.deepEqual([file.bytes, file.mediaType, file.originalName], [PDF, "application/pdf", "ada.pdf"]);
    const [entry] = await audits("document.download");
    assert.deepEqual([entry.event_type, entry.outcome, entry.actor_id, entry.resource_id, entry.correlation_id, entry.metadata], ["DATA_ACCESS", "SUCCEEDED", "colleague", doc.id, "corr-d", { document_version_id: doc.v }]);

    await pool.query(`ALTER TABLE audit_event ADD CONSTRAINT refuse_for_test CHECK (action <> 'document.download') NOT VALID`);
    try {
      await assert.rejects(download(colleague, doc));
    } finally {
      await pool.query(`ALTER TABLE audit_event DROP CONSTRAINT refuse_for_test`);
    }
  });

  it("never sends a file that is unscanned, infected, refused, changed or missing", async () => {
    for (const [state, result] of [["AWAITING_CONTENT"], ["SCANNING"], ["QUARANTINED", "MALWARE"], ["REFUSED", "UNCHECKABLE"]]) {
      const doc = await add({ state: state === "AWAITING_CONTENT" ? state : "SCANNING" });
      if (result) await scanned(doc.v, state, result);
      assert.equal(code(await download(manager, doc)), "invalid_state", state);
      assert.equal((await audits("document.download")).at(-1).metadata.why, state.toLowerCase());
    }
    const doc = await add();
    const objectKey = (await pool.query(`SELECT object_key FROM document_version WHERE id = $1`, [doc.v])).rows[0].object_key;
    objects.get(objectKey)[3] ^= 1;
    assert.equal(code(await download(officer, doc)), "file_unreadable");
    objects.delete(objectKey);
    assert.equal(code(await download(officer, doc)), "file_unreadable");
    storage = async () => { throw new S3DocumentStoreError("unavailable", "down"); };
    await assert.rejects(download(officer, doc), { type: "unavailable" });
    assert.deepEqual((await audits("document.download")).slice(-3).map((entry) => [entry.outcome, entry.metadata.why]), [["FAILED", "file_not_opened"], ["FAILED", "file_not_opened"], ["FAILED", "storage"]]);
  });

  it("hides what a person cannot open, on every action", async () => {
    const doc = await add();
    const strangers = {
      "no case permission": without(manager, "case.view", "request.view", "customer.read"),
      "no document permission": without(manager, "document.view"),
      "another institution": { ...manager, tenantId: OTHER }
    };
    for (const [name, who] of Object.entries(strangers)) {
      assert.equal(await service.get(who, T, doc.id), null, name);
      assert.equal(code(await download(who, doc)), "not_found", name);
      assert.equal(code(await replace(who, doc)), "not_found", name);
      assert.equal(code(await verify(who, doc)), "not_found", name);
      assert.equal(code(await reject(who, doc)), "not_found", name);
      assert.equal(code(await relate(who, doc, link("CASE", CASE2))), "not_found", name);
      assert.equal(code(await unlink(who, doc, doc.linkId)), "not_found", name);
    }
    assert.ok((await audits("document.download")).every((entry) => entry.outcome === "DENIED" && entry.metadata.why === "not_visible"));
    assert.equal(code(await download(manager, { id: ABSENT, v: ABSENT })), "not_found");
    assert.equal(code(await download(manager, { id: doc.id, v: ABSENT })), "not_found");
    assert.equal(code(await replace(compliance, doc)), "missing_permission");
    assert.equal(code(await relate(compliance, doc, link("CASE", CASE2))), "missing_permission");
    assert.equal(code(await unlink(compliance, doc, doc.linkId)), "missing_permission");
    assert.equal(code(await verify(officer, doc)), "missing_permission");
  });

  it("follows each linked record's own rule", async () => {
    const [request, person] = [await add({ to: link("REQUEST", REQUEST) }), await add({ to: link("CUSTOMER", "7") })];
    for (const doc of [request, person]) {
      assert.ok(await service.get(colleague, T, doc.id));
      assert.equal(await service.get(compliance, T, doc.id), null, "compliance reaches cases only");
    }
    assert.equal(await service.get({ ...colleague, branchIds: ["south"] }, T, request.id), null);
    assert.ok(await service.get({ ...colleague, branchIds: ["north"] }, T, request.id));
    customer = async () => false;
    assert.equal(await service.get(colleague, T, person.id), null);
    customer = async () => { throw new Error("core banking is down"); };
    await assert.rejects(service.get(colleague, T, person.id));
    good(await download(colleague, request));
  });

  it("shows restricted documents to their uploader and to people with the extra permission", async () => {
    const doc = await add({ type: "identity" });
    assert.equal(await service.get(colleague, T, doc.id), null);
    assert.equal(code(await download(colleague, doc)), "not_found");
    assert.deepEqual((await list(colleague)).items, []);
    assert.deepEqual((await list(colleague, { link: link("CASE", CASE) })).items, []);
    for (const who of [officer, manager, compliance]) {
      assert.ok(await service.get(who, T, doc.id), who.subject);
      good(await download(who, doc));
      assert.equal((await list(who)).items.length, 1);
    }
    // The manager's replacement is the manager's upload.
    const next = good(await replace(manager, doc));
    good(await service.storeContent(manager, T, doc.id, next.versionId, { bytes: PDF, mediaType: "application/pdf" }, "c"));
    await scanned(next.versionId);
    assert.equal(code(await download(officer, doc, next.versionId)), "restricted");
    good(await download(officer, doc));
  });

  it("keeps the old version in use until the new one is clean", async () => {
    const doc = await add();
    good(await verify(manager, doc));
    const next = good(await replace(colleague, doc));
    assert.deepEqual([next.versionNumber, next.contentState, next.checkState], [2, "AWAITING_CONTENT", "UNVERIFIED"]);
    let seen = await service.get(officer, T, doc.id);
    assert.deepEqual([seen.currentVersion.versionId, seen.latestVersion.versionId], [doc.v, next.versionId]);
    good(await service.storeContent(colleague, T, doc.id, next.versionId, { bytes: Buffer.from("%PDF-1.7 b"), mediaType: "application/pdf" }, "c"));
    await scanned(next.versionId);
    seen = await service.get(officer, T, doc.id);
    assert.deepEqual([seen.currentVersion.versionId, seen.currentVersion.checkState, seen.versions.length], [next.versionId, "UNVERIFIED", 2]);
    assert.deepEqual(good(await download(officer, doc)).bytes, PDF, "the old one still opens");
    assert.equal((await audits("document.version_added"))[0].metadata.version_number, 2);
  });

  it("numbers versions once each when they arrive together, and follows the type's expiry rule", async () => {
    const doc = await add();
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => replace(officer, doc)));
    assert.deepEqual(results.map((result) => good(result).versionNumber).sort(), [2, 3, 4, 5, 6]);
    const same = key("document.version.add");
    const [first, again] = [await replace(officer, doc, {}, same), await replace(officer, doc, {}, same)];
    assert.deepEqual([again.replayed, again.value.versionId], [true, first.value.versionId]);
    const pass = await add({ type: "pass", expiryDate: "2099-01-01" });
    assert.equal(code(await replace(officer, pass)), "expiry_date_required");
  });

  it("needs a second person to check a file, and one decision wins", async () => {
    const mine = await add({ who: manager });
    assert.deepEqual([code(await verify(manager, mine)), code(await reject(manager, mine))], ["own_upload", "own_upload"]);
    const verified = good(await verify(manager2, mine));
    assert.deepEqual([verified.checkState, verified.checkedBySubject], ["VERIFIED", "manager2"]);
    assert.equal(code(await verify(compliance, mine)), "invalid_state");
    const rejected = good(await reject(compliance, mine));
    assert.deepEqual([rejected.checkState, rejected.checkedBySubject, rejected.checkReason], ["REJECTED", "compliance", "Blurred photo of Ada"]);
    assert.equal(code(await verify(manager2, mine)), "invalid_state", "rejected is final");
    assert.deepEqual((await audits("document.rejected"))[0].metadata, { document_version_id: mine.v, from: "VERIFIED" });
    const events = (await pool.query(`SELECT payload FROM outbox_event WHERE payload->>'check_state' <> 'UNVERIFIED' ORDER BY created_at`)).rows;
    assert.deepEqual(events.map((entry) => entry.payload.check_state).sort(), ["REJECTED", "VERIFIED"]);

    for (let round = 0; round < 5; round += 1) {
      const doc = await add();
      const both = await Promise.all([verify(manager, doc), reject(manager2, doc), verify(compliance, doc)]);
      const won = both.filter((result) => result.ok).length;
      const recorded = (await pool.query(`SELECT count(*)::int AS n FROM audit_event WHERE action IN ('document.verified', 'document.rejected') AND resource_id = $1`, [doc.id])).rows[0].n;
      assert.equal(recorded, won);
      assert.ok(won >= 1 && both.every((result) => result.ok || result.error.code === "invalid_state"));
    }
  });

  it("checks only a clean, unexpired file, and answers a repeat calmly", async () => {
    assert.equal(code(await verify(manager, await add({ state: "SCANNING" }))), "invalid_state");
    const expired = await add({ expiryDate: "2020-01-01" });
    assert.equal(code(await verify(manager, expired)), "invalid_state");
    good(await reject(manager, expired));
    const doc = await add();
    const same = key("document.verify");
    good(await verify(manager, doc, same));
    assert.equal((await verify(manager, doc, same)).replayed, true);
    assert.equal((await audits("document.verified")).length, 1);
  });

  it("links once, keeps history, and never leaves a document unattached", async () => {
    const doc = await add();
    assert.equal(code(await unlink(officer, doc, doc.linkId)), "invalid_state");
    assert.equal(code(await relate(officer, doc, link("CASE", ABSENT))), "linked_record_not_found");
    assert.equal(code(await relate(officer, doc, link("CASE", CASE))), "invalid_state");
    const second = good(await relate(officer, doc, link("CASE", CASE2)));
    const both = await Promise.all([unlink(officer, doc, doc.linkId), unlink(colleague, doc, second.linkId)]);
    assert.deepEqual(both.map(code).sort(), ["invalid_state", "ok"]);
    const { links } = await service.get(officer, T, doc.id);
    assert.deepEqual([links.length, links.filter((entry) => entry.removedAt === null).length], [2, 1]);
    const again = await Promise.all([1, 2, 3].map(() => relate(officer, doc, link("CUSTOMER", "7"))));
    assert.deepEqual(again.map(code).sort(), ["invalid_state", "invalid_state", "ok"]);
    assert.equal((await audits("document.unlinked")).length, 1);
    const evidence = JSON.stringify((await pool.query(`SELECT * FROM audit_event`)).rows) + JSON.stringify((await pool.query(`SELECT * FROM outbox_event`)).rows);
    for (const personal of ["ada.pdf", "Paper", "Wrong record", "Blurred"]) assert.equal(evidence.includes(personal), false, personal);
  });

  it("losing the last visible link closes the document; hidden links are not shown", async () => {
    const doc = await add();
    good(await relate(officer, doc, link("CUSTOMER", "7")));
    assert.deepEqual((await service.get(compliance, T, doc.id)).links.map((entry) => entry.linkedType), ["CASE"]);
    const hidden = (await service.get(officer, T, doc.id)).links.find((entry) => entry.linkedType === "CUSTOMER");
    assert.equal(code(await unlink(without(officer, "customer.read"), doc, hidden.linkId)), "not_found");
    customer = async () => { throw new Error("down"); };
    assert.equal((await service.get(officer, T, doc.id)).links.length, 1, "still opens through the case");
    customer = async () => true;
    good(await unlink(officer, doc, doc.linkId));
    assert.equal(await service.get(compliance, T, doc.id), null);
    assert.equal(code(await download(compliance, doc)), "not_found");
  });

  it("lists by record, type, check and expiry, newest first, in pages", async () => {
    const docs = [];
    for (let index = 0; index < 5; index += 1) docs.push(await add({ title: `P${index}`, expiryDate: `203${index}-01-01` }));
    const person = await add({ to: link("CUSTOMER", "7") });
    const secret = await add({ type: "identity" });
    const all = [];
    let cursor = null;
    do {
      const page = await list(colleague, { limit: 2, cursor });
      all.push(...page.items.map((item) => item.documentId));
      cursor = page.nextCursor;
    } while (cursor);
    assert.deepEqual([...all].sort(), docs.map((doc) => doc.id).sort());
    assert.equal(all.includes(secret.id), false);
    assert.deepEqual((await list(colleague, { link: link("CUSTOMER", "7") })).items.map((item) => item.documentId), [person.id]);
    const refused = await service.list(compliance, T, { link: link("CUSTOMER", "7"), documentType: null, checkState: null, expiresBefore: null, limit: 5, cursor: null });
    assert.equal(code(refused), "linked_record_not_found");
    good(await verify(manager, docs[1]));
    assert.deepEqual((await list(officer, { checkState: "VERIFIED" })).items.map((item) => item.documentId), [docs[1].id]);
    assert.deepEqual((await list(officer, { expiresBefore: "2031-01-01" })).items.map((item) => item.documentId), [docs[0].id]);
    assert.deepEqual((await list(officer, { documentType: "identity" })).items.map((item) => item.documentId), [secret.id]);
    assert.deepEqual((await list(without(officer, "case.view", "request.view"))).items, []);
    const north = await add({ to: link("REQUEST", REQUEST) });
    assert.equal((await list({ ...officer, branchIds: ["south"] })).items.some((item) => item.documentId === north.id), false);
    assert.equal((await list({ ...officer, branchIds: ["north"] })).items.some((item) => item.documentId === north.id), true);
  });

  it("warns about the same file elsewhere, but only where the person may look", async () => {
    const [one, two, secret] = [await add(), await add({ to: link("CASE", CASE2) }), await add({ who: manager, type: "identity" })];
    assert.deepEqual((await service.get(colleague, T, one.id)).currentVersion.sameFileAs, [two.id]);
    assert.deepEqual((await service.get(manager, T, one.id)).versions[0].sameFileAs, [two.id, secret.id].sort());
  });

  const attach = (who, caseId, versionId, k = key("case.evidence")) =>
    cases.addEvidence(who, T, caseId, { documentReference: versionId, documentVersionId: versionId, title: "Passport" }, k);

  it("uses one exact version as case evidence, and keeps it readable", async () => {
    const doc = await add();
    const first = await attach(compliance, CASE, doc.v);
    assert.equal(first.ok, true, JSON.stringify(first.error));
    assert.deepEqual([first.evidence.documentId, first.evidence.documentVersionId], [doc.id, doc.v]);
    assert.equal((await attach(officer, CASE, doc.v)).error.code, "evidence_duplicate");
    assert.equal((await attach(compliance, CASE2, doc.v)).error.code, "evidence_link_denied");
    assert.equal((await service.get(officer, T, doc.id)).links.length, 1, "nothing left behind");

    assert.equal((await attach(officer, CASE2, doc.v)).ok, true);
    const { links } = await service.get(officer, T, doc.id);
    assert.equal(links.length, 2);
    for (const entry of links) assert.equal(code(await unlink(officer, doc, entry.linkId)), "invalid_state");
    const page = await cases.listEvidence(officer, { tenantId: T, caseId: CASE, limit: 10, cursor: null });
    assert.deepEqual(page.evidence.map((entry) => entry.documentVersionId), [doc.v]);
  });

  it("refuses evidence that is not ready, not visible, or for a closed case", async () => {
    assert.equal((await attach(officer, CASE, (await add({ state: "SCANNING" })).v)).error.code, "evidence_document_not_ready");
    const secret = await add({ type: "identity" });
    for (const [who, version] of [[colleague, secret.v], [officer, ABSENT], [without(officer, "document.view"), secret.v]]) {
      assert.equal((await attach(who, CASE, version)).error.code, "evidence_document_not_found");
    }
    const doc = await add();
    await pool.query(`UPDATE case_record SET status = 'CLOSED', resolved_at = now(), closed_at = now() WHERE id = $1`, [CLOSED]);
    assert.equal((await attach(officer, CLOSED, doc.v)).error.code, "case_closed");
    assert.equal((await service.get(officer, T, doc.id)).links.length, 1);
    const off = createCaseService(pool);
    assert.equal((await off.addEvidence(officer, T, CASE, { documentReference: doc.v, documentVersionId: doc.v, title: "x" }, key("case.evidence"))).error.code, "evidence_document_not_found");
    const typed = await off.addEvidence(officer, T, CASE, { documentReference: "PAPER-1", title: "x" }, key("case.evidence"));
    assert.deepEqual([typed.evidence.documentReference, typed.evidence.documentId, typed.evidence.documentVersionId], ["PAPER-1", null, null]);
  });

  it("evidence and unlinking at the same moment cannot leave evidence without its link", async () => {
    for (let round = 0; round < 5; round += 1) {
      const doc = await add();
      good(await relate(officer, doc, link("CASE", CASE2)));
      const [evidence] = await Promise.all([attach(officer, CASE, doc.v), unlink(colleague, doc, doc.linkId)]);
      assert.equal(evidence.ok, true);
      const { links } = await service.get(officer, T, doc.id);
      assert.ok(links.some((entry) => entry.linkedId === CASE && entry.removedAt === null));
    }
  });
});
