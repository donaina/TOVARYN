// The staff pages, rendered against the real API routes (issue #161).

import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { applyCaseCommand, CASE_STATUSES, canTransition } from "../../apps/api/src/domain/case.ts";
import { applyResolutionCommand } from "../../apps/api/src/domain/operation-resolution.ts";
import { SESSION, verifierFor, withPage } from "./support/page-harness.mjs";

const AT = "2026-12-13T10:00:00.000Z";
const CASE_ID = "33333333-0000-0000-0000-000000000003";

function caseView(overrides = {}) {
  return {
    state: {
      caseId: CASE_ID, tenantId: SESSION.tenantId, caseType: "CUSTOMER_COMPLAINT", status: "NEW", priority: "NORMAL",
      summary: "Duplicate debit reported", assigneeSubject: null, customerReference: "CUST-1", resolutionNote: null,
      openedBySubject: "staff-1", openedAt: AT, updatedAt: AT, slaDueAt: null, resolvedAt: null, closedAt: null, version: 0,
      ...overrides
    },
    linkedRequestIds: []
  };
}

/** The institution's lists. Empty unless a test loads them, as for a new institution. */
function caseLists({ types = [], branches = [], teams = [], permissions = ["case.view"] } = {}) {
  return { verifier: verifierFor(permissions), store: { codes: async () => ({}), caseTypes: async () => types, branches: async () => branches, teams: async () => teams } };
}

function caseApi(overrides = {}) {
  const calls = { list: [], create: [] };
  return {
    calls,
    api: {
      caseLists: caseLists(overrides),
      cases: {
        verifier: verifierFor(["case.view", "case.create"]),
        service: {
          list: async (_principal, query) => {
            calls.list.push(query);
            return overrides.list?.(query) ?? { cases: [caseView()], nextCursor: null };
          },
          get: async () => caseView(),
          create: async (_p, tenantId, request) => {
            calls.create.push({ tenantId, request });
            return overrides.created ?? { ok: true, view: caseView() };
          }
        }
      }
    }
  };
}

test("the case list renders what the API returns", async () => {
  const { api, calls } = caseApi();
  await withPage({ page: "cases/(work)", api }, async ({ see, el }) => {
    await see("Duplicate debit reported");
    assert.ok(el.querySelector(`a[href="/cases/${CASE_ID}"]`), "each case links to its detail page");
  });
  assert.equal(calls.list[0].tenantId, SESSION.tenantId, "the signed-in institution is used");
});

test("the case list loads the next page", async () => {
  const second = "44444444-0000-0000-0000-000000000004";
  const { api } = caseApi({
    list: (q) => q.cursor
      ? { cases: [caseView({ caseId: second, summary: "Second page case" })], nextCursor: null }
      : { cases: [caseView()], nextCursor: { openedAt: AT, id: CASE_ID } }
  });
  await withPage({ page: "cases/(work)", api }, async ({ click, see, button, el }) => {
    await click("Load more");
    await see("Second page case");
    for (const id of [CASE_ID, second]) assert.ok(el.querySelector(`a[href="/cases/${id}"]`), id);
    assert.equal(button("Load more"), undefined);
  });
});

test("an empty case list says so", async () => {
  const { api } = caseApi({ list: () => ({ cases: [], nextCursor: null }) });
  await withPage({ page: "cases/(work)", api }, async ({ see }) => { await see("No cases here"); });
});

test("the header names the person, not the institution's id", async () => {
  const { api } = caseApi();
  await withPage({ page: "cases/(work)", api }, async ({ see, text, button }) => {
    await see("ada.maker");
    await see("Maker");
    assert.ok(button("Sign out"));
    assert.ok(!text().includes(SESSION.tenantId));
  });
});

test("a signed-in account with no institution is stopped, with a way out", async () => {
  const { api, calls } = caseApi();
  await withPage({ page: "cases/(work)", api, session: { ...SESSION, tenantId: null } }, async ({ see, button }) => {
    await see("No institution on this account");
    assert.ok(button("Sign out"));
  });
  assert.equal(calls.list.length, 0);
});

test("a signed-out visitor is sent to sign in", async () => {
  const { api } = caseApi();
  await withPage({ page: "cases/(work)", api, session: { authenticated: false, mode: "oidc" } }, async ({ navigated }) => {
    assert.ok(navigated.includes("/login"));
  });
});

test("a mistake in the create-case form keeps what was typed", async () => {
  const { api, calls } = caseApi();
  await withPage({ page: "cases/create", api }, async ({ fill, click, see, shows, el }) => {
    await see("Open a case");
    await shows("button[type=submit]:not([disabled])");
    await fill("#customerReference", "CUST-77");
    await fill("#summary", "   ");
    await click("Open case");
    await see("Say what happened first.");
    assert.equal(el.querySelector("#customerReference").value, "CUST-77");

    await fill("#summary", "Card charged twice");
    await fill("#slaDueAt", "2027-01-05T09:30");
    await click("Open case");
    await see("Case opened");
  });
  assert.equal(calls.create[0].tenantId, SESSION.tenantId);
  assert.equal(calls.create[0].request.slaDueAt, new Date("2027-01-05T09:30").toISOString());
});

test("the create-case form offers the institution's own types and asks for a branch", async () => {
  const { api, calls } = caseApi({
    types: [{ code: "LOST_CARD", label: "Lost card", kind: "STANDARD", restricted: false }, { code: "STAFF_FRAUD", label: "Staff fraud", kind: "STANDARD", restricted: true }],
    branches: [{ code: "north", label: "North Street", mine: true }, { code: "south", label: "South Road", mine: true }, { code: "west", label: "West End", mine: false }],
    created: { ok: true, view: null, receipt: { caseId: CASE_ID, caseType: "STAFF_FRAUD", openedAt: AT } }
  });
  await withPage({ page: "cases/create", api }, async ({ fill, click, see, el, text }) => {
    await see("Lost card");
    assert.doesNotMatch(text(), /Fee dispute|West End|Restricted/);
    await fill("#summary", "Money missing from a till");
    await fill("#caseType", "STAFF_FRAUD");
    await see("Restricted. Only managers");
    await click("Open case");
    await see("Choose the branch this case belongs to.");
    await fill("#branch", "south");
    await click("Open case");
    await see("This is a restricted case");
    assert.match(text(), /Staff fraud/);
    assert.equal(el.querySelector(`a[href="/cases/${CASE_ID}"]`), null, "no link to a case they cannot open");
  });
  const [{ request }] = calls.create;
  assert.deepEqual([request.caseType, request.branchCode], ["STAFF_FRAUD", "south"]);
});

test("the create-case form asks nothing about branches when there is one or none", async () => {
  for (const branches of [[], [{ code: "north", label: "North Street", mine: true }]]) {
    const { api, calls } = caseApi({ branches });
    await withPage({ page: "cases/create", api }, async ({ fill, click, see, shows, el }) => {
      await see("Fee dispute");
      await shows("button[type=submit]:not([disabled])");
      assert.equal(el.querySelector("#branch"), null);
      await fill("#summary", "Card charged twice");
      await click("Open case");
      await see("Case opened");
    });
    assert.equal(calls.create[0].request.branchCode, undefined);
  }
});

test("a case shows its branch by name and says when it is restricted", async () => {
  const setup = liveCase({ branchCode: "north", restricted: true, branches: [{ code: "north", label: "North Street", mine: true }] });
  setup.live.comments.push({ commentId: "m1", tenantId: SESSION.tenantId, caseId: CASE_ID, visibility: "INTERNAL", purpose: "BRANCH_MOVED", body: "Customer moved", authorSubject: "staff-1", createdAt: AT });
  await withPage(setup, async ({ see }) => {
    await see("Restricted case");
    await see("North Street");
    await see("Moved the case to another branch");
  });
});

test("a case shows its team, and that it was escalated and why", async () => {
  const team = "44444444-0000-0000-0000-000000000004";
  const setup = liveCase({ teamId: team, escalatedAt: AT, teams: [{ id: team, label: "Card disputes", mine: true }] });
  setup.live.comments.push({ commentId: "m1", tenantId: SESSION.tenantId, caseId: CASE_ID, visibility: "INTERNAL", purpose: "ESCALATED", body: "No answer for a week", authorSubject: "staff-1", createdAt: AT });
  await withPage(setup, async ({ see }) => {
    await see("Card disputes");
    await see(", escalated");
    await see("Escalated the case");
  });
});

test("a case says when its deadline is near, paused, moved or was missed", async () => {
  const due = new Date(Date.now() + 3_600_000).toISOString();
  for (const [state, expected] of [
    [{ slaDueAt: due, firstDueAt: due, warningHours: 4 }, ", soon"],
    [{ slaDueAt: due, firstDueAt: due, pausedAt: AT, status: "PENDING_EXTERNAL_INPUT" }, ", paused while waiting"],
    [{ slaDueAt: due, firstDueAt: AT }, ", first "],
    [{ slaDueAt: AT, firstDueAt: AT, resolvedAt: due, status: "RESOLVED" }, ", resolved late"]
  ]) {
    await withPage(liveCase(state), async ({ see }) => { await see(expected); });
  }
});

test("opening a case of a type with its own deadline says so, and sends none", async () => {
  const { api, calls } = caseApi({ types: [
    { code: "FEE", label: "Fee question", kind: "STANDARD", restricted: false, due_hours: null },
    { code: "CARD", label: "Card problem", kind: "STANDARD", restricted: false, due_hours: 48 }
  ] });
  await withPage({ page: "cases/create", api }, async ({ fill, click, see, shows, el }) => {
    await shows("button[type=submit]:not([disabled])");
    await fill("#slaDueAt", "2027-03-01T09:00");
    await fill("#caseType", "CARD");
    await see("48 hours after opening");
    assert.equal(el.querySelector("#slaDueAt"), null);
    await fill("#summary", "Card does not work");
    await click("Open case");
    await see("Case opened");
  });
  assert.deepEqual([calls.create[0].request.caseType, calls.create[0].request.slaDueAt], ["CARD", undefined]);
});

test("no page carries a hard-coded institution id", async () => {
  const app = fileURLToPath(new URL("../../apps/web/app", import.meta.url));
  for (const file of await readdir(app, { recursive: true })) {
    if (!/\.tsx?$/.test(file)) continue;
    const source = await readFile(path.join(app, file), "utf8");
    assert.doesNotMatch(source, /[0-9a-f]{8}-1111-1111-1111-[0-9a-f]{12}/, file);
  }
});

// ── Deciding a request (issue #163) ──────────────────────────────────────────

const REQUEST_ID = "22222222-0000-0000-0000-000000000002";
const CHECKER = { ...SESSION, subject: "staff-2", username: "bola.checker", roles: ["staff.checker"] };
const COMMANDS = {
  PHONE_CHANGE: { new_phone_masked: "*****1234" },
  ONBOARDING_CLIENT: {
    firstname: "Amara", lastname: "Synthetic", active: true, activation_date: "2026-12-30", office_id: 1, legal_form_id: 1
  },
  SAVINGS_APPLICATION: { product_id: 3, submitted_on_date: "2026-12-30" }
};

function requestApi(requestType, { detail = {}, permissions, session = CHECKER } = {}) {
  const decisions = [];
  const verifier = verifierFor(permissions ?? ["request.view", "customer.read", "workflow.approve"], session);
  const decide = (action) => async (_p, _t, requestId, input) => {
    decisions.push({ action, requestId, ...input });
    return {
      ok: true, replayed: false, operationId: "44444444-0000-0000-0000-000000000004",
      state: { requestId, status: action === "approve" ? "APPROVED" : "REJECTED", version: 1 }
    };
  };
  // Assigning and withdrawing change what the next read returns.
  const moved = {};
  const move = (action, change) => async (_p, _t, requestId, input) => {
    decisions.push({ action, requestId, ...input });
    Object.assign(moved, change(input), { version: 1 });
    return { ok: true, replayed: false, state: { requestId, status: "PENDING_APPROVAL", assigneeSubject: null, ...moved } };
  };
  const commands = {
    verifier,
    service: {
      approve: decide("approve"),
      reject: decide("reject"),
      assign: move("assign", (input) => ({ assigneeSubject: input.assigneeSubject })),
      withdraw: move("withdraw", () => ({ status: "CANCELLED" }))
    }
  };
  const store = {
    get: async () => ({
      requestId: REQUEST_ID, requestType, version: 0, branchReference: null, makerSubject: "staff-1", makerName: "Ada Maker",
      customerReference: requestType === "ONBOARDING_CLIENT" ? null : "1001", command: COMMANDS[requestType],
      status: "PENDING_APPROVAL", outcomeStatus: "NOT_ATTEMPTED", createdAt: AT, updatedAt: AT, resolvedAt: null,
      evidenceReference: "EVID-9", reasonCode: "customer_request", assigneeSubject: null, operationId: null, externalReference: null, settledByStaff: false, ...detail, ...moved
    }),
    // Nothing is unconfirmed unless a test says so.
    list: async () => ({ items: [], nextCursor: null })
  };
  return {
    decisions, session,
    page: "operational-requests/[requestId]",
    params: { requestId: REQUEST_ID },
    api: { requests: { verifier, store }, requestCommands: commands, savingsCommands: commands, onboardingCommands: commands }
  };
}

for (const [requestType, label, shown, route] of [
  ["PHONE_CHANGE", "Phone number change", "•••••1234", "phone-change-requests"],
  ["ONBOARDING_CLIENT", "New customer", "Amara Synthetic", "onboarding/clients"],
  ["SAVINGS_APPLICATION", "Savings application", "Application date", "savings-applications"]
]) {
  for (const [button, action, done] of [["Approve request", "approve", "Request approved"], ["Reject", "reject", "Request rejected"]]) {
    test(`${requestType}: the checker sees the change and ${action}s it on its own route`, async () => {
      const setup = requestApi(requestType);
      await withPage(setup, async ({ see, fill, click, requests }) => {
        await see(label);
        await see(shown);
        await see("Ada Maker");
        await see("EVID-9");
        await fill("#decision_note", "Checked against the form");
        await click(button);
        await see(done);
        const sent = requests.filter((r) => r.method === "POST");
        assert.deepEqual(sent.map((r) => r.path), [`/api/v1/${route}/${REQUEST_ID}/${action}`]);
      });
      assert.equal(setup.decisions.length, 1);
      assert.equal(setup.decisions[0].requestType, requestType, "the route names its own type to the service");
      assert.equal(setup.decisions[0].expectedVersion, 0);
    });
  }
}

test("no decision is offered when this person cannot make it", async () => {
  const cases = [
    [requestApi("PHONE_CHANGE", { session: SESSION }), "someone else must decide it"],
    [requestApi("PHONE_CHANGE", { detail: { status: "REJECTED" } }), "Rejected"],
    [requestApi("PHONE_CHANGE", { permissions: ["request.view", "workflow.approve"] }), "do not have access to the customer details"]
  ];
  for (const [setup, reason] of cases) {
    await withPage(setup, async ({ see, button, text }) => {
      await see(reason);
      assert.equal(button("Approve request"), undefined);
      assert.equal(button("Reject"), undefined);
      if (reason.startsWith("do not")) assert.ok(!text().includes("1001"));
    });
  }
});

test("a request with no stored change can only be rejected", async () => {
  await withPage(requestApi("PHONE_CHANGE", { detail: { command: null } }), async ({ see, button }) => {
    await see("You can only reject it");
    assert.equal(button("Approve request").disabled, true);
    assert.equal(button("Reject").disabled, false);
  });
});

test("the queue names each type and loads past the first page", async () => {
  const setup = requestApi("PHONE_CHANGE");
  const row = (requestId, requestType) => ({
    requestId, requestType, status: "PENDING_APPROVAL", outcomeStatus: "NOT_ATTEMPTED", version: 0,
    assigneeSubject: null, createdAt: AT, updatedAt: AT, slaDueAt: null,
    makerSubject: "staff-1", makerName: "Ada Maker", branchReference: null, customerReference: null, applicantName: null
  });
  setup.api.requests.store.list = async (q) => q.outcomeStatus ? { items: [], nextCursor: null } : q.cursor
    ? { items: [row("22222222-0000-0000-0000-000000000009", "SAVINGS_APPLICATION")], nextCursor: null }
    : { items: [row(REQUEST_ID, "ONBOARDING_CLIENT")], nextCursor: { createdAt: AT, id: REQUEST_ID } };
  await withPage({ ...setup, page: "operational-requests", params: {} }, async ({ see, click, button, el }) => {
    await see("1+ waiting");
    assert.match(el.querySelector(`a[href="/operational-requests/${REQUEST_ID}"]`).textContent, /New customer/);
    await click("Load more");
    await see("Savings application");
    assert.equal(button("Load more"), undefined);
  });
});

// ── Working a case (issue #165) ──────────────────────────────────────────────

const CASE_PERMISSIONS = ["case.view", "case.assign", "case.update", "case.close", "case.comment", "case.evidence", "staff.view"];

/** A case held in memory and changed by the real lifecycle rules. */
function liveCase(initial = {}, permissions = CASE_PERMISSIONS) {
  const live = { state: caseView(initial).state, comments: [], evidence: [], keys: [], failNext: null };
  const view = () => ({ state: live.state, linkedRequestIds: [] });
  const add = (list, record) => async (_p, _t, caseId, input, idempotency) => {
    live.keys.push(idempotency.key);
    if (live.failNext) {
      const error = live.failNext;
      live.failNext = null;
      throw error;
    }
    const entry = record(input, caseId, list.length);
    list.push(entry.comment ?? entry.evidence);
    return { ok: true, ...entry };
  };
  const base = (caseId, n) => ({ tenantId: SESSION.tenantId, caseId, n });
  return {
    live,
    page: "cases/(work)/[caseId]",
    params: { caseId: CASE_ID },
    api: {
      caseLists: caseLists({ types: initial.types, branches: initial.branches, teams: initial.teams, permissions }),
      cases: {
        verifier: verifierFor(permissions),
        service: {
          list: async () => ({ cases: [view()], nextCursor: null }),
          get: async () => view(),
          command: async (_p, _t, _id, command) => {
            const result = applyCaseCommand(live.state, command);
            if (!result.ok) return result;
            live.state = result.state;
            return { ok: true, view: view() };
          },
          listComments: async () => ({ comments: [...live.comments], nextCursor: null }),
          listEvidence: async () => ({ evidence: [...live.evidence], nextCursor: null }),
          addComment: add(live.comments, (input, caseId, n) => ({
            comment: { ...base(caseId, n), commentId: `c${n}`, visibility: "INTERNAL", purpose: "COMMENT", body: input.body, authorSubject: "staff-1", createdAt: AT }
          })),
          addEvidence: add(live.evidence, (input, caseId, n) => ({
            evidence: { ...base(caseId, n), evidenceId: `e${n}`, note: null, ...input, addedBySubject: "staff-1", addedAt: AT }
          }))
        }
      }
    }
  };
}

test("a case can be worked from new to closed and reopened", async () => {
  const setup = liveCase();
  const { live } = setup;
  await withPage(setup, async ({ see, shows, click, fill, button, el }) => {
    await click("Assign to me");
    await shows("[data-status=ASSIGNED]");
    assert.equal(live.state.assigneeSubject, "staff-1");
    await click("Start work");
    await shows("[data-status=IN_PROGRESS]");
    await click("Wait for outside input");
    await shows("[data-status=PENDING_EXTERNAL_INPUT]");
    await click("Resume work");
    await shows("[data-status=IN_PROGRESS]");

    await see("Chidi Lead");
    await fill("#assignee", "staff-3");
    await click("Assign");
    await see("Assigned toChidi Lead");
    assert.equal(live.state.assigneeSubject, "staff-3");

    await click("Resolve case");
    await see("Say how the case was resolved.");
    assert.equal(live.state.status, "IN_PROGRESS");
    await fill("#resolution", "Duplicate debit reversed by the bank");
    await click("Resolve case");
    await shows("[data-status=RESOLVED]");
    await click("Close case");
    await shows("[data-status=CLOSED]");
    assert.equal(button("Add comment"), undefined, "a closed case takes no comments");
    await click("Reopen case");
    await see("Say why the case needs more work.");
    assert.equal(live.state.status, "CLOSED");
    await fill("#reason", "Customer disagrees");
    await click("Reopen case");
    await shows("[data-status=IN_PROGRESS]");

    await fill("#resolution", "Refunded");
    await click("Resolve case");
    await shows("[data-status=RESOLVED]");
    assert.equal(el.querySelector("#reason").value, "", "the last reason is not offered again");
    await fill("#reason", "Wrong amount");
    await click("Send back");
    await shows("[data-status=IN_PROGRESS]");
  });
  assert.equal(live.state.version, 10);
});

test("comments and evidence appear once added", async () => {
  const setup = liveCase();
  await withPage(setup, async ({ see, click, fill, el }) => {
    await see("No comments yet.");
    await fill("#comment", "Called the branch");
    await click("Add comment");
    await see("You, ");
    assert.equal(el.querySelector("#comment").value, "");
    await click("Add evidence");
    await see("Evidence needs a document reference and a title.");
    await fill("#reference", "DOC-1");
    await fill("#title", "Statement");
    await click("Add evidence");
    await see("Statement (DOC-1)");
  });
  assert.equal(setup.live.comments.length, 1);
  assert.equal(setup.live.evidence.length, 1);
});

test("retrying a failed comment keeps the text and reuses its key", async () => {
  const setup = liveCase();
  setup.live.failNext = new Error("synthetic failure");
  await withPage(setup, async ({ see, click, fill, el }) => {
    await see("No comments yet.");
    await fill("#comment", "Called the branch");
    await click("Add comment");
    await see("internal error");
    assert.equal(el.querySelector("#comment").value, "Called the branch");
    await click("Add comment");
    await see("You, ");
  });
  assert.equal(setup.live.keys.length, 2);
  assert.equal(setup.live.keys[0], setup.live.keys[1]);
});

test("a case changed by someone else is reloaded, not overwritten", async () => {
  const setup = liveCase();
  await withPage(setup, async ({ see, shows, click }) => {
    await see("Start work");
    setup.live.state = { ...setup.live.state, priority: "HIGH", version: 5 };
    await click("Start work");
    await see("Someone else changed this case");
    await see("High");
    assert.equal(setup.live.state.status, "NEW");
    await click("Start work");
    await shows("[data-status=IN_PROGRESS]");
  });
});

test("a refused case action says so and keeps the case on screen", async () => {
  const setup = liveCase({}, ["case.view"]);
  // The page may be behind the server: a role can be taken away while it is open.
  setup.api.staff = { verifier: verifierFor(CASE_PERMISSIONS), store: { get: async () => null, list: async () => [] } };
  await withPage(setup, async ({ see, click }) => {
    await click("Start work");
    await see("permission");
    await see("Duplicate debit reported");
  });
  assert.equal(setup.live.state.version, 0);
});

test("every step the case page offers is one the lifecycle allows", async () => {
  for (const status of CASE_STATUSES) {
    const setup = liveCase({ status });
    await withPage(setup, async ({ shows, el }) => {
      await shows("[aria-label=Actions]");
      const labels = [...el.querySelectorAll("button")].map((b) => b.textContent);
      const offers = (to, ...names) =>
        assert.equal(names.some((n) => labels.includes(n)), canTransition(status, to), `${status} to ${to}`);
      offers("IN_PROGRESS", "Start work", "Resume work", "Reopen case", "Send back");
      offers("PENDING_EXTERNAL_INPUT", "Wait for outside input");
      offers("RESOLVED", "Resolve case");
      offers("CLOSED", "Close case");
    });
  }
});

// ── The redesigned screens (issue #173) ──────────────────────────────────────

const PEOPLE = { 1001: "Mariana Osei", 1002: "Kenji Alvarez" };
const source = { system: "core", as_of: AT };
const customersApi = {
  verifier: verifierFor(["customer.read"], CHECKER),
  cbaAdapter: {
    readCustomer: async ({ customerId: id }) => ({ id, display_name: PEOPLE[id], status: "Active", phone_masked: "*****5566", source }),
    listAccounts: async ({ customerId: id }) => [{ id: "7", customer_id: id, masked_account_number: "*****0412", product_name: "Everyday savings", currency: "EUR", status: "Active", source }]
  }
};
const queueRow = (n, overrides = {}) => ({
  requestId: `22222222-0000-0000-0000-00000000000${n}`, requestType: "PHONE_CHANGE", status: "PENDING_APPROVAL",
  outcomeStatus: "NOT_ATTEMPTED", version: 0, assigneeSubject: null, createdAt: AT, updatedAt: AT, slaDueAt: null,
  makerSubject: "staff-1", makerName: "Ada Maker", branchReference: null, customerReference: "1001", applicantName: null,
  ...overrides
});

test("after a decision the next request is one this person may decide", async () => {
  const setup = requestApi("PHONE_CHANGE");
  setup.api.customers = customersApi;
  setup.api.requests.store.list = async (q) => ({
    items: q.outcomeStatus ? [] : [queueRow(2), queueRow(3, { makerSubject: CHECKER.subject }), queueRow(4, { customerReference: "1002" })],
    nextCursor: null
  });
  await withPage(setup, async ({ see, fill, click, el }) => {
    await see("3 waiting");
    await see("Kenji Alvarez");
    await see("You submitted this");
    await fill("#decision_note", "Checked against the form");
    await click("Approve request");
    await see("Request approved");
    await see("2 waiting");
    const next = [...el.querySelectorAll("a")].find((a) => a.textContent === "Next request");
    assert.equal(next.getAttribute("href"), "/operational-requests/22222222-0000-0000-0000-000000000004");
  });
});

test("a change the core never confirmed is not shown as done or failed", async () => {
  const setup = requestApi("PHONE_CHANGE", { detail: { status: "APPROVED", outcomeStatus: "UNKNOWN" } });
  await withPage(setup, async ({ see, button, text }) => {
    await see("This change is not confirmed");
    await see("It may have worked");
    assert.doesNotMatch(text(), /confirmed this change|could not be carried out/);
    assert.equal(button("Approve request"), undefined);
  });
});

test("a customer's page lists that customer's requests only", async () => {
  const asked = [];
  const verifier = verifierFor(["request.view", "customer.read"], CHECKER);
  const api = {
    customers: { ...customersApi, verifier },
    requests: {
      verifier,
      store: {
        list: async (q) => {
          asked.push(q);
          return { items: [queueRow(2, { status: "APPROVED", outcomeStatus: "SUCCEEDED" })], nextCursor: null };
        }
      }
    }
  };
  await withPage({ page: "customers/[customerId]", params: { customerId: "1001" }, session: CHECKER, api }, async ({ see }) => {
    await see("Mariana Osei");
    await see("•••••0412");
    await see("Approved and done");
  });
  assert.ok(asked.length > 0);
  for (const q of asked) assert.equal(q.customerReference, "1001");
});

test("a new customer is sent with the date format its date is written in, once", async () => {
  const sent = [];
  const refused = { first: true };
  const verifier = verifierFor(["request.create", "request.view", "customer.read"]);
  const api = {
    reference: {
      verifier,
      cbaAdapter: {
        listOffices: async () => [{ id: "1", name: "Head Office" }, { id: "4", name: "North branch" }],
        listLegalForms: async () => [{ id: "1", name: "Person" }]
      }
    },
    requestReasons: { verifier, store: { list: async () => [{ code: "new_customer", label: "Opened at the branch", active: true }, { code: "old", label: "Retired reason", active: false }] } },
    onboardingCommands: {
      verifier,
      service: {
        create: async (...args) => {
          sent.push(args);
          if (refused.first) {
            refused.first = false;
            throw new Error("synthetic failure");
          }
          return { ok: true, replayed: false, state: { requestId: REQUEST_ID, status: "PENDING_APPROVAL", version: 0, createdAt: AT } };
        }
      }
    }
  };
  await withPage({ page: "onboarding/clients/create", api }, async ({ see, fill, click, el, requests }) => {
    await see("North branch");
    await see("Opened at the branch");
    assert.doesNotMatch(el.textContent, /Retired reason/);
    await fill("#firstname", "Amara");
    await fill("#lastname", "Synthetic");
    await fill("#activationDate", "2026-12-30");
    await fill("#reason_code", "new_customer");
    await fill("#evidence_reference", "DOC-1");
    await click("Submit for approval");
    await see("Choose the customer’s office.");
    assert.equal(el.querySelector("#firstname").value, "Amara");
    await fill("#officeId", "4");
    await click("Submit for approval");
    await see("internal error");
    await click("Submit for approval");
    await see("New customer submitted");
    const posts = requests.filter((r) => r.method === "POST");
    assert.equal(posts.length, 2);
    for (const { body } of posts) {
      assert.equal(body.dateFormat, "yyyy-MM-dd");
      assert.equal(body.activationDate, "2026-12-30");
      assert.equal(body.officeId, 4);
      assert.equal(body.legalFormId, 1, "the only legal form needs no choosing");
      assert.equal(body.reason_code, "new_customer");
    }
    assert.equal(posts[0].key, posts[1].key, "a retry reuses its idempotency key");
  });
});

test("home counts what is waiting and names the oldest request someone else submitted", async () => {
  const verifier = verifierFor(["request.view", "customer.read", "workflow.approve"], CHECKER);
  const store = {
    list: async (q) => ({ items: q.outcomeStatus ? [] : [queueRow(3, { makerSubject: CHECKER.subject }), queueRow(4)], nextCursor: null })
  };
  await withPage({ page: "dashboard", session: CHECKER, api: { customers: { ...customersApi, verifier }, requests: { verifier, store } } }, async ({ see, el }) => {
    await see("2 requests are waiting for a decision");
    await see("You submitted 1 of them, so someone else decides that one.");
    await see("Mariana Osei");
    const start = [...el.querySelectorAll("a")].find((a) => a.textContent === "Start with the oldest");
    assert.equal(start.getAttribute("href"), "/operational-requests/22222222-0000-0000-0000-000000000004");
  });
});

test("a savings application reaches the API with its product, date format and evidence", async () => {
  const created = [];
  const verifier = verifierFor(["customer.read", "request.create"]);
  const cbaAdapter = {
    ...customersApi.cbaAdapter,
    listSavingsProducts: async () => [{ id: "3", name: "Goal saver", short_name: "GOAL", currency: "KES", is_active: true, activation_policy: "approval_required", source }],
    checkSavingsEligibility: async () => ({ eligible: true, reason_code: "eligible", source })
  };
  const api = {
    customers: { verifier, cbaAdapter },
    savingsProducts: { verifier, cbaAdapter },
    savingsCommands: {
      verifier,
      service: {
        create: async (_principal, _tenant, input) => {
          created.push(input);
          return { ok: true, replayed: false, state: { requestId: REQUEST_ID, status: "PENDING_APPROVAL", version: 0, createdAt: AT } };
        }
      }
    }
  };
  await withPage({ page: "customers/[customerId]/savings-applications/create", params: { customerId: "1001" }, api }, async ({ see, fill, click }) => {
    await see("Goal saver");
    await fill("#productId", "3");
    await see("This customer may apply.");
    await fill("#submittedOnDate", "2026-12-30");
    await fill("#reason_code", "new_savings_account");
    await fill("#evidence_reference", "DOC-1");
    await click("Submit for approval");
    await see("Savings application submitted");
  });
  assert.equal(created.length, 1);
  assert.equal(created[0].customerId, "1001");
  assert.equal(created[0].commandPayload.product_id, 3);
  assert.equal(created[0].commandPayload.date_format, "yyyy-MM-dd");
  assert.equal(created[0].commandPayload.submitted_on_date, "2026-12-30");
});

// ── Staff basics (issue #179) ────────────────────────────────────────────────

for (const [requestType, route] of [
  ["PHONE_CHANGE", "phone-change-requests"],
  ["ONBOARDING_CLIENT", "onboarding/clients"],
  ["SAVINGS_APPLICATION", "savings-applications"]
]) {
  test(`${requestType}: a manager assigns it to a colleague by name, never to its maker`, async () => {
    const setup = requestApi(requestType, { permissions: ["request.view", "customer.read", "workflow.approve", "request.assign", "staff.view"] });
    await withPage(setup, async ({ see, fill, click, el, requests }) => {
      await see("Assign to a colleague");
      await see("Chidi Lead");
      const offered = [...el.querySelectorAll("#assignee option")].map((o) => o.value);
      assert.deepEqual(offered, ["", "staff-2", "staff-3"], "the maker cannot decide it, so is not offered");
      await fill("#assignee", "staff-3");
      await click("Assign");
      await see("Assigned toChidi Lead");
      const sent = requests.filter((r) => r.method === "POST");
      assert.deepEqual(sent.map((r) => [r.path, r.body]), [
        [`/api/v1/${route}/${REQUEST_ID}/assign`, { expected_version: 0, assignee_subject: "staff-3" }]
      ]);
    });
  });

  test(`${requestType}: its maker can take it back`, async () => {
    const setup = requestApi(requestType, { session: SESSION, permissions: ["request.view", "customer.read", "request.create"] });
    await withPage(setup, async ({ see, fill, click, button, requests }) => {
      await see("Withdraw this request");
      await fill("#withdraw_reason", "Wrong number");
      await click("Withdraw request");
      await see("Withdrawn");
      assert.equal(button("Withdraw request"), undefined);
      const sent = requests.filter((r) => r.method === "POST");
      assert.deepEqual(sent.map((r) => [r.path, r.body]), [
        [`/api/v1/${route}/${REQUEST_ID}/withdraw`, { expected_version: 0, reason: "Wrong number" }]
      ]);
    });
  });
}

test("the checker sees why a request was made, and says so when nobody recorded it", async () => {
  await withPage(requestApi("PHONE_CHANGE"), async ({ see }) => { await see("ReasonCustomer request"); });
  await withPage(requestApi("PHONE_CHANGE", { detail: { reasonCode: null } }), async ({ see }) => { await see("ReasonNot recorded"); });
});

test("someone who may only read requests is offered nothing to do", async () => {
  const setup = requestApi("PHONE_CHANGE", { permissions: ["request.view", "customer.read"] });
  await withPage(setup, async ({ see, button, text }) => {
    await see("your role does not decide requests");
    assert.equal(button("Approve request"), undefined);
    assert.doesNotMatch(text(), /Withdraw this request|Assign to a colleague/);
  });
});

test("a customer's page lists their cases, and offers only what this person may do", async () => {
  const asked = [];
  const verifier = verifierFor(["customer.read", "case.view", "case.create"]);
  const api = {
    customers: { ...customersApi, verifier },
    cases: { verifier, service: { list: async (_principal, q) => { asked.push(q); return { cases: [caseView()], nextCursor: null }; } } }
  };
  await withPage({ page: "customers/[customerId]", params: { customerId: "1001" }, api }, async ({ see, el, text }) => {
    await see("Duplicate debit reported");
    assert.ok(el.querySelector(`a[href="/cases/${CASE_ID}"]`));
    assert.ok(el.querySelector('a[href="/cases/create?customer=1001"]'));
    assert.doesNotMatch(text(), /Change phone number|Apply for savings|Approvals/);
  });
  assert.ok(asked.length > 0);
  for (const q of asked) assert.equal(q.customerReference, "1001");
});

test("when permissions cannot be read, buttons stay and the server decides", async () => {
  const setup = liveCase();
  setup.api.staff = { verifier: { verify: async () => { throw new Error("down"); } }, store: {} };
  await withPage(setup, async ({ click, shows }) => {
    await click("Start work");
    await shows("[data-status=IN_PROGRESS]");
  });
});

// ── Unconfirmed changes and the audit trail (issue #181) ─────────────────────

const OPERATION_ID = "44444444-0000-0000-0000-000000000004";
const SETTLER = { ...SESSION, subject: "staff-3", username: "chidi.lead", roles: ["staff.operations_manager"] };

/** An approved change the core never confirmed, settled by the real rules. */
function unconfirmedApi(session = SETTLER) {
  const detail = { status: "APPROVED", outcomeStatus: "UNKNOWN", operationId: OPERATION_ID };
  const permissions = ["request.view", "customer.read", "operation.view", "operation.enquire", "operation.resolve", "staff.view"];
  const setup = requestApi("PHONE_CHANGE", { detail, session, permissions });
  const state = {
    operationId: OPERATION_ID, tenantId: SESSION.tenantId, requestId: REQUEST_ID, status: "UNKNOWN",
    makerSubject: "staff-1", initiatedBySubject: "staff-2", resolvedAt: null, resolvedBy: null, resolutionNote: null, resolutionEvidenceReference: null
  };
  const enquiries = [];
  const apply = (type) => async (principal, _t, _id, input) => {
    const result = applyResolutionCommand(principal, state, { type, actor: principal.subject, at: AT, ...input });
    if (!result.ok) return { ok: false, error: { kind: "workflow", error: result.error } };
    Object.assign(state, result.state);
    if (type === "enquire") enquiries.push({ at: AT, by: principal.subject, note: input.note ?? null, evidenceReference: input.evidenceReference });
    else Object.assign(detail, { outcomeStatus: state.status, settledByStaff: true });
    return { ok: true, state, replayed: false };
  };
  const { verifier } = setup.api.requests;
  const read = setup.api.requests.store.get;
  setup.api.requests.store.get = async () => ({ ...(await read()), ...detail });
  setup.api.operationResolution = { verifier, service: { enquire: apply("enquire"), resolve: apply("resolve") } };
  setup.api.operations = {
    verifier,
    store: {
      get: async () => ({
        id: OPERATION_ID, requestId: REQUEST_ID, status: state.status, externalReference: null, createdAt: AT, updatedAt: AT,
        makerSubject: state.makerSubject, initiatedBySubject: state.initiatedBySubject, enquiries,
        resolution: state.resolvedAt === null ? null : { at: state.resolvedAt, by: state.resolvedBy, note: state.resolutionNote, evidenceReference: state.resolutionEvidenceReference }
      })
    }
  };
  return { ...setup, state, enquiries };
}

test("a third person records a check, then settles the change, and nothing is sent again", async () => {
  const setup = unconfirmedApi();
  await withPage(setup, async ({ see, fill, click, text, requests }) => {
    await see("It worked if their phone number is now •••••1234");
    await click("Record what I found");
    await see("Choose what you found first.");
    await fill("#result", "UNCLEAR");
    await fill("#settle_evidence", "EV-1");
    await click("Record what I found");
    await see("You checked");
    assert.equal(setup.state.status, "UNKNOWN", "a check settles nothing");

    await fill("#result", "SUCCEEDED");
    await fill("#settle_evidence", "EV-2");
    await click("Record what I found");
    await see("Describe what you saw.");
    await fill("#settle_note", "The new number is on the record.");
    await click("Record what I found");
    await see("A colleague checked and recorded that it worked.");
    await see("The new number is on the record. Evidence: EV-2");
    assert.doesNotMatch(text(), /system confirmed this change/, "the core never said so");
    const sent = requests.filter((r) => r.method === "POST").map((r) => r.path);
    assert.deepEqual(sent, [`/api/v1/operations/${OPERATION_ID}/enquire`, `/api/v1/operations/${OPERATION_ID}/resolve`]);
  });
});

for (const [session, did] of [[SESSION, "submitted"], [CHECKER, "approved"]]) {
  test(`the person who ${did} an unconfirmed change cannot say it worked`, async () => {
    await withPage(unconfirmedApi(session), async ({ see, el }) => {
      await see(`You ${did} this change, so someone else must say whether it worked.`);
      assert.deepEqual([...el.querySelectorAll("#result option")].map((o) => o.value), ["", "UNCLEAR"]);
    });
  });
}

const auditEvent = (n, overrides = {}) => ({
  id: `55555555-0000-0000-0000-00000000000${n}`, scope: "TENANT", tenantId: SESSION.tenantId, eventType: "BUSINESS_CONTROL",
  action: "request.approved", outcome: "SUCCEEDED", actor: { type: "USER", id: "staff-2", effectiveId: null },
  resourceType: "OPERATIONAL_REQUEST", resourceId: REQUEST_ID, correlationId: "corr-1", requestId: null, sourceModule: "tovaryn-api",
  channel: null, reason: "Checked against the form", workflowInstanceId: null,
  beforeState: { status: "PENDING_APPROVAL", version: 0 }, afterState: { status: "APPROVED", version: 1 }, metadata: {},
  occurredAt: AT, recordedAt: AT, ...overrides
});

test("the audit trail names people and actions, searches when asked, and loads more", async () => {
  const asked = [];
  const recorded = [];
  const api = {
    audit: {
      verifier: verifierFor(["audit.view", "staff.view"]),
      query: async (q) => {
        asked.push(q);
        return q.cursor
          ? { events: [auditEvent(2, { action: "operation.execution.started", actor: { type: "SERVICE", id: "worker", effectiveId: null } })], nextCursor: null }
          : { events: [auditEvent(1)], nextCursor: { occurredAt: AT, id: auditEvent(1).id } };
      },
      record: async (e) => recorded.push(e)
    }
  };
  await withPage({ page: "audit", api }, async ({ see, shows, fill, click, el }) => {
    await see("Bola Checker");
    await see("Waiting for approval → Approved");
    await see("Checked against the form");
    assert.equal(el.querySelector(`a[href="/operational-requests/${REQUEST_ID}"]`), null, "no link to what this person cannot open");
    await click("Load more");
    const second = await shows(".trail li:nth-child(2)");
    assert.match(second.textContent, /Sent a change to the core banking systemTOVARYN/);
    assert.deepEqual(asked[1].occurredTo, asked[0].occurredTo, "the next page covers the same dates");

    await fill("#who", "staff-2");
    await fill("#action", "request.approved");
    assert.equal(asked.length, 2, "choosing is not searching: every search is recorded");
    await click("Search");
    await see("Load more");
    assert.equal(asked[2].actorId, "staff-2");
    assert.equal(asked[2].action, "request.approved");

    await fill("#from", "2026-01-01");
    await fill("#to", "2026-12-30");
    await click("Search");
    await see("Choose at most 89 days at a time.");
    assert.equal(asked.length, 3);
  });
  assert.equal(recorded.length, 3);
});

test("the audit trail is not asked for by someone who may not see it", async () => {
  const api = { audit: { verifier: verifierFor(["case.view"]), query: async () => { throw new Error("asked"); }, record: async () => {} } };
  await withPage({ page: "audit", api }, async ({ see, requests }) => {
    await see("Your role does not include the audit trail.");
    assert.equal(requests.filter((r) => r.path.includes("audit-events")).length, 0);
  });
});

// ── Notifications (issue #183) ───────────────────────────────────────────────

const notification = (n, overrides = {}) => ({
  notificationId: `66666666-0000-0000-0000-00000000000${n}`, tenantId: SESSION.tenantId, channel: "EMAIL", audience: "CUSTOMER", outcomeBasis: "KNOWN",
  recipientMasked: "s***@example.test", templateKey: "request.decision.approved", templateVersion: 1, status: "PROVIDER_ACCEPTED", priority: "NORMAL",
  businessReferenceType: "OPERATIONAL_REQUEST", businessReferenceId: REQUEST_ID, expiresAt: null, attemptCount: 1, lastError: null,
  correlationId: "corr-1", createdBySubject: "staff-2", createdAt: AT, updatedAt: AT, acceptedAt: AT, deliveredAt: null, failedAt: null,
  expiredAt: null, cancelledAt: null, receipt: null,
  deliveries: [{ attemptNumber: 1, provider: "sandbox", status: "ACCEPTED", providerReference: "r1", errorCode: null, errorMessage: null, acceptedAt: AT, failedAt: null, createdAt: AT }],
  ...overrides
});

test("a notification the provider took is not shown as delivered, and failures can be listed", async () => {
  const asked = [];
  const api = {
    notifications: {
      verifier: verifierFor(["notification.view", "request.view", "staff.view"]),
      service: {
        list: async (q) => {
          asked.push(q);
          if (q.status === "FAILED") {
            return { views: [notification(2, { status: "FAILED", attemptCount: 3, deliveries: [{ attemptNumber: 3, provider: "sandbox", status: "FAILED", providerReference: null, errorCode: "mailbox_full", errorMessage: "Mailbox full", acceptedAt: null, failedAt: AT, createdAt: AT }] })], nextCursor: null };
          }
          return q.cursor ? { views: [notification(3, { templateKey: "request.decision.rejected" })], nextCursor: null } : { views: [notification(1)], nextCursor: { createdAt: AT, id: notification(1).notificationId } };
        }
      }
    }
  };
  await withPage({ page: "notifications", api }, async ({ see, shows, fill, click, text, el }) => {
    await see("Request approved");
    await see("s•••@example.test");
    const row = await shows(".trail summary");
    assert.match(row.textContent, /Sent, delivery not confirmed/);
    assert.ok(el.querySelector(`.trail a[href="/operational-requests/${REQUEST_ID}"]`));
    await see("Bola Checker");
    await click("Load more");
    await see("Request rejected");
    await fill("#status", "FAILED");
    await see("Not delivered after 3 attempts");
    await see("Failed: Mailbox full");
    assert.doesNotMatch(text(), /Request rejected/);
  });
  assert.deepEqual(asked.map((q) => q.status), [undefined, undefined, "FAILED"]);
});

test("notifications are not asked for by someone who may not see them", async () => {
  const api = { notifications: { verifier: verifierFor(["case.view"]), service: { list: async () => { throw new Error("asked"); } } } };
  await withPage({ page: "notifications", api }, async ({ see, requests }) => {
    await see("Your role does not include notifications.");
    assert.equal(requests.filter((r) => r.path.includes("/notifications")).length, 0);
  });
});

// ── Lists and the current phone (issue #185) ─────────────────────────────────

const REASONS = [{ code: "customer_request", label: "Customer asked in person", active: false }];

test("the checker sees the current number beside the new one, and the institution's words for the reason", async () => {
  const setup = requestApi("PHONE_CHANGE");
  const { verifier } = setup.api.requests;
  setup.api.customers = { verifier, cbaAdapter: customersApi.cbaAdapter };
  setup.api.requestReasons = { verifier, store: { list: async () => REASONS } };
  await withPage(setup, async ({ see }) => {
    await see("Current phone number•••••5566");
    await see("New phone number•••••1234");
    await see("ReasonCustomer asked in person");
  });
});

for (const [what, readCustomer, shown] of [
  ["no number", async ({ customerId: id }) => ({ id, display_name: PEOPLE[id], phone_masked: null, source }), "None recorded"],
  ["a failed read", async () => { throw Object.assign(new Error("down"), { type: "transport_error" }); }, null]
]) {
  test(`${what} is said plainly and does not stop the decision`, async () => {
    const setup = requestApi("PHONE_CHANGE");
    setup.api.customers = { verifier: setup.api.requests.verifier, cbaAdapter: { ...customersApi.cbaAdapter, readCustomer } };
    await withPage(setup, async ({ see, text }) => {
      await see("Approve request");
      if (shown) await see(`Current phone number${shown}`);
      else assert.doesNotMatch(text(), /None recorded/, "unknown is not the same as none");
    });
  });
}

test("once the change has worked, the number it replaced is not claimed", async () => {
  const setup = requestApi("PHONE_CHANGE", { detail: { status: "APPROVED", outcomeStatus: "SUCCEEDED" } });
  setup.api.customers = { verifier: setup.api.requests.verifier, cbaAdapter: customersApi.cbaAdapter };
  await withPage(setup, async ({ see, text }) => {
    await see("confirmed this change");
    assert.doesNotMatch(text(), /Current phone number/);
  });
});

test("a new customer cannot be sent when the offices cannot be read", async () => {
  const verifier = verifierFor(["request.create", "request.view", "customer.read"]);
  const down = async () => { throw Object.assign(new Error("down"), { type: "transport_error" }); };
  const api = { reference: { verifier, cbaAdapter: { listOffices: down, listLegalForms: down } } };
  await withPage({ page: "onboarding/clients/create", api }, async ({ see, shows, fill, click, requests }) => {
    const alert = await shows("[role=alert]");
    assert.ok(alert.textContent.length > 0);
    await fill("#firstname", "Amara");
    await fill("#lastname", "Synthetic");
    await click("Submit for approval");
    await see("Choose the customer’s office.");
    assert.equal(requests.filter((r) => r.method === "POST").length, 0);
  });
});
