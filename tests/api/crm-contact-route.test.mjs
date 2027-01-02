// The HTTP side of contacts, planned contacts and the timeline (W5, CRM step 3).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createApp } from "../../apps/api/src/app.ts";
import { permissionsFromRoles } from "../../apps/api/src/auth/model.ts";
import { buildAppOptions } from "../../apps/api/src/bootstrap.ts";
import { CONTACT_DIRECTIONS, CRM_LISTS, PLANNED_STATUSES, TIMELINE_TYPES } from "../../apps/api/src/domain/crm.ts";

const T = "11111111-1111-1111-1111-111111111111";
const OTHER = "99999999-9999-9999-9999-999999999999";
const ID = "55555555-0000-4000-8000-00000000000b";
const AT = "2027-01-01T10:00:00.000Z";
const schemas = JSON.parse(readFileSync(new URL("../../schemas/openapi/mvp-read-and-status.openapi.json", import.meta.url), "utf8")).components.schemas;
const quiet = { info() {}, warn() {}, error() {} };
const officer = permissionsFromRoles(["staff.operations_officer"]);
const person = (permissions = officer) => ({
  subject: "officer", clientId: "web", tenantId: T, branchIds: [], roles: [], permissions, expiresAt: 9_999_999_999, kind: "staff"
});

async function withApp(options, run) {
  const server = createApp({ logger: quiet, ...options }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const call = async (path, { method = "GET", body, headers = {} } = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method, headers: { authorization: "Bearer t", "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body)
    });
    const json = await res.json();
    return { status: res.status, body: json, code: json.error?.code };
  };
  try { await run(call); } finally { await new Promise((resolve) => server.close(resolve)); }
}

const METHODS = ["listContacts", "recordContact", "withdrawContact", "planContact", "listPlannedContacts", "changePlannedContact", "finishPlannedContact", "timeline"];
/** Every method refuses unless the test gives it an answer. */
function withCrm(answers, run, who = person()) {
  const asked = [];
  const service = Object.fromEntries(METHODS.map((name) => [name, async (...args) => {
    asked.push([name, ...args]);
    if (!(name in answers)) throw new Error(`${name} was not expected`);
    return answers[name];
  }]));
  return withApp({ crm: { verifier: { verify: async () => who }, service } }, (call) => run(call, asked));
}

const contact = {
  contactId: ID, customerNumber: "42", method: "PHONE", direction: "INCOMING", contactedAt: AT, text: "Hello", branchCode: "north", authorSubject: "officer",
  createdAt: AT, withdrawnBySubject: null, withdrawnAt: null, withdrawReason: null
};
const plan = {
  plannedContactId: ID, customerNumber: "42", customerName: "A. Customer", assigneeSubject: "officer", dueAt: AT, method: "PHONE", purpose: "Call back", place: null,
  branchCode: "north", plannedBySubject: "officer", createdAt: AT, status: "PLANNED", late: true, finishedBySubject: null, finishedAt: null, cancelReason: null,
  contactId: null, version: 3
};
const entry = {
  entryId: ID, type: "RELATIONSHIP", event: "ASSIGNED", at: AT, actorSubject: "manager", recordId: null, code: null, restricted: false, withdrawn: false,
  direction: null, text: null, reason: "Moved", managerSubject: "officer", branchCode: "north"
};
const KEY = { "idempotency-key": "key-12345678" };
const base = `/api/v1/tenants/${T}`;
const post = (body, headers = KEY) => ({ method: "POST", body, headers });
const CONTACT = { method: "PHONE", direction: "INCOMING", contacted_at: AT, text: "Hello" };
const PLAN = { assignee_subject: "officer", due_at: AT, method: "PHONE", purpose: "Call back" };
const next = { at: AT, id: ID };

test("a contact and a plan are written with what was sent, and a repeat answers 200", async () => {
  const answers = { recordContact: { ok: true, value: contact }, planContact: { ok: true, value: plan } };
  await withCrm(answers, async (call, asked) => {
    const made = await call(`${base}/customers/42/contacts`, post({ ...CONTACT, branch_code: "north" }));
    assert.equal(made.status, 201);
    assert.deepEqual(made.body, {
      id: ID, customer_id: "42", method: "PHONE", direction: "INCOMING", contacted_at: AT, text: "Hello", branch_code: "north", author_subject: "officer",
      created_at: AT, withdrawn_by_subject: null, withdrawn_at: null, withdraw_reason: null
    });
    assert.deepEqual(asked[0].slice(2, 5), [T, "42", { method: "PHONE", direction: "INCOMING", contactedAt: AT, text: "Hello", branchCode: "north" }]);
    const planned = await call(`${base}/customers/42/planned-contacts`, post({ ...PLAN, place: "Main street" }));
    assert.equal(planned.status, 201);
    assert.deepEqual([planned.body.customer_name, planned.body.late, planned.body.version], ["A. Customer", true, 3]);
    assert.deepEqual(asked[1].slice(2, 5), [T, "42", { assigneeSubject: "officer", dueAt: AT, method: "PHONE", purpose: "Call back", place: "Main street", branchCode: null }]);
    assert.deepEqual([asked[0][5].operation, asked[1][5].operation], ["crm.contact_record", "crm.contact_plan"]);
    await call(`${base}/customers/43/contacts`, post({ ...CONTACT, branch_code: "north" }));
    assert.notEqual(asked[2][5].fingerprint, asked[0][5].fingerprint, "the customer is part of what a key stands for");
  });
  await withCrm(Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, { ...v, replayed: true }])), async (call) => {
    assert.equal((await call(`${base}/customers/42/contacts`, post(CONTACT))).status, 200);
    assert.equal((await call(`${base}/customers/42/planned-contacts`, post(PLAN))).status, 200);
  });
});

test("a plan is moved and ended with only what each way of ending takes", async () => {
  await withCrm({
    changePlannedContact: { ok: true, value: plan }, finishPlannedContact: { ok: true, value: plan }, withdrawContact: { ok: true, value: { contactId: ID, withdrawnAt: AT } }
  }, async (call, asked) => {
    const at = `${base}/planned-contacts/${ID.toUpperCase()}`;
    assert.equal((await call(`${at}/change`, post({ due_at: AT, expected_version: 3 }))).status, 200);
    assert.deepEqual(asked[0].slice(3, 5), [ID, { dueAt: AT, assigneeSubject: null, expectedVersion: 3 }]);
    for (const [body, expected] of [
      [{ outcome: "DONE", text: "Hi", expected_version: 3 }, { outcome: "DONE", text: "Hi", contactedAt: null, expectedVersion: 3 }],
      [{ outcome: "DONE", text: "Hi", contacted_at: AT, expected_version: 3 }, { outcome: "DONE", text: "Hi", contactedAt: AT, expectedVersion: 3 }],
      [{ outcome: "MISSED", expected_version: 3 }, { outcome: "MISSED", expectedVersion: 3 }],
      [{ outcome: "CANCELLED", reason: "Away", expected_version: 3 }, { outcome: "CANCELLED", reason: "Away", expectedVersion: 3 }]
    ]) {
      assert.equal((await call(`${at}/finish`, post(body))).status, 200);
      assert.deepEqual(asked.at(-1)[4], expected);
    }
    assert.deepEqual((await call(`${base}/crm-contacts/${ID}/withdraw`, post({ reason: "Mistake" }))).body, { id: ID, withdrawn_at: AT });
    assert.deepEqual([asked[0][5].operation, asked[1][5].operation, asked.at(-1)[5].operation], ["crm.planned_contact_change", "crm.planned_contact_finish", "crm.contact_withdraw"]);
  });
});

test("lists and the timeline pass on their filters, and give back a cursor that works", async () => {
  await withCrm({
    listContacts: { ok: true, value: { contacts: [contact], nextCursor: next } }, listPlannedContacts: { ok: true, value: { planned: [plan], nextCursor: next } },
    timeline: { ok: true, value: { entries: [entry], nextCursor: next, unavailable: ["DOCUMENT"] } }
  }, async (call, asked) => {
    const line = await call(`${base}/customers/42/timeline`);
    assert.deepEqual(line.body.data, [{
      id: ID, type: "RELATIONSHIP", event: "ASSIGNED", at: AT, actor_subject: "manager", record_id: null, code: null, restricted: false, withdrawn: false,
      direction: null, text: null, reason: "Moved", manager_subject: "officer", branch_code: "north"
    }]);
    assert.deepEqual([line.body.unavailable, line.body.page.limit, line.body.page.has_more], [["DOCUMENT"], 25, true]);
    assert.deepEqual(asked[0].slice(3), ["42", { type: null, actorSubject: null, from: null, to: null, limit: 25, cursor: null }]);
    const cursor = line.body.page.next_cursor;
    await call(`${base}/customers/42/timeline?type=CASE&actor_subject=a&from=2026-01-01T00:00:00Z&to=${AT}&limit=100&cursor=${cursor}`);
    assert.deepEqual(asked[1][4], { type: "CASE", actorSubject: "a", from: "2026-01-01T00:00:00Z", to: AT, limit: 100, cursor: next });
    const plans = await call(`${base}/planned-contacts`);
    assert.deepEqual(asked[2][3], { mine: false, customerNumber: null, status: null, from: null, to: null, limit: 25, cursor: null });
    await call(`${base}/planned-contacts?mine=true&customer_id=42&status=PLANNED&to=${AT}&cursor=${cursor}`);
    assert.deepEqual(asked[3][3], { mine: true, customerNumber: "42", status: "PLANNED", from: null, to: AT, limit: 25, cursor: next });
    const contacts = await call(`${base}/customers/42/contacts?limit=5&cursor=${cursor}`);
    assert.deepEqual(asked[4][4], { limit: 5, cursor: next });
    for (const [body, name] of [[line.body, "Timeline"], [plans.body, "PlannedContact"], [contacts.body, "CrmContact"]]) {
      const [whole, one] = [schemas[`${name}Page`], schemas[name === "Timeline" ? "TimelineEntry" : name]];
      assert.deepEqual(Object.keys(body).sort(), [...whole.required].sort(), `${name} page`);
      assert.deepEqual(Object.keys(body.data[0]).sort(), [...one.required].sort(), name);
    }
  });
  assert.deepEqual(schemas.TimelineType.enum, [...TIMELINE_TYPES]);
  assert.deepEqual(schemas.PlannedContactStatus.enum, [...PLANNED_STATUSES]);
  assert.deepEqual(schemas.CrmContactDirection.enum, [...CONTACT_DIRECTIONS]);
  assert.deepEqual(schemas.CrmCodes.properties.codes.required, [...CRM_LISTS]);
});

test("bad input is refused before anything is asked", async () => {
  await withCrm({}, async (call, asked) => {
    const at = `/planned-contacts/${ID}`;
    const done = { outcome: "DONE", text: "Hi", expected_version: 1 };
    for (const [name, path, options] of [
      ...Object.keys(CONTACT).map((gone) => [`no ${gone}`, "/customers/42/contacts", post({ ...CONTACT, [gone]: undefined })]),
      ...Object.keys(PLAN).map((gone) => [`no ${gone}`, "/customers/42/planned-contacts", post({ ...PLAN, [gone]: undefined })]),
      ["another direction", "/customers/42/contacts", post({ ...CONTACT, direction: "SIDEWAYS" })],
      ["a time without a zone", "/customers/42/contacts", post({ ...CONTACT, contacted_at: "2027-01-01T10:00:00" })],
      ["a method that is no code", "/customers/42/contacts", post({ ...CONTACT, method: "by phone" })],
      ["a text too long", "/customers/42/contacts", post({ ...CONTACT, text: "x".repeat(4001) })],
      ["an unknown field", "/customers/42/contacts", post({ ...CONTACT, level: "RESTRICTED" })],
      ["a contact without a key", "/customers/42/contacts", post(CONTACT, {})],
      ["a purpose too long", "/customers/42/planned-contacts", post({ ...PLAN, purpose: "x".repeat(201) })],
      ["a date for a plan", "/customers/42/planned-contacts", post({ ...PLAN, due_at: "tomorrow" })],
      ["a plan without a key", "/customers/42/planned-contacts", post(PLAN, {})],
      ["a change without a version", `${at}/change`, post({ due_at: AT })],
      ["a change of purpose", `${at}/change`, post({ purpose: "x", expected_version: 1 })],
      ["a change to no time", `${at}/change`, post({ due_at: "x", expected_version: 1 })],
      ["a plan that is no UUID", "/planned-contacts/7/change", post({ due_at: AT, expected_version: 1 })],
      ["ending without saying how", `${at}/finish`, post({ expected_version: 1 })],
      ["ending as planned", `${at}/finish`, post({ outcome: "PLANNED", expected_version: 1 })],
      ["ending with nothing", `${at}/finish`, { method: "POST", headers: KEY }],
      ["a list", `${at}/finish`, post([done])],
      ["done without words", `${at}/finish`, post({ ...done, text: undefined })],
      ["done with a reason", `${at}/finish`, post({ ...done, reason: "x" })],
      ["missed with words", `${at}/finish`, post({ ...done, outcome: "MISSED" })],
      ["cancelled without a reason", `${at}/finish`, post({ outcome: "CANCELLED", expected_version: 1 })],
      ["ending without a version", `${at}/finish`, post({ outcome: "MISSED" })],
      ["ending without a key", `${at}/finish`, post(done, {})],
      ["withdrawing without a reason", `/crm-contacts/${ID}/withdraw`, post({})],
      ["withdrawing without a key", `/crm-contacts/${ID}/withdraw`, post({ reason: "x" }, {})],
      ...["type=LETTER", "from=yesterday", `from=${AT}&to=${AT}`, "limit=0", "limit=101", "cursor=zzz", "actor_subject=", "mine=true", "type=CASE&type=NOTE"]
        .map((query) => [query, `/customers/42/timeline?${query}`, {}]),
      ...["mine=yes", "status=LATE", "customer_id=4%202", "lead_id=1", "to=x"].map((query) => [query, `/planned-contacts?${query}`, {}]),
      ["a contact filter", "/customers/42/contacts?method=PHONE", {}]
    ]) assert.equal((await call(base + path, options)).status, 400, name);
    assert.deepEqual(asked, []);
  });
});

test("each refusal has its own answer and points at its own field", async () => {
  for (const [error, status, code, field] of [
    [{ code: "crm_contact_not_found" }, 404, "BANKOS_CRM_CONTACT_NOT_FOUND"], [{ code: "crm_plan_limit" }, 409, "BANKOS_CRM_PLAN_LIMIT"],
    [{ code: "crm_already_final" }, 409, "BANKOS_CRM_ALREADY_FINAL"], [{ code: "version_conflict" }, 409, "BANKOS_RESOURCE_VERSION_CONFLICT"],
    [{ code: "crm_time_invalid", field: "contacted_at" }, 400, "BANKOS_VALIDATION_ERROR", "contacted_at"],
    [{ code: "crm_code_unknown", field: "method" }, 400, "BANKOS_CRM_CODE_UNKNOWN", "method"], [{ code: "crm_code_unknown" }, 400, "BANKOS_CRM_CODE_UNKNOWN", "category"],
    [{ code: "crm_manager_unknown", field: "assignee_subject" }, 400, "BANKOS_VALIDATION_ERROR", "assignee_subject"],
    [{ code: "crm_text_invalid", field: "purpose" }, 400, "BANKOS_VALIDATION_ERROR", "purpose"]
  ]) {
    await withCrm({ planContact: { ok: false, error: { message: "No.", ...error } } }, async (call) => {
      const got = await call(`${base}/customers/42/planned-contacts`, post({ ...PLAN, purpose: "Private words" }));
      assert.deepEqual([got.status, got.code], [status, code]);
      if (field !== undefined) assert.equal(got.body.error.details[0].field, field);
      assert.doesNotMatch(JSON.stringify(got.body), /Private/);
    });
  }
});

test("each route needs its permission and customer.read, in the caller's institution", async () => {
  for (const [path, options, needs] of [
    ["/customers/42/contacts", {}, "crm.view"], ["/customers/42/timeline", {}, "crm.view"], ["/planned-contacts", {}, "crm.view"],
    [`/crm-contacts/${ID}/withdraw`, post({ reason: "x" }), "crm.view"], ["/customers/42/contacts", post(CONTACT), "crm.record"],
    ["/customers/42/planned-contacts", post(PLAN), "crm.record"], [`/planned-contacts/${ID}/change`, post({ due_at: AT, expected_version: 1 }), "crm.record"],
    [`/planned-contacts/${ID}/finish`, post({ outcome: "MISSED", expected_version: 1 }), "crm.record"]
  ]) {
    for (const gone of [needs, "customer.read"]) {
      await withCrm({}, async (call, asked) => {
        assert.equal((await call(base + path, options)).status, 403, `${path} without ${gone}`);
        assert.deepEqual(asked, []);
      }, person(officer.filter((p) => p !== gone)));
    }
    await withCrm({}, async (call, asked) => {
      assert.equal((await call(`/api/v1/tenants/${OTHER}${path}`, options)).status, 403, `${path} elsewhere`);
      assert.deepEqual(asked, []);
    });
  }
});

test("the running API shows documents on the timeline only while they are switched on", async () => {
  // The pool stands for a database that holds one linked document and nothing else.
  const row = { id: ID, document_id: ID, document_type: "letter", classification: "CONFIDENTIAL", title: "Passport", added_at: new Date(AT), subject: "officer" };
  const pool = { query: async (sql) => ({ rows: /FROM document_link/.test(sql) ? [row] : [], rowCount: 0 }) };
  const cbaAdapter = {
    descriptor: { adapterId: "stub", displayName: "Stub", capabilities: [] }, health: async () => ({ status: "up" }),
    readCustomer: async () => ({ id: "42", display_name: "A. Customer", source: { system: "core", as_of: AT }, phone_masked: null })
  };
  for (const [documents, expected] of [[{}, ["DOCUMENT"]], [undefined, []]]) {
    const { crm } = buildAppOptions({ verifier: { verify: async () => person() }, pool, cbaAdapter, documents });
    await withApp({ crm }, async (call) => {
      const got = await call(`${base}/customers/42/timeline`);
      assert.deepEqual([got.status, got.body.data.map((e) => e.type)], [200, expected]);
    });
  }
});
