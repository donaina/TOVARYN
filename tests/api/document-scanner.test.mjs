// The virus scanner client against a pretend scanner (W4.2). Its answers are the
// ones a real ClamAV 1.5.5 gave; tests/scanner checks the real one.
import assert from "node:assert/strict";
import { createServer } from "node:net";
import test from "node:test";

import { createDocumentScanner } from "../../packages/document-scanner/src/index.ts";

async function pretend(t, answer, timeoutMs = 2000) {
  const seen = [];
  const sockets = new Set();
  const server = createServer((socket) => {
    sockets.add(socket);
    let input = Buffer.alloc(0);
    socket.on("error", () => {});
    socket.on("data", (data) => {
      input = Buffer.concat([input, data]);
      const command = input.subarray(1, input.indexOf(0)).toString();
      let body = null;
      if (command === "INSTREAM") {
        const parts = [];
        let at = input.indexOf(0) + 1;
        for (;;) {
          if (input.length < at + 4) return;
          const size = input.readUInt32BE(at);
          if (size === 0) break;
          if (input.length < at + 4 + size) return;
          parts.push(input.subarray(at + 4, at + 4 + size));
          at += 4 + size;
        }
        body = Buffer.concat(parts);
      }
      seen.push({ command, body });
      answer(socket, command, body);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { for (const socket of sockets) socket.destroy(); server.close(); });
  return { scanner: createDocumentScanner({ host: "127.0.0.1", port: server.address().port, timeoutMs }), seen, server };
}
const says = (text) => (socket) => socket.end(`${text}\0`);
const fails = (type) => (error) => error.name === "DocumentScannerError" && error.type === type;

test("a file is sent whole, and only an exact OK is clean", async (t) => {
  const file = Buffer.alloc(200_000, 7);
  const { scanner, seen } = await pretend(t, says("stream: OK"));
  assert.deepEqual(await scanner.scan(file), { verdict: "clean" });
  assert.ok(seen[0].body.equals(file));
  assert.equal(seen[0].command, "INSTREAM");
});

test("malware and files that cannot be checked are told apart by name", async (t) => {
  for (const [name, verdict] of [
    ["Eicar-Test-Signature", "malware"], ["Heuristics.Phishing.Email", "malware"],
    ["Heuristics.Encrypted.PDF", "uncheckable"], ["Heuristics.Limits.Exceeded.MaxScanTime", "uncheckable"]
  ]) {
    const { scanner } = await pretend(t, says(`stream: ${name} FOUND`));
    assert.deepEqual(await scanner.scan(Buffer.from("x")), { verdict, name });
  }
});

test("anything but a definite answer is an error, never clean", async (t) => {
  for (const text of ["", "OK", "stream: OK ", "stream: OK\nstream: OK", "stream: ", "INSTREAM size limit exceeded. ERROR", "stream: Can't allocate memory ERROR"]) {
    const { scanner } = await pretend(t, says(text));
    await assert.rejects(scanner.scan(Buffer.from("x")), fails("invalid_response"), text);
  }
  const cut = await pretend(t, (socket) => socket.end("stream: OK"));
  await assert.rejects(cut.scanner.scan(Buffer.from("x")), fails("unavailable"));
  const long = await pretend(t, (socket) => socket.write("a".repeat(5000)));
  await assert.rejects(long.scanner.scan(Buffer.from("x")), fails("invalid_response"));
  await assert.rejects(cut.scanner.scan(Buffer.alloc(0)), fails("invalid_response"));
});

test("silence and a closed port are reported as unavailable", async (t) => {
  const { scanner } = await pretend(t, () => {}, 150);
  const start = Date.now();
  await assert.rejects(scanner.scan(Buffer.from("x")), fails("unavailable"));
  assert.ok(Date.now() - start < 1500);
  const gone = await pretend(t, () => {});
  await new Promise((resolve) => gone.server.close(resolve));
  await assert.rejects(gone.scanner.status(), fails("unavailable"));
});

test("the signature date is read as UTC", async (t) => {
  const { scanner } = await pretend(t, says("ClamAV 1.5.5/28219/Tue Dec 22 06:27:30 2026"));
  assert.deepEqual(await scanner.status(), { engine: "ClamAV 1.5.5", signatures: "28219", signaturesAt: new Date("2026-12-22T06:27:30Z") });
  const day = await pretend(t, says("ClamAV 1.5.5/28219/Fri Jan  1 06:27:30 2027"));
  assert.equal((await day.scanner.status()).signaturesAt.toISOString(), "2027-01-01T06:27:30.000Z");
  const none = await pretend(t, says("ClamAV 1.5.5"));
  await assert.rejects(none.scanner.status(), fails("invalid_response"));
});

test("a scanner that misses a known sample is not trusted", async (t) => {
  const answer = (virus, locked) => (socket, _command, body) => says(body.toString().startsWith("%PDF") ? locked : virus)(socket);
  const good = await pretend(t, answer("stream: Eicar-Test-Signature FOUND", "stream: Heuristics.Encrypted.PDF FOUND"));
  await good.scanner.selfCheck();
  for (const [virus, locked] of [["stream: OK", "stream: Heuristics.Encrypted.PDF FOUND"], ["stream: Eicar-Test-Signature FOUND", "stream: OK"]]) {
    const bad = await pretend(t, answer(virus, locked));
    await assert.rejects(bad.scanner.selfCheck(), fails("configuration"));
  }
});

test("settings are checked before use", () => {
  for (const config of [{ host: "", port: 1 }, { host: "a b", port: 1 }, { host: "a", port: 0 }, { host: "a", port: 1, timeoutMs: 1 }]) {
    assert.throws(() => createDocumentScanner(config));
  }
});
