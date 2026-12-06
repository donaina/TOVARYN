// Injection tests for the Fineract phone-change write (ticket B17).
//
// These cover the ambiguous-outcome scenarios that leave an operation in UNKNOWN
// and must be resolved by operator enquiry or evidence, never blindly replayed:
//
//   * timeout-before-send   — the expected-state read times out; no write sent.
//   * timeout-after-write   — the PUT succeeded but read-back cannot confirm; UNKNOWN.
//   * duplicate approval    — re-sending an already-applied change; no second write.
//   * contradictory read-back — PUT accepted, but read-back shows the old value; UNKNOWN.
//
// Pure unit tests: a fake fetch stands in for the CBA. No database, no network.

import test from "node:test";
import assert from "node:assert/strict";

import { createWriteMethods } from "../src/write.js";

const TENANT = "tovaryn-test";
const CLIENT_ID = "1001";
const NEW_PHONE = "+2348000000000";
const OLD_PHONE = "+2348111111111";

const CONFIG = {
  baseUrl: "http://cba.example",
  tenantId: TENANT,
  authHeader: undefined,
  timeoutMs: 5000
};

function clientRecord(mobileNo) {
  return { id: CLIENT_ID, mobileNo, officeId: "o1", active: true };
}

function transportError() {
  const error = new Error("The operation timed out.");
  error.name = "AbortError";
  return error;
}

function fakeFetch(opts = {}) {
  const {
    initialBody = clientRecord(OLD_PHONE),
    putStatus = 200,
    putBody = { changes: { mobileNo: NEW_PHONE } },
    readbackBody = clientRecord(NEW_PHONE),
    initialThrows = null,
    readbackThrows = null,
    putThrows = null
  } = opts;

  const calls = [];
  let getCount = 0;

  const impl = async (url, init) => {
    calls.push({ method: init.method, url, body: init.body });
    const u = new URL(url);
    const isClient = u.pathname === `/clients/${CLIENT_ID}` || u.pathname.endsWith(`/clients/${CLIENT_ID}`);

    if (!isClient) {
      return { ok: false, status: 404, text: async () => "", json: async () => undefined };
    }

    if (init.method === "GET") {
      getCount += 1;
      const isReadback = getCount > 1;
      if (isReadback ? readbackThrows : initialThrows) throw isReadback ? readbackThrows : initialThrows;
      const body = isReadback ? readbackBody : initialBody;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(body),
        json: async () => body
      };
    }

    if (init.method === "PUT") {
      if (putThrows) throw putThrows;
      const ok = putStatus >= 200 && putStatus < 300;
      return {
        ok,
        status: putStatus,
        text: async () => JSON.stringify(putBody),
        json: async () => putBody
      };
    }

    return { ok: false, status: 405, text: async () => "", json: async () => undefined };
  };
  return { impl, calls };
}

async function writeMethods(fetchImpl) {
  return createWriteMethods(CONFIG, fetchImpl);
}

function putCount(calls) {
  return calls.filter((call) => call.method === "PUT").length;
}

// ── timeout-before-send ───────────────────────────────────────────────────────

test("timeout-before-send: expected-state read times out, no write attempted, error propagates", async () => {
  const { impl, calls } = fakeFetch({ initialThrows: transportError() });
  const { changePhone } = await writeMethods(impl);

  await assert.rejects(
    changePhone({ tenantId: TENANT, clientId: CLIENT_ID, mobileNo: NEW_PHONE }),
    (error) => error.name === "FineractWriteError" && error.type === "transport_error"
  );

  // The read was attempted; no PUT was sent.
  assert.equal(putCount(calls), 0);
});

// ── timeout-after-write ───────────────────────────────────────────────────────

test("timeout-after-write: PUT applied but read-back times out, result is UNKNOWN", async () => {
  const { impl, calls } = fakeFetch({
    putBody: { changes: { mobileNo: NEW_PHONE } },
    readbackThrows: transportError() // read-back after the PUT cannot complete
  });
  const { changePhone } = await writeMethods(impl);

  const result = await changePhone({
    tenantId: TENANT,
    clientId: CLIENT_ID,
    mobileNo: NEW_PHONE
  });

  assert.equal(result.status, "UNKNOWN");
  assert.equal(result.clientId, CLIENT_ID);
  assert.equal(result.mobileNo, NEW_PHONE);
  assert.equal(putCount(calls), 1);
});

// ── duplicate approval ────────────────────────────────────────────────────────

test("duplicate approval: change already in effect; read returns SUCCEEDED, no second write", async () => {
  // The client already carries the approved phone: expected-state check short-circuits.
  const { impl, calls } = fakeFetch({ initialBody: clientRecord(NEW_PHONE) });
  const { changePhone } = await writeMethods(impl);

  const result = await changePhone({
    tenantId: TENANT,
    clientId: CLIENT_ID,
    mobileNo: NEW_PHONE
  });

  assert.equal(result.status, "SUCCEEDED");
  assert.equal(result.mobileNo, NEW_PHONE);
  // No PUT was sent because the expected-state check found the value already applied.
  assert.equal(putCount(calls), 0);
});

// ── contradictory read-back ───────────────────────────────────────────────────

test("contradictory read-back: PUT accepted but read-back shows the old value, result is UNKNOWN", async () => {
  const { impl, calls } = fakeFetch({
    putBody: { changes: { mobileNo: NEW_PHONE } },
    readbackBody: clientRecord(OLD_PHONE) // read-back contradicts the PUT
  });
  const { changePhone } = await writeMethods(impl);

  const result = await changePhone({
    tenantId: TENANT,
    clientId: CLIENT_ID,
    mobileNo: NEW_PHONE
  });

  assert.equal(result.status, "UNKNOWN");
  assert.equal(result.mobileNo, NEW_PHONE);
  assert.equal(putCount(calls), 1);
});

// ── happy path ────────────────────────────────────────────────────────────────

test("happy path: PUT accepted and read-back confirms, result is SUCCEEDED", async () => {
  const { impl, calls } = fakeFetch({
    putBody: { changes: { mobileNo: NEW_PHONE } },
    readbackBody: clientRecord(NEW_PHONE)
  });
  const { changePhone } = await writeMethods(impl);

  const result = await changePhone({
    tenantId: TENANT,
    clientId: CLIENT_ID,
    mobileNo: NEW_PHONE
  });

  assert.equal(result.status, "SUCCEEDED");
  assert.equal(putCount(calls), 1);
});
