// What any storage service must do before TOVARYN may keep documents in it.
// Run with `npm run test:documents`, which starts one. Design:
// docs/11-Build-Packs/document-management/r1/integrations.md
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";
import test from "node:test";

import { DocumentIntegrityError, openFile, parseMasterKeys, sealFile } from "../../apps/api/src/domain/document-crypto.ts";
import { createS3DocumentStore, signRequest } from "../../packages/document-store-s3/src/index.ts";

const { DOCUMENT_STORE_TEST_ENDPOINT: endpoint, DOCUMENT_STORE_TEST_ACCESS: accessKeyId, DOCUMENT_STORE_TEST_SECRET: secretAccessKey, DOCUMENT_STORE_TEST_CONTAINER: container } = process.env;
assert.ok(endpoint, "run this with: npm run test:documents");
const config = { endpoint, bucket: "documents", region: "us-east-1", accessKeyId, secretAccessKey };
const store = createS3DocumentStore(config);
const T = randomUUID();
const newKey = (tenant = T) => `tenants/${tenant}/${randomUUID()}/${randomUUID()}`;
const type = (expected) => (error) => error.type === expected || assert.fail(`${expected} expected, got ${error.type}: ${error.message}`);

test("a file comes back exactly as it was stored", async () => {
  const key = newKey();
  const bytes = randomBytes(1000);
  await store.putOnce(key, bytes);
  assert.deepEqual(Buffer.from(await store.get(key, 1000)), bytes);
  assert.deepEqual(await store.head(key), { sizeBytes: 1000 });
  await assert.rejects(store.get(key, 999), type("invalid_response"));
});

test("a missing file is reported as missing", async () => {
  assert.equal(await store.head(newKey()), null);
  await assert.rejects(store.get(newKey(), 10), type("not_found"));
});

test("a second put never replaces the first, even when many arrive together", async () => {
  const key = newKey();
  await store.putOnce(key, Buffer.from("first"));
  await assert.rejects(store.putOnce(key, Buffer.from("second")), type("exists"));
  assert.equal(Buffer.from(await store.get(key, 10)).toString(), "first");

  for (let round = 0; round < 10; round += 1) {
    const shared = newKey();
    const files = Array.from({ length: 8 }, (_v, i) => Buffer.alloc(50_000, i + 1));
    const results = await Promise.allSettled(files.map((bytes) => store.putOnce(shared, bytes)));
    const winners = results.flatMap((r, i) => (r.status === "fulfilled" ? [i] : []));
    assert.equal(winners.length, 1, `round ${round}: ${winners.length} puts succeeded`);
    for (const r of results) if (r.status === "rejected") type("exists")(r.reason);
    assert.deepEqual(Buffer.from(await store.get(shared, 50_000)), files[winners[0]]);
  }
});

test("the largest document fits, four at a time", async () => {
  await Promise.all([1, 2, 3, 4].map(async () => {
    const key = newKey();
    const bytes = randomBytes(10 * 1024 * 1024 + 16);
    await store.putOnce(key, bytes);
    assert.ok(bytes.equals(Buffer.from(await store.get(key, bytes.length))));
  }));
});

test("on the disk a document is unreadable, and one changed byte is noticed", async () => {
  const keys = parseMasterKeys(`k1:${randomBytes(32).toString("base64")}`);
  const versionId = randomUUID();
  const key = `tenants/${T}/${versionId}/${randomUUID()}`;
  const file = Buffer.from(`%PDF-1.7 ${"made-up passport ".repeat(50)}`);
  const sealed = sealFile(keys, T, versionId, file);
  await store.putOnce(key, sealed.bytes);

  const path = `/data/documents/${key}`;
  const inContainer = (script) => execFileSync("docker", ["exec", container, "sh", "-c", script, "sh", path]);
  assert.equal(inContainer('cat "$1"').includes("passport"), false);
  assert.deepEqual(openFile(keys, T, versionId, { ...sealed, bytes: await store.get(key, 5000) }), file);

  inContainer('printf X | dd of="$1" bs=1 seek=100 conv=notrunc 2>/dev/null');
  const changed = await store.get(key, 5000);
  assert.equal(changed.byteLength, sealed.bytes.length);
  assert.throws(() => openFile(keys, T, versionId, { ...sealed, bytes: changed }), DocumentIntegrityError);
});

test("TOVARYN's own account cannot delete or replace a file, or change its rules", async () => {
  const key = newKey();
  await store.putOnce(key, Buffer.from("kept"));
  const attempt = async (method, path, text = "", headers = {}) => {
    const url = new URL(path, endpoint);
    const body = Buffer.from(text);
    const signed = signRequest({ method, url, headers, body, region: "us-east-1", accessKeyId, secretAccessKey, now: new Date() });
    const res = await fetch(url, { method, headers: signed, body: body.length ? body : undefined });
    return { status: res.status, text: await res.text() };
  };
  for (const [method, path, body] of [
    ["DELETE", `/documents/${key}`], ["PUT", `/documents/${key}`, "replaced"], ["PUT", `/documents/${newKey()}`, "unguarded"],
    ["DELETE", "/documents"], ["PUT", "/documents?policy", "{}"], ["PATCH", "/list-users"]
  ]) assert.equal((await attempt(method, path, body)).status, 403, `${method} ${path}`);

  // Deleting many at once answers 200 and lists what it refused.
  const many = `<Delete><Object><Key>${key}</Key></Object></Delete>`;
  const bulk = await attempt("POST", "/documents?delete", many, { "x-amz-checksum-sha256": createHash("sha256").update(many).digest("base64") });
  assert.ok(bulk.status === 403 || /AccessDenied/.test(bulk.text), `${bulk.status} ${bulk.text}`);
  assert.equal(Buffer.from(await store.get(key, 10)).toString(), "kept");
});

test("strangers and wrong credentials get nothing", async () => {
  const key = newKey();
  await store.putOnce(key, Buffer.from("x"));
  for (const path of [`/documents/${key}`, "/documents?list-type=2", "/"]) {
    const status = (await fetch(endpoint + path)).status;
    assert.ok(status === 403 || status === 401, `${path} answered ${status}`);
  }
  for (const change of [{ secretAccessKey: "wrong-secret" }, { accessKeyId: "nobody" }, { bucket: "missing-bucket" }]) {
    const other = createS3DocumentStore({ ...config, ...change });
    await assert.rejects(other.putOnce(newKey(), Buffer.from("x")), type("configuration"), JSON.stringify(Object.keys(change)));
    await assert.rejects(other.get(key, 10), type("configuration"));
  }
});

test("listing finds every file across pages, and only under its prefix", async () => {
  const tenant = randomUUID();
  const mine = Array.from({ length: 1005 }, () => newKey(tenant));
  for (let i = 0; i < mine.length; i += 50) await Promise.all(mine.slice(i, i + 50).map((key) => store.putOnce(key, Buffer.from("x"))));
  const found = [];
  let pages = 0;
  let cursor;
  do {
    const page = await store.list(`tenants/${tenant}/`, cursor);
    found.push(...page.keys);
    cursor = page.nextCursor ?? undefined;
    pages += 1;
  } while (cursor !== undefined);
  assert.ok(pages > 1, "expected more than one page");
  assert.deepEqual(found.sort(), mine.sort());
});

/** Sits in front of the storage; `drop` decides where the answer is lost. */
async function withFaultyLine(drop, run) {
  const proxy = createServer((req, res) => {
    if (drop === "before") return; // never passed on, never answered
    const parts = [];
    req.on("data", (part) => parts.push(part));
    req.on("end", () => {
      const onward = httpRequest(new URL(req.url, endpoint), { method: req.method, headers: req.headers }, (answer) => answer.resume());
      onward.end(Buffer.concat(parts)); // stored, but the caller is never told
      void res;
    });
  });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  try {
    await run(createS3DocumentStore({ ...config, endpoint: `http://127.0.0.1:${proxy.address().port}`, timeoutMs: 1000 }));
  } finally {
    proxy.closeAllConnections();
    await new Promise((resolve) => proxy.close(resolve));
  }
}

test("a lost answer is reported as uncertain, whether or not the file was stored", async () => {
  await withFaultyLine("before", async (faulty) => {
    const key = newKey();
    await assert.rejects(faulty.putOnce(key, Buffer.from("x")), type("unavailable"));
    assert.equal(await store.head(key), null);
  });
  // The signature covers Host, so the proxied write must reach storage as sent.
  await withFaultyLine("after", async (faulty) => {
    const key = newKey();
    await assert.rejects(faulty.putOnce(key, Buffer.from("x")), type("unavailable"));
    assert.deepEqual(await store.head(key), { sizeBytes: 1 });
    await store.putOnce(newKey(), Buffer.from("x")); // a new attempt uses a new name
  });
});
