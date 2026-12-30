// S3 client for documents (W4.1). Real-service behaviour is in tests/storage.
import assert from "node:assert/strict";
import test from "node:test";

import { createS3DocumentStore, signRequest, validateS3Config } from "../../packages/document-store-s3/src/index.ts";

// The credential and signatures below are the worked examples in the public AWS
// S3 "Authorization header" documentation. They belong to nobody.
const example = {
  region: "us-east-1",
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  now: new Date("2013-05-24T00:00:00Z")
};
const signature = (input) => signRequest({ ...example, headers: {}, body: new Uint8Array(), ...input }).authorization.split("Signature=")[1];

test("signatures match the published AWS examples", () => {
  assert.equal(
    signature({ method: "GET", url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"), headers: { range: "bytes=0-9" } }),
    "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
  );
  assert.equal(
    signature({
      method: "PUT",
      url: new URL("https://examplebucket.s3.amazonaws.com/test%24file.text"),
      headers: { date: "Fri, 24 May 2013 00:00:00 GMT", "x-amz-storage-class": "REDUCED_REDUNDANCY" },
      body: Buffer.from("Welcome to Amazon S3.")
    }),
    "98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd"
  );
  assert.equal(
    signature({ method: "GET", url: new URL("https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J") }),
    "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7"
  );
});

const config = { endpoint: "http://127.0.0.1:7070", bucket: "documents", region: "us-east-1", accessKeyId: "test", secretAccessKey: "test-only-secret" };
const answering = (status, body = "", headers = {}) => {
  const calls = [];
  const store = createS3DocumentStore(config, async (url, init) => {
    calls.push({ url, init });
    return new Response(body, { status, headers });
  });
  return { store, calls };
};
const type = (expected) => (error) => error.name === "DocumentStoreError" && error.type === expected;

test("a put can never overwrite and does not leak the secret", async () => {
  const { store, calls } = answering(200);
  await store.putOnce("tenants/a/b", Buffer.from("x"));
  assert.equal(calls[0].url.href, "http://127.0.0.1:7070/documents/tenants/a/b");
  assert.equal(calls[0].init.headers["if-none-match"], "*");
  assert.match(calls[0].init.headers.authorization, /SignedHeaders=[^,]*if-none-match/);
  assert.equal(calls[0].init.redirect, "manual");
  assert.equal(JSON.stringify(calls[0].init.headers).includes(config.secretAccessKey), false);
});

test("each failure is told apart", async () => {
  const cases = [
    [412, "", "exists"], [409, "", "exists"], [500, "", "unavailable"], [503, "", "unavailable"], [429, "", "unavailable"],
    [403, "", "configuration"], [301, "", "configuration"], [404, "<Error><Code>NoSuchBucket</Code></Error>", "configuration"]
  ];
  for (const [status, body, expected] of cases) {
    await assert.rejects(answering(status, body).store.putOnce("a/b", Buffer.from("x")), type(expected), String(status));
  }
  await assert.rejects(answering(404, "<Error><Code>NoSuchKey</Code></Error>").store.get("a", 10), type("not_found"));
  const down = createS3DocumentStore(config, async () => { throw new TypeError("connect ECONNREFUSED secret-host"); });
  await assert.rejects(down.head("a"), (error) => type("unavailable")(error) && !error.message.includes("secret-host"));
});

test("an unexpectedly large answer is cut off", async () => {
  await assert.rejects(answering(200, "x".repeat(11)).store.get("a", 10), type("invalid_response"));
  assert.equal((await answering(200, "x".repeat(10)).store.get("a", 10)).byteLength, 10);
});

test("a list that is cut short is not taken as complete", async () => {
  const page = "<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>a&amp;b</NextContinuationToken><Contents><Key>t/1</Key></Contents></ListBucketResult>";
  assert.deepEqual(await answering(200, page).store.list("t/"), { keys: ["t/1"], nextCursor: "a&b" });
  await assert.rejects(answering(200, page.replace(/<Next.*Token>/, "")).store.list("t/"), type("invalid_response"));
  await assert.rejects(answering(200, "<html>").store.list("t/"), type("invalid_response"));
});

test("unsafe keys and addresses are refused before anything is sent", async () => {
  const { store, calls } = answering(200);
  for (const key of ["", "../x", "a//b", "/a", "a/", "a b", "a?x=1", "a/%2e%2e"]) await assert.rejects(store.putOnce(key, Buffer.from("x")), /Invalid/, key);
  assert.equal(calls.length, 0);
  const bad = [
    { endpoint: "http://storage.example" }, { endpoint: "ftp://127.0.0.1" }, { endpoint: "https://u:p@storage.example" },
    { endpoint: "https://storage.example/path" }, { endpoint: "nonsense" }, { bucket: "../x" }, { secretAccessKey: "a\nb" }, { timeoutMs: 1 }
  ];
  for (const change of bad) assert.throws(() => validateS3Config({ ...config, ...change }), JSON.stringify(change));
  validateS3Config({ ...config, endpoint: "https://storage.example" });
  validateS3Config({ ...config, endpoint: "http://storage:7070", allowHttp: true });
});
