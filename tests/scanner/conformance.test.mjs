// What a real virus scanner must do before TOVARYN may rely on it (W4.2).
// Run with `npm run test:scanner`, which starts one. Harmless samples only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import test from "node:test";

import { createDocumentScanner } from "../../packages/document-scanner/src/index.ts";

const { DOCUMENT_SCANNER_TEST_PORT: port, DOCUMENT_SCANNER_TEST_CONTAINER: container } = process.env;
assert.ok(port, "run this with: npm run test:scanner");
const scanner = createDocumentScanner({ host: "127.0.0.1", port: Number(port), timeoutMs: 20_000 });
const EICAR = ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$", "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"].join("");
const unavailable = { name: "DocumentScannerError", type: "unavailable" };

test("it says which signatures it has", async () => {
  const status = await scanner.status();
  assert.match(status.engine, /^ClamAV \d/);
  assert.ok(status.signaturesAt < new Date());
});

test("it recognises the known samples, including a PDF with a password", () => scanner.selfCheck());

test("it finds the test file inside a PDF", async () => {
  const pdf = `%PDF-1.4\n1 0 obj<</Length ${EICAR.length}>>stream\n${EICAR}\nendstream endobj\ntrailer<</Root 1 0 R>>\n%%EOF`;
  assert.equal((await scanner.scan(Buffer.from(pdf))).verdict, "malware");
});

test("it takes the largest file allowed, several at once", async () => {
  const file = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(10 * 1024 * 1024 - 9)]);
  const start = Date.now();
  const results = await Promise.all([1, 2, 3].map(() => scanner.scan(file)));
  assert.deepEqual(results, Array(3).fill({ verdict: "clean" }));
  assert.ok(Date.now() - start < 60_000);
});

test("a file over its own limit is an error, not clean", async () => {
  await assert.rejects(scanner.scan(randomBytes(12 * 1024 * 1024)), { name: "DocumentScannerError" });
  assert.equal((await scanner.scan(Buffer.from("fine"))).verdict, "clean");
});

test("frozen, it is unavailable; it works again afterwards; stopped, it is unavailable", async () => {
  const impatient = createDocumentScanner({ host: "127.0.0.1", port: Number(port), timeoutMs: 1000 });
  execFileSync("docker", ["pause", container]);
  try {
    await assert.rejects(impatient.scan(Buffer.from("fine")), unavailable);
  } finally {
    execFileSync("docker", ["unpause", container]);
  }
  assert.equal((await scanner.scan(Buffer.from("fine"))).verdict, "clean");
  execFileSync("docker", ["kill", container]);
  await assert.rejects(impatient.scan(Buffer.from("fine")), unavailable);
});
