// The staff pages, rendered against the real API routes (issue #161).

import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { applyCaseCommand, CASE_STATUSES, canTransition } from "../../apps/api/src/domain/case.ts";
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

function caseApi(overrides = {}) {
  const calls = { list: [], create: [] };
  return {
    calls,
    api: {
      cases: {
        verifier: verifierFor(["case.view", "case.create"]),
        service: {
          list: async (query) => {
            calls.list.push(query);
            return overrides.list?.(query) ?? { cases: [caseView()], nextCursor: null };
          },
          get: async () => caseView(),
          create: async (_p, tenantId, request) => {
            calls.create.push({ tenantId, request });
            return { ok: true, view: caseView() };
          }
        }
      }
    }
  };
}

test("the case list renders what the API returns", async () => {
  const { api, calls } = caseApi();
  await withPage({ page: "cases", api }, async ({ see, el }) => {
    await see("CUSTOMER_COMPLAINT");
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
  await withPage({ page: "cases", api }, async ({ click, see, button, el }) => {
    await click("Load more");
    await see("Second page case");
    for (const id of [CASE_ID, second]) assert.ok(el.querySelector(`a[href="/cases/${id}"]`), id);
    assert.equal(button("Load more"), undefined);
  });
});

test("an empty case list says so", async () => {
  const { api } = caseApi({ list: () => ({ cases: [], nextCursor: null }) });
  await withPage({ page: "cases", api }, async ({ see }) => { await see("No cases found"); });
});

test("the header names the person, not the institution's id", async () => {
  const { api } = caseApi();
  await withPage({ page: "cases", api }, async ({ see, text, button }) => {
    await see("ada.maker");
    await see("staff.maker");
    assert.ok(button("Log out"));
    assert.ok(!text().includes(SESSION.tenantId));
  });
});

test("a signed-in account with no institution is stopped, with a way out", async () => {
  const { api, calls } = caseApi();
  await withPage({ page: "cases", api, session: { ...SESSION, tenantId: null } }, async ({ see, button }) => {
    await see("No institution on this account");
    assert.ok(button("Log out"));
  });
  assert.equal(calls.list.length, 0);
});

test("a signed-out visitor is sent to sign in", async () => {
  const { api } = caseApi();
  await withPage({ page: "cases", api, session: { authenticated: false, mode: "oidc" } }, async ({ navigated }) => {
    assert.ok(navigated.includes("/login"));
  });
});

test("a mistake in the create-case form keeps what was typed", async () => {
  const { api, calls } = caseApi();
  await withPage({ page: "cases/create", api }, async ({ fill, click, see, el }) => {
    await see("Create case");
    await fill("#customerReference", "CUST-77");
    await fill("#summary", "   ");
    await click("Create case");
    await see("Summary is required.");
    assert.equal(el.querySelector("#customerReference").value, "CUST-77");

    await fill("#summary", "Card charged twice");
    await fill("#slaDueAt", "2027-01-05T09:30");
    await click("Create case");
    await see("Case created");
  });
  assert.equal(calls.create[0].tenantId, SESSION.tenantId);
  assert.equal(calls.create[0].request.slaDueAt, new Date("2027-01-05T09:30").toISOString());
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
  const commands = { verifier, service: { approve: decide("approve"), reject: decide("reject") } };
  const store = {
    get: async () => ({
      requestId: REQUEST_ID, requestType, version: 0, branchReference: null, makerSubject: "staff-1", makerName: "Ada Maker",
      customerReference: requestType === "ONBOARDING_CLIENT" ? null : "1001", command: COMMANDS[requestType],
      status: "PENDING_APPROVAL", outcomeStatus: "NOT_ATTEMPTED", createdAt: AT, updatedAt: AT, resolvedAt: null,
      evidenceReference: "EVID-9", operationId: null, externalReference: null, ...detail
    }),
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
  ["PHONE_CHANGE", "Phone number change", "*****1234", "phone-change-requests"],
  ["ONBOARDING_CLIENT", "New customer", "Amara Synthetic", "onboarding/clients"],
  ["SAVINGS_APPLICATION", "Savings application", "Application date", "savings-applications"]
]) {
  for (const [button, action, done] of [["Approve", "approve", "Request approved"], ["Reject", "reject", "Request rejected"]]) {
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
    [requestApi("PHONE_CHANGE", { detail: { status: "REJECTED" } }), "already been decided"],
    [requestApi("PHONE_CHANGE", { permissions: ["request.view", "workflow.approve"] }), "do not have access to the customer details"]
  ];
  for (const [setup, reason] of cases) {
    await withPage(setup, async ({ see, button, text }) => {
      await see(reason);
      assert.equal(button("Approve"), undefined);
      assert.equal(button("Reject"), undefined);
      if (reason.startsWith("do not")) assert.ok(!text().includes("1001"));
    });
  }
});

test("a request with no stored change can only be rejected", async () => {
  await withPage(requestApi("PHONE_CHANGE", { detail: { command: null } }), async ({ see, button }) => {
    await see("You can only reject it");
    assert.equal(button("Approve").disabled, true);
    assert.equal(button("Reject").disabled, false);
  });
});

test("the queue names each type and loads past the first page", async () => {
  const setup = requestApi("PHONE_CHANGE");
  const row = (requestId, requestType) => ({
    requestId, requestType, status: "PENDING_APPROVAL", outcomeStatus: "NOT_ATTEMPTED", version: 0,
    assigneeSubject: null, createdAt: AT, updatedAt: AT, slaDueAt: null
  });
  setup.api.requests.store.list = async (q) => q.cursor
    ? { items: [row("22222222-0000-0000-0000-000000000009", "SAVINGS_APPLICATION")], nextCursor: null }
    : { items: [row(REQUEST_ID, "ONBOARDING_CLIENT")], nextCursor: { createdAt: AT, id: REQUEST_ID } };
  await withPage({ ...setup, page: "operational-requests", params: {} }, async ({ see, click, button, el }) => {
    await see("New customer");
    assert.equal(el.querySelector(`a[href="/operational-requests/${REQUEST_ID}"]`).textContent, "New customer");
    await click("Load more");
    await see("Savings application");
    assert.equal(button("Load more"), undefined);
  });
});

// ── Working a case (issue #165) ──────────────────────────────────────────────

const CASE_PERMISSIONS = ["case.view", "case.assign", "case.update", "case.close", "case.comment", "case.evidence"];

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
    page: "cases/[caseId]",
    params: { caseId: CASE_ID },
    api: {
      cases: {
        verifier: verifierFor(permissions),
        service: {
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
            comment: { ...base(caseId, n), commentId: `c${n}`, visibility: "INTERNAL", body: input.body, authorSubject: "staff-1", createdAt: AT }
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
  await withPage(setup, async ({ see, click, fill, button }) => {
    await click("Assign to me");
    await see("ASSIGNED");
    assert.equal(live.state.assigneeSubject, "staff-1");
    await click("Start work");
    await see("IN_PROGRESS");
    await click("Wait for outside input");
    await see("PENDING_EXTERNAL_INPUT");
    await click("Resume work");
    await see("IN_PROGRESS");

    await fill("#assignee", "staff-7");
    await click("Assign");
    await see("staff-7");

    await click("Resolve case");
    await see("Say how the case was resolved.");
    assert.equal(live.state.status, "IN_PROGRESS");
    await fill("#resolution", "Duplicate debit reversed by the bank");
    await click("Resolve case");
    await see("RESOLVED");
    await click("Close case");
    await see("CLOSED");
    assert.equal(button("Add comment"), undefined, "a closed case takes no comments");
    await click("Reopen case");
    await see("IN_PROGRESS");
  });
  assert.equal(live.state.version, 8);
});

test("comments and evidence appear once added", async () => {
  const setup = liveCase();
  await withPage(setup, async ({ see, click, fill, el }) => {
    await see("No comments yet.");
    await fill("#comment", "Called the branch");
    await click("Add comment");
    await see("You ·");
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
    await see("You ·");
  });
  assert.equal(setup.live.keys.length, 2);
  assert.equal(setup.live.keys[0], setup.live.keys[1]);
});

test("a case changed by someone else is reloaded, not overwritten", async () => {
  const setup = liveCase();
  await withPage(setup, async ({ see, click }) => {
    await see("Start work");
    setup.live.state = { ...setup.live.state, priority: "HIGH", version: 5 };
    await click("Start work");
    await see("Someone else changed this case");
    await see("HIGH");
    assert.equal(setup.live.state.status, "NEW");
    await click("Start work");
    await see("IN_PROGRESS");
  });
});

test("a refused case action says so and keeps the case on screen", async () => {
  const setup = liveCase({}, ["case.view"]);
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
    await withPage(setup, async ({ see, el }) => {
      await see("Actions");
      const labels = [...el.querySelectorAll("button")].map((b) => b.textContent);
      const offers = (to, ...names) =>
        assert.equal(names.some((n) => labels.includes(n)), canTransition(status, to), `${status} to ${to}`);
      offers("IN_PROGRESS", "Start work", "Resume work", "Reopen case");
      offers("PENDING_EXTERNAL_INPUT", "Wait for outside input");
      offers("RESOLVED", "Resolve case");
      offers("CLOSED", "Close case");
    });
  }
});
