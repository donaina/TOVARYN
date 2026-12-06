// Injection tests for the Fineract write methods (tickets B15 phone change, B19 client create).
//
// These cover the ambiguous-outcome scenarios that leave an operation in UNKNOWN
// and must be resolved by operator enquiry or evidence, never blindly replayed:
//
//   * timeout-before-send   — the expected-state read/search times out; no write sent.
//   * timeout-after-write   — the write succeeded but read-back cannot confirm; UNKNOWN.
//   * duplicate approval    — re-sending an already-applied change; no second write.
//   * contradictory read-back — write accepted, but read-back shows different values; UNKNOWN.
//   * happy path            — write accepted and read-back confirms; SUCCEEDED.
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

// ── changePhone: timeout-before-send ──────────────────────────────────────────

test("changePhone: timeout-before-send — expected-state read times out, no write attempted, error propagates", async () => {
  const { impl, calls } = fakeFetch({ initialThrows: transportError() });
  const { changePhone } = await writeMethods(impl);

  await assert.rejects(
    changePhone({ tenantId: TENANT, clientId: CLIENT_ID, mobileNo: NEW_PHONE }),
    (error) => error.name === "FineractWriteError" && error.type === "transport_error"
  );

  // The read was attempted; no PUT was sent.
  assert.equal(putCount(calls), 0);
});

// ── changePhone: timeout-after-write ──────────────────────────────────────────

test("changePhone: timeout-after-write — PUT applied but read-back times out, result is UNKNOWN", async () => {
  const { impl, calls } = fakeFetch({
    putBody: { changes: { mobileNo: NEW_PHONE } },
    readbackThrows: transportError()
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

// ── changePhone: duplicate approval ───────────────────────────────────────────

test("changePhone: duplicate approval — change already in effect; read returns SUCCEEDED, no second write", async () => {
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

// ── changePhone: contradictory read-back ──────────────────────────────────────

test("changePhone: contradictory read-back — PUT accepted but read-back shows the old value, result is UNKNOWN", async () => {
  const { impl, calls } = fakeFetch({
    putBody: { changes: { mobileNo: NEW_PHONE } },
    readbackBody: clientRecord(OLD_PHONE)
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

// ── changePhone: happy path ───────────────────────────────────────────────────

test("changePhone: happy path — PUT accepted and read-back confirms, result is SUCCEEDED", async () => {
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

// ── client.create: timeout-before-send ────────────────────────────────────────

const FIRSTNAME = "Synthetic";
const LASTNAME = "Client";
const OFFICE_ID = 1;

const VALID_CREATE_PARAMS = {
  tenantId: TENANT,
  firstname: FIRSTNAME,
  lastname: LASTNAME,
  active: true,
  officeId: OFFICE_ID,
  legalFormId: 1,
  dateFormat: "dd MMMM yyyy",
  activationDate: "2026-12-06",
  locale: "en"
};

function createClientRecord(clientId, firstname = FIRSTNAME, lastname = LASTNAME, officeId = OFFICE_ID) {
  return {
    id: clientId,
    clientId,
    firstname,
    lastname,
    officeId,
    active: true
  };
}

function createFakeFetch(opts = {}) {
  const {
    searchBody = { pageItems: [] },
    createStatus = 200,
    createBody = { clientId: 1, resourceId: 1 },
    readbackBody = createClientRecord(1),
    searchThrows = null,
    readbackThrows = null,
    createThrows = null
  } = opts;

  const calls = [];

  const impl = async (url, init) => {
    calls.push({ method: init.method, url, body: init.body });
    const u = new URL(url);

    if (u.pathname === "/clients" || u.pathname.endsWith("/clients")) {
      if (init.method === "GET") {
        if (searchThrows) throw searchThrows;
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify(searchBody),
          json: async () => searchBody
        };
      }
      if (init.method === "POST") {
        if (createThrows) throw createThrows;
        const ok = createStatus >= 200 && createStatus < 300;
        return {
          ok,
          status: createStatus,
          text: async () => JSON.stringify(createBody),
          json: async () => createBody
        };
      }
    }

    const isClientId = u.pathname.match(/^\/clients\/\d+$/);
    if (isClientId && init.method === "GET") {
      if (readbackThrows) throw readbackThrows;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(readbackBody),
        json: async () => readbackBody
      };
    }

    return { ok: false, status: 404, text: async () => "", json: async () => undefined };
  };
  return { impl, calls };
}

async function createWriteMethodsImpl(fetchImpl) {
  return createWriteMethods(CONFIG, fetchImpl);
}

function postCount(calls) {
  return calls.filter((call) => call.method === "POST").length;
}

test("createClient: timeout-before-send — expected-state search times out, no create attempted, error propagates", async () => {
  const { impl, calls } = createFakeFetch({ searchThrows: transportError() });
  const { createClient } = await createWriteMethodsImpl(impl);

  await assert.rejects(
    createClient(VALID_CREATE_PARAMS),
    (error) => error.name === "FineractWriteError" && error.type === "transport_error"
  );

  // The search was attempted; no POST was sent.
  assert.equal(postCount(calls), 0);
});

test("createClient: timeout-after-write — POST applied but read-back times out, result is UNKNOWN", async () => {
  const { impl, calls } = createFakeFetch({
    createBody: { clientId: 1, resourceId: 1 },
    readbackThrows: transportError()
  });
  const { createClient } = await createWriteMethodsImpl(impl);

  const result = await createClient(VALID_CREATE_PARAMS);

  assert.equal(result.status, "UNKNOWN");
  assert.equal(result.clientId, "1");
  assert.equal(postCount(calls), 1);
});

test("createClient: duplicate creation — client already exists; read returns SUCCEEDED, no second create", async () => {
  const { impl, calls } = createFakeFetch({
    searchBody: { pageItems: [createClientRecord(42)] }
  });
  const { createClient } = await createWriteMethodsImpl(impl);

  const result = await createClient(VALID_CREATE_PARAMS);

  assert.equal(result.status, "SUCCEEDED");
  assert.equal(result.clientId, "42");
  assert.equal(postCount(calls), 0);
});

test("createClient: contradictory read-back — POST accepted but read-back shows different values, result is UNKNOWN", async () => {
  const { impl, calls } = createFakeFetch({
    createBody: { clientId: 7, resourceId: 7 },
    readbackBody: createClientRecord(7, "Different", "Person", 999)
  });
  const { createClient } = await createWriteMethodsImpl(impl);

  const result = await createClient(VALID_CREATE_PARAMS);

  assert.equal(result.status, "UNKNOWN");
  assert.equal(result.clientId, "7");
  assert.equal(postCount(calls), 1);
});

test("createClient: happy path — POST accepted and read-back confirms, result is SUCCEEDED", async () => {
  const { impl, calls } = createFakeFetch({
    createBody: { clientId: 3, resourceId: 3 },
    readbackBody: createClientRecord(3)
  });
  const { createClient } = await createWriteMethodsImpl(impl);

  const result = await createClient(VALID_CREATE_PARAMS);

  assert.equal(result.status, "SUCCEEDED");
  assert.equal(result.clientId, "3");
  assert.equal(postCount(calls), 1);
});
