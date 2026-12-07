// End-to-end journey J4: Client phone change at the CBA adapter write seam.
//
// There is no mounted HTTP route for phone change (route gap recorded as
// evidence in the B32 plan), so this journey exercises the adapter's
// changePhone seam directly with a synthetic Fineract. It covers: no-op when
// the approved value is already in effect, write + read-back to SUCCEEDED,
// read-back failure to UNKNOWN, transport failure, conflict, and invalid input.
// Synthetic fixtures only; no real CBA is contacted.

import test from "node:test";
import assert from "node:assert/strict";
import { createWriteMethods } from "../../packages/adapter-fineract/src/write.ts";
import { FineractWriteError } from "../../packages/adapter-fineract/src/write.ts";

const BASE_URL = "http://localhost:4312/fineract";
const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const CLIENT_ID = "1001";
const NEW_MOBILE = "+15550001234";
const OLD_MOBILE = "+15550009999";

function config() {
  return {
    baseUrl: BASE_URL,
    tenantId: TENANT_ID,
    authHeader: undefined,
    timeoutMs: 5000
  };
}

function fakeFetch(scenario) {
  const calls = [];
  let clientReads = 0;

  async function fetchImpl(url, init) {
    const href = String(url);
    const method = (init && init.method ? init.method : "GET").toUpperCase();
    const body = init && init.body !== undefined ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url: href, body });

    const isClientUrl = href.endsWith(`/clients/${CLIENT_ID}`);

    if (method === "GET" && isClientUrl) {
      clientReads += 1;
      if (clientReads === 1) {
        // Initial expected-state read.
        if (scenario.initialReadThrows) throw new Error("connection refused");
        return jsonResponse(200, {
          clientId: Number(CLIENT_ID),
          firstname: "Jane",
          lastname: "Doe",
          officeId: 1,
          mobileNo: scenario.clientMobile
        });
      }
      // Read-back verification after the PUT.
      if (scenario.readbackThrows) throw new Error("connection refused");
      return jsonResponse(200, {
        clientId: Number(CLIENT_ID),
        firstname: "Jane",
        lastname: "Doe",
        officeId: 1,
        mobileNo: scenario.readbackMobile
      });
    }

    if (method === "PUT" && isClientUrl) {
      if (scenario.putThrows) throw new Error("connection refused");
      return jsonResponse(scenario.putStatus, scenario.putBody);
    }

    return jsonResponse(404, { developerMessage: "not found" });
  }

  return { fetchImpl, calls };
}

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
    statusText: status === 200 ? "OK" : "Not Found"
  });
}

function params(mobileNo = NEW_MOBILE) {
  return { tenantId: TENANT_ID, clientId: CLIENT_ID, mobileNo };
}

test("J4: phone already in effect -> SUCCEEDED with no write", async () => {
  const { fetchImpl, calls } = fakeFetch({
    clientMobile: NEW_MOBILE,
    putStatus: 200,
    putBody: { clientId: 1001 },
    readbackMobile: NEW_MOBILE,
    readbackThrows: false,
    putThrows: false
  });

  const { changePhone } = createWriteMethods(config(), fetchImpl);
  const result = await changePhone(params());

  assert.equal(result.status, "SUCCEEDED");
  assert.equal(result.mobileNo, NEW_MOBILE);
  assert.equal(result.source.system, "fineract");
  // Only the initial read happened; no PUT.
  assert.equal(calls.filter((c) => c.method === "PUT").length, 0);
  assert.equal(calls.filter((c) => c.method === "GET").length, 1);
});

test("J4: write plus read-back confirms -> SUCCEEDED", async () => {
  const { fetchImpl, calls } = fakeFetch({
    clientMobile: OLD_MOBILE,
    putStatus: 200,
    putBody: { clientId: 1001, changes: { mobileNo: NEW_MOBILE } },
    readbackMobile: NEW_MOBILE,
    readbackThrows: false,
    putThrows: false
  });

  const { changePhone } = createWriteMethods(config(), fetchImpl);
  const result = await changePhone(params());

  assert.equal(result.status, "SUCCEEDED");
  assert.equal(result.mobileNo, NEW_MOBILE);
  const puts = calls.filter((c) => c.method === "PUT");
  assert.equal(puts.length, 1);
  assert.equal(puts[0].body.mobileNo, NEW_MOBILE);
  // Initial read + PUT + read-back.
  assert.equal(calls.filter((c) => c.method === "GET").length, 2);
});

test("J4: write accepted but read-back fails -> UNKNOWN, no blind retry", async () => {
  const { fetchImpl } = fakeFetch({
    clientMobile: OLD_MOBILE,
    putStatus: 200,
    putBody: { clientId: 1001, changes: { mobileNo: NEW_MOBILE } },
    readbackMobile: null,
    readbackThrows: true,
    putThrows: false
  });

  const { changePhone } = createWriteMethods(config(), fetchImpl);
  const result = await changePhone(params());

  assert.equal(result.status, "UNKNOWN");
  assert.equal(result.mobileNo, NEW_MOBILE);
});

test("J4: Fineract rejects the phone change (409) -> throws conflict error", async () => {
  const { fetchImpl } = fakeFetch({
    clientMobile: OLD_MOBILE,
    putStatus: 409,
    putBody: { developerMessage: "mobile number already in use" },
    readbackMobile: null,
    readbackThrows: false,
    putThrows: false
  });

  const { changePhone } = createWriteMethods(config(), fetchImpl);
  await assert.rejects(changePhone(params()), (error) => {
    assert.ok(error instanceof FineractWriteError);
    assert.equal(error.type, "conflict");
    assert.equal(error.status, 409);
    return true;
  });
});

test("J4: transport failure on client read -> throws transport_error", async () => {
  const { fetchImpl } = fakeFetch({
    clientMobile: OLD_MOBILE,
    putStatus: 200,
    putBody: { clientId: 1001 },
    readbackMobile: null,
    initialReadThrows: true,
    readbackThrows: false,
    putThrows: false
  });

  const { changePhone } = createWriteMethods(config(), fetchImpl);
  await assert.rejects(changePhone(params()), (error) => {
    assert.ok(error instanceof FineractWriteError);
    assert.equal(error.type, "transport_error");
    return true;
  });
});

test("J4: invalid client id -> throws validation error before any fetch", async () => {
  const { fetchImpl, calls } = fakeFetch({
    clientMobile: OLD_MOBILE,
    putStatus: 200,
    putBody: { clientId: 1001 },
    readbackMobile: NEW_MOBILE,
    readbackThrows: false,
    putThrows: false
  });

  const { changePhone } = createWriteMethods(config(), fetchImpl);
  await assert.rejects(changePhone({ ...params(), clientId: "not-a-number" }), (error) => {
    assert.ok(error instanceof FineractWriteError);
    assert.equal(error.type, "validation");
    return true;
  });
  assert.equal(calls.length, 0);
});

test("J4: transport failure on PUT -> throws transport_error", async () => {
  const { fetchImpl } = fakeFetch({
    clientMobile: OLD_MOBILE,
    putStatus: 200,
    putBody: { clientId: 1001 },
    readbackMobile: null,
    readbackThrows: false,
    putThrows: true
  });

  const { changePhone } = createWriteMethods(config(), fetchImpl);
  await assert.rejects(changePhone(params()), (error) => {
    assert.ok(error instanceof FineractWriteError);
    assert.equal(error.type, "transport_error");
    return true;
  });
});
