// Document file backup, restore and check (W4.5).
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { checkFiles, copyFiles, createFolderStore, parseFileRecords } from "../../apps/api/src/document-files.ts";
import { parseMasterKeys, sealFile } from "../../apps/api/src/domain/document-crypto.ts";

const T = randomUUID();
const keys = parseMasterKeys(`k1:${randomBytes(32).toString("base64")}`);
const type = (expected) => (error) => error.name === "DocumentStoreError" && error.type === expected;

async function withFolders(run) {
  const root = await mkdtemp(join(tmpdir(), "tovaryn-files-"));
  try {
    await run(createFolderStore(join(root, "a")), createFolderStore(join(root, "b")), root);
  } finally {
    await rm(root, { recursive: true });
  }
}

/** A stored file and the line the database gives for it. */
async function stored(store, text) {
  const id = randomUUID();
  const file = Buffer.from(text);
  const sealed = sealFile(keys, T, id, file);
  const objectKey = `tenants/${T}/${id}/${randomUUID()}`;
  await store.putOnce(objectKey, sealed.bytes);
  const line = JSON.stringify({
    id, tenant_id: T, object_key: objectKey, size_bytes: file.length, sha256: createHash("sha256").update(file).digest("hex"),
    key_id: sealed.keyId, wrapped_key: sealed.wrappedKey.toString("hex"), nonce: sealed.nonce.toString("hex")
  });
  return { id, objectKey, line };
}
const recordsOf = (files) => parseFileRecords([...files.map((file) => file.line), `{"records":${files.length}}`].join("\n"));

test("a folder keeps each file once, whole, and under a safe name", () => withFolders(async (store, _other, root) => {
  const key = `tenants/${T}/x/y`;
  await store.putOnce(key, Buffer.from("first"));
  await assert.rejects(store.putOnce(key, Buffer.from("second")), type("exists"));
  assert.equal(Buffer.from(await store.get(key, 5)).toString(), "first");
  await assert.rejects(store.get(key, 4), type("invalid_response"));
  await assert.rejects(store.get("tenants/none", 4), type("not_found"));
  assert.equal(await store.head("tenants/none"), null);
  for (const bad of ["tenants/../../etc/passwd", "/etc/passwd", "tenants/a/.hidden", "other/a", "tenants/a//b"]) {
    await assert.rejects(store.putOnce(bad, Buffer.from("x")), type("invalid_response"), bad);
  }
  // Nothing half-written is left, and nothing with another name is listed.
  await writeFile(join(root, "a", "tenants", T, "x", ".partial"), "x");
  assert.deepEqual((await store.list("tenants/")).keys, [key]);
  assert.deepEqual((await readdir(join(root, "a", "tenants", T, "x"))).sort(), [".partial", "y"]);
}));

test("a copy adds what is missing, changes nothing, and reports a difference", () => withFolders(async (from, to) => {
  const files = [await stored(from, "one"), await stored(from, "two")];
  assert.deepEqual(await copyFiles(from, to), { copied: 2, alreadyThere: 0, different: [] });
  files.push(await stored(from, "three"));
  assert.deepEqual(await copyFiles(from, to), { copied: 1, alreadyThere: 2, different: [] });
  assert.deepEqual(await checkFiles(recordsOf(files), to, keys), { opened: 3, missing: [], unreadable: [], withoutRecord: 0 });

  await from.putOnce("tenants/q", Buffer.from("long"));
  await to.putOnce("tenants/q", Buffer.from("no"));
  assert.deepEqual((await copyFiles(from, to)).different, ["tenants/q"]);
  assert.equal(Buffer.from(await to.get("tenants/q", 9)).toString(), "no");
}));

test("a check names every missing or altered file, and counts files with no record", () => withFolders(async (store, _other, root) => {
  const [fine, gone, altered, cut] = [await stored(store, "fine"), await stored(store, "gone"), await stored(store, "altered"), await stored(store, "cut short")];
  await rm(join(root, "a", gone.objectKey));
  const bytes = Buffer.from(await store.get(altered.objectKey, 100));
  bytes[0] ^= 1;
  await writeFile(join(root, "a", altered.objectKey), bytes);
  await writeFile(join(root, "a", cut.objectKey), "");
  await store.putOnce("tenants/left/over", Buffer.from("x"));
  assert.deepEqual(await checkFiles(recordsOf([fine, gone, altered, cut]), store, keys), {
    opened: 1, missing: [gone.id], unreadable: [altered.id, cut.id], withoutRecord: 1
  });
  const otherKey = parseMasterKeys(`k1:${randomBytes(32).toString("base64")}`);
  assert.deepEqual((await checkFiles(recordsOf([fine]), store, otherKey)).unreadable, [fine.id]);
}));

test("storage that stops answering is a failure to finish, not a missing file", async () => {
  const down = { get: async () => { throw Object.assign(new Error("down"), { type: "unavailable" }); } };
  await withFolders(async (store) => {
    const file = await stored(store, "x");
    await assert.rejects(checkFiles(recordsOf([file]), down, keys), /down/);
  });
});

test("a list that was cut short is refused", async () => {
  await withFolders(async (store) => {
    const { line } = await stored(store, "x");
    assert.equal(parseFileRecords(`${line}\n{"records":1}\n`).length, 1);
    assert.equal(parseFileRecords('{"records":0}').length, 0);
    for (const text of ["", line, `${line}\n{"records":2}`, '{"records":1}']) assert.throws(() => parseFileRecords(text), /incomplete/);
  });
});
