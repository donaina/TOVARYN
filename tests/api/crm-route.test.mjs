// The HTTP side of notes about a customer, and the record of who opened one (W5, CRM steps 1 and 2).
import assert from "node:assert/strict";
import test from "node:test";

import { createApp } from "../../apps/api/src/app.ts";
import { permissionsFromRoles } from "../../apps/api/src/auth/model.ts";
import { buildAppOptions } from "../../apps/api/src/bootstrap.ts";

const T = "11111111-1111-1111-1111-111111111111";
const OTHER = "99999999-9999-9999-9999-999999999999";
const NOTE = "55555555-0000-4000-8000-00000000000b";
const AT = "2027-01-01T10:00:00.000Z";
const quiet = { info() {}, warn() {}, error() {} };
const officer = permissionsFromRoles(["staff.operations_officer"]);

const person = (permissions = officer, more = {}) => ({
  subject: "officer", clientId: "web", tenantId: T, branchIds: [], roles: [], permissions, expiresAt: 9_999_999_999, kind: "staff", ...more
});
const verifierFor = (who) => ({ verify: async () => who });
const note = (more = {}) => ({
  noteId: NOTE, customerNumber: "42", level: "STANDARD", category: null, branchCode: "north", text: "Hello", authorSubject: "officer",
  createdAt: AT, withdrawnBySubject: null, withdrawnAt: null, withdrawReason: null, ...more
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

/** Every method refuses unless the test gives it an answer. */
function withCrm(answers, run, who = person()) {
  const asked = [];
  const service = Object.fromEntries(["codes", "relationship", "assignManager", "portfolio", "listNotes", "addNote", "openNote", "withdrawNote"].map((name) => [
    name, async (...args) => {
      asked.push([name, ...args]);
      if (!(name in answers)) throw new Error(`${name} was not expected`);
      return answers[name];
    }
  ]));
  return withApp({ crm: { verifier: verifierFor(who), service } }, (call) => run(call, asked));
}
const looksAfter = (more = {}) => ({
  customerNumber: "42", recorded: true, branch: { code: "north", label: "North" }, managerSubject: "officer", since: AT, name: "A. Customer", nameAsOf: AT, version: 3, ...more
});
const looksAfterWire = {
  customer_id: "42", recorded: true, branch: { code: "north", label: "North" }, manager_subject: "officer", since: AT, name: "A. Customer", name_as_of: AT, version: 3
};
const KEY = { "idempotency-key": "key-12345678" };
const base = `/api/v1/tenants/${T}`;
const post = (body, headers = KEY) => ({ method: "POST", body, headers });

test("a note is written with what was sent, and a repeat answers 200", async () => {
  await withCrm({ addNote: { ok: true, value: note() } }, async (call, asked) => {
    const made = await call(`${base}/customers/42/notes`, post({ text: "Hello", level: "STANDARD", branch_code: "north" }));
    assert.equal(made.status, 201);
    assert.deepEqual(made.body, {
      id: NOTE, customer_id: "42", level: "STANDARD", category: null, branch_code: "north", text: "Hello", author_subject: "officer",
      created_at: AT, withdrawn_by_subject: null, withdrawn_at: null, withdraw_reason: null
    });
    const [, , tenantId, customer, request, key] = asked[0];
    assert.deepEqual([tenantId, customer, request, key.operation], [T, "42", { text: "Hello", level: "STANDARD", category: null, branchCode: "north" }, "crm.note_add"]);
    await call(`${base}/customers/43/notes`, post({ text: "Hello", level: "STANDARD", branch_code: "north" }));
    assert.notEqual(asked[1][5].fingerprint, key.fingerprint, "the customer is part of what a key stands for");
  });
  await withCrm({ addNote: { ok: true, value: note(), replayed: true } }, async (call) => {
    assert.equal((await call(`${base}/customers/42/notes`, post({ text: "Hello", level: "STANDARD" }))).status, 200);
  });
});

test("bad input is refused before anything is asked", async () => {
  await withCrm({}, async (call, asked) => {
    const good = { text: "Hello", level: "STANDARD" };
    for (const [name, path, options] of [
      ["no text", "/customers/42/notes", post({ level: "STANDARD" })],
      ["no level", "/customers/42/notes", post({ text: "Hello" })],
      ["another level", "/customers/42/notes", post({ ...good, level: "SECRET" })],
      ["too long", "/customers/42/notes", post({ ...good, text: "x".repeat(4001) })],
      ["a character that cannot be stored", "/customers/42/notes", post({ ...good, text: "a\u0000b" })],
      ["an unknown field", "/customers/42/notes", post({ ...good, author: "someone" })],
      ["a list", "/customers/42/notes", post([good])],
      ["no key", "/customers/42/notes", post(good, {})],
      ["a customer number with spaces", "/customers/4%202/notes", post(good)],
      ["a path as a number", "/customers/4%2F2/notes", post(good)],
      ["a page too large", "/customers/42/notes?limit=101", {}],
      ["a broken cursor", "/customers/42/notes?cursor=zzz", {}],
      ["an unknown filter", "/customers/42/notes?author=x", {}],
      ["a note that is no UUID", "/crm-notes/7/open", post({}, {})],
      ["something sent when opening", `/crm-notes/${NOTE}/open`, post({ reason: "x" }, {})],
      ["no reason", `/crm-notes/${NOTE}/withdraw`, post({})],
      ["assigning without saying whom", "/customers/42/relationship/assign", post({ branch_code: "north", reason: "x", expected_version: 0 })],
      ["assigning without a reason", "/customers/42/relationship/assign", post({ manager_subject: "a", expected_version: 0 })],
      ["assigning without a version", "/customers/42/relationship/assign", post({ manager_subject: "a", reason: "x" })],
      ["half a version", "/customers/42/relationship/assign", post({ manager_subject: "a", reason: "x", expected_version: 0.5 })],
      ["a version below 0", "/customers/42/relationship/assign", post({ manager_subject: "a", reason: "x", expected_version: -1 })],
      ["a version in words", "/customers/42/relationship/assign", post({ manager_subject: "a", reason: "x", expected_version: "1" })],
      ["assigning without a key", "/customers/42/relationship/assign", post({ manager_subject: "a", reason: "x", expected_version: 0 }, {})],
      ["a list page too large", "/portfolio?limit=101", {}],
      ["an empty list page", "/portfolio?limit=0", {}],
      ["a list cursor that is none", "/portfolio?cursor=abc", {}],
      ["nobody's list", "/portfolio?manager_subject=", {}],
      ["two people's lists", "/portfolio?manager_subject=a&manager_subject=b", {}],
      ["a list filter that is none", "/portfolio?name=x", {}],
      ["withdrawing without a key", `/crm-notes/${NOTE}/withdraw`, post({ reason: "x" }, {})]
    ]) assert.equal((await call(base + path, options)).status, 400, name);
    assert.deepEqual(asked, []);
  }, person(permissionsFromRoles(["staff.operations_manager"])));
});

test("each refusal has its own answer, and none repeats the note", async () => {
  for (const [code, status, name] of [
    ["crm_permission", 403, "BANKOS_AUTH_PERMISSION_DENIED"], ["crm_text_invalid", 400, "BANKOS_VALIDATION_ERROR"], ["crm_category_required", 400, "BANKOS_VALIDATION_ERROR"],
    ["crm_code_unknown", 400, "BANKOS_CRM_CODE_UNKNOWN"], ["crm_branch_unknown", 400, "BANKOS_CRM_CODE_UNKNOWN"], ["crm_manager_unknown", 400, "BANKOS_VALIDATION_ERROR"],
    ["crm_unchanged", 400, "BANKOS_VALIDATION_ERROR"], ["version_conflict", 409, "BANKOS_RESOURCE_VERSION_CONFLICT"], ["crm_branch_required", 400, "BANKOS_CRM_BRANCH_REQUIRED"],
    ["crm_branch_not_allowed", 403, "BANKOS_CRM_BRANCH_NOT_ALLOWED"], ["crm_customer_unknown", 404, "BANKOS_CRM_CUSTOMER_UNKNOWN"],
    ["crm_customer_unchecked", 503, "BANKOS_CRM_CUSTOMER_UNCHECKED"], ["crm_note_not_found", 404, "BANKOS_CRM_NOTE_NOT_FOUND"],
    ["crm_already_final", 409, "BANKOS_CRM_ALREADY_FINAL"], ["idempotency_conflict", 409, null], ["unknown_actor", 403, null]
  ]) {
    await withCrm({ addNote: { ok: false, error: { code, message: "No." } } }, async (call) => {
      const got = await call(`${base}/customers/42/notes`, post({ text: "Private words", level: "STANDARD" }));
      assert.equal(got.status, status, code);
      if (name !== null) assert.equal(got.code, name);
      assert.doesNotMatch(JSON.stringify(got.body), /Private/);
    });
  }
});

test("a note, a page, the lists and the relationship are read", async () => {
  const at = { at: AT, id: NOTE };
  await withCrm({
    listNotes: { ok: true, value: { notes: [note({ level: "RESTRICTED", text: null, branchCode: null })], nextCursor: at } },
    openNote: { ok: true, value: note() }, withdrawNote: { ok: true, value: { noteId: NOTE, withdrawnAt: AT } },
    codes: { NOTE_CATEGORY: [] }, relationship: { ok: true, value: looksAfter() }
  }, async (call, asked) => {
    const page = await call(`${base}/customers/42/notes`);
    assert.deepEqual([page.body.data[0].text, page.body.page.limit, page.body.page.has_more], [null, 25, true]);
    await call(`${base}/customers/42/notes?limit=100&cursor=${page.body.page.next_cursor}`);
    assert.deepEqual(asked[1][4], { limit: 100, cursor: at });
    assert.equal((await call(`${base}/crm-notes/${NOTE.toUpperCase()}/open`, post({}, {}))).body.text, "Hello");
    assert.equal(asked[2][3], NOTE);
    assert.deepEqual((await call(`${base}/crm-notes/${NOTE}/withdraw`, post({ reason: "Mistake" }))).body, { id: NOTE, withdrawn_at: AT });
    assert.deepEqual((await call(`${base}/crm-codes`)).body, { codes: { NOTE_CATEGORY: [] } });
    assert.deepEqual((await call(`${base}/customers/42/relationship`)).body, looksAfterWire);
  });
});

test("a customer is given to someone, and lists are read a page at a time", async () => {
  const who = person(permissionsFromRoles(["staff.operations_manager"]));
  await withCrm({
    assignManager: { ok: true, value: looksAfter() }, portfolio: { ok: true, value: { customers: [looksAfter()], next: NOTE } }
  }, async (call, asked) => {
    const made = await call(`${base}/customers/42/relationship/assign`, post({ manager_subject: null, branch_code: "north", reason: "On leave", expected_version: 2 }));
    assert.deepEqual([made.status, made.body], [200, looksAfterWire]);
    assert.deepEqual(asked[0].slice(3, 5), ["42", { managerSubject: null, branchCode: "north", reason: "On leave", expectedVersion: 2 }]);
    assert.equal(asked[0][5].operation, "crm.manager_assign");
    const page = await call(`${base}/portfolio`);
    assert.deepEqual(page.body, { data: [looksAfterWire], page: { limit: 25, next_cursor: NOTE, has_more: true } });
    assert.deepEqual(asked[1][3], { managerSubject: null, branchCode: null, limit: 25, after: null });
    await call(`${base}/portfolio?manager_subject=colleague&branch_code=north&limit=100&cursor=${page.body.page.next_cursor}`);
    assert.deepEqual(asked[2][3], { managerSubject: "colleague", branchCode: "north", limit: 100, after: NOTE });
  }, who);
  await withCrm({}, async (call, asked) => {
    assert.equal((await call(`${base}/customers/42/relationship/assign`, post({ manager_subject: "a", reason: "x", expected_version: 0 }))).status, 403, "an officer");
    assert.deepEqual(asked, []);
  });
});

test("each route needs its permission and customer.read, in the caller's institution", async () => {
  const routes = [
    ["/portfolio", {}, "crm.view"], ["/crm-codes", {}, "crm.view"], ["/customers/42/relationship", {}, "crm.view"], ["/customers/42/notes", {}, "crm.view"],
    ["/customers/42/notes", post({ text: "x", level: "STANDARD" }), "crm.record"],
    [`/crm-notes/${NOTE}/open`, post({}, {}), "crm.view"], [`/crm-notes/${NOTE}/withdraw`, post({ reason: "x" }), "crm.view"]
  ];
  for (const [path, options, needs] of routes) {
    const lacking = path === "/crm-codes" ? [needs] : [needs, "customer.read"];
    for (const gone of lacking) {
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

// ── Who opened a customer ────────────────────────────────────────────────────

const shown = { id: "42", display_name: "A. Customer", source: { system: "core", as_of: AT }, phone_masked: null };
const failing = (type) => { const error = new Error("no"); error.type = type; return error; };

function withCustomers({ read = async () => shown, record, keepName, who = person() }, run) {
  // `null` stands for an API with no database.
  const recorded = [];
  return withApp({
    customers: {
      verifier: verifierFor(who), cbaAdapter: { health: async () => ({ status: "up" }), readCustomer: read },
      keepName, record: record === null ? undefined : record === undefined ? async (event) => { recorded.push(event); } : record
    }
  }, (call) => run(call, recorded));
}

test("each opening of a customer leaves one record, refused and failed ones too", async () => {
  for (const [name, options, status, outcome, result] of [
    ["shown", {}, 200, "SUCCEEDED", "shown"],
    ["no such customer", { read: async () => { throw failing("not_found"); } }, 404, "FAILED", "not_found"],
    ["the core is down", { read: async () => { throw failing("transport_error"); } }, 503, "FAILED", "not_read"],
    ["no permission", { who: person(permissionsFromRoles(["staff.compliance_officer"])), read: async () => assert.fail("not asked") }, 403, "DENIED", "missing_permission"]
  ]) {
    await withCustomers(options, async (call, recorded) => {
      assert.equal((await call("/api/v1/customers/42", { headers: { "x-correlation-id": "corr-7" } })).status, status, name);
      assert.equal(recorded.length, 1, name);
      const [e] = recorded;
      assert.deepEqual([e.action, e.outcome, e.resourceType, e.resourceId, e.actor.id, e.tenantId, e.correlationId, e.metadata],
        ["customer.opened", outcome, "CUSTOMER", "42", "officer", T, "corr-7", { result }], name);
      assert.doesNotMatch(JSON.stringify(e), /A\. Customer/);
    });
  }
});

test("a customer is not shown when the opening cannot be recorded", async () => {
  for (const record of [async () => { throw new Error("database is down"); }, null]) {
    await withCustomers({ record }, async (call) => {
      const got = await call("/api/v1/customers/42");
      assert.equal(got.status, 503);
      assert.doesNotMatch(JSON.stringify(got.body), /A\. Customer|database/);
    });
  }
});

test("the record names the customer who was shown, whatever way the number was typed", async () => {
  await withCustomers({}, async (call, recorded) => {
    await call("/api/v1/customers/042");
    assert.equal(recorded[0].resourceId, "42");
  });
});

test("the name copy is refreshed from what was shown, and its failure or delay stops nobody", async () => {
  const kept = [];
  for (const keepName of [async (...args) => { kept.push(args); }, async () => { throw new Error("database is down"); }, () => new Promise(() => {})]) {
    await withCustomers({ keepName }, async (call) => assert.equal((await call("/api/v1/customers/042")).body.display_name, "A. Customer"));
  }
  assert.deepEqual(kept, [[T, "42", { name: "A. Customer", asOf: AT }]]);
  await withCustomers({ keepName: async () => assert.fail("not shown, not kept"), record: async () => { throw new Error("down"); } }, async (call) => {
    assert.equal((await call("/api/v1/customers/42")).status, 503);
  });
});

test("a number that is none is refused, and nothing is recorded or asked", async () => {
  await withCustomers({ read: async () => assert.fail("not asked") }, async (call, recorded) => {
    for (const bad of ["4%202", "..%2Foffices", "x".repeat(101)]) assert.equal((await call(`/api/v1/customers/${bad}`)).status, 400, bad);
    assert.deepEqual(recorded, []);
  });
});

test("the running API keeps one record per customer, whatever way the number is typed", async () => {
  // The core finds customer 42 for "042" too. The pool stands for a database with no record yet.
  const asked = [];
  const pool = { query: async () => ({ rows: [], rowCount: 0 }), connect: async () => assert.fail("nothing may be written") };
  const adapter = (readCustomer) => ({ descriptor: { adapterId: "stub", displayName: "Stub", capabilities: [] }, health: async () => ({ status: "up" }), readCustomer });
  const options = (read) => buildAppOptions({ verifier: verifierFor(person()), pool, cbaAdapter: adapter(read) });
  const send = (call, number) => call(`${base}/customers/${number}/notes`, post({ text: "Hello", level: "STANDARD" }));
  await withApp({ ...options(async (p) => { asked.push(p); return shown; }), logger: quiet }, async (call) => {
    assert.equal((await send(call, "042")).code, "BANKOS_CRM_CUSTOMER_UNKNOWN");
    assert.deepEqual(asked, [{ tenantId: T, customerId: "042" }]);
  });
  for (const [type, code] of [["not_found", "BANKOS_CRM_CUSTOMER_UNKNOWN"], ["authorization", "BANKOS_CRM_CUSTOMER_UNCHECKED"], ["transport_error", "BANKOS_CRM_CUSTOMER_UNCHECKED"], ["rate_limited", "BANKOS_CRM_CUSTOMER_UNCHECKED"]]) {
    await withApp({ ...options(async () => { throw failing(type); }), logger: quiet }, async (call) => assert.equal((await send(call, "42")).code, code, type));
  }
});
