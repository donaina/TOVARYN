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
