// The staff pages, rendered against the real API routes (issue #161).

import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
      ? { cases: [caseView({ caseId: second })], nextCursor: null }
      : { cases: [caseView()], nextCursor: { openedAt: AT, id: CASE_ID } }
  });
  await withPage({ page: "cases", api }, async ({ click, see, button }) => {
    await click("Load more");
    await see(second);
    await see(CASE_ID);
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
  await withPage({ ...setup, page: "operational-requests", params: {} }, async ({ see, click, button }) => {
    await see("New customer");
    await click("Load more");
    await see("Savings application");
    assert.equal(button("Load more"), undefined);
  });
});
