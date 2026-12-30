// File encryption and document rules (W4.1).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

import { DocumentIntegrityError, openFile, parseMasterKeys, sealFile } from "../../apps/api/src/domain/document-crypto.ts";
import { cleanFileName, detectMediaType, expiryError, isCalendarDate, isExpired } from "../../apps/api/src/domain/document.ts";

const T = "11111111-1111-1111-1111-111111111111";
const V = "22222222-2222-2222-2222-222222222222";
const line = (id) => `${id}:${randomBytes(32).toString("base64")}`;
const file = Buffer.from("%PDF-1.7 made-up passport of Ada Example");

test("a sealed file is unreadable, opens again, and never repeats", () => {
  const keys = parseMasterKeys(line("k1"));
  const one = sealFile(keys, T, V, file);
  const two = sealFile(keys, T, V, file);
  assert.equal(one.bytes.includes("passport"), false);
  assert.deepEqual(openFile(keys, T, V, one), file);
  assert.notDeepEqual(one.bytes, two.bytes);
  assert.notDeepEqual(one.wrappedKey, two.wrappedKey);
});

test("a changed byte anywhere, a cut file, or another record's file is refused", () => {
  const keys = parseMasterKeys(line("k1"));
  const sealed = sealFile(keys, T, V, file);
  for (const part of ["bytes", "wrappedKey", "nonce"]) {
    for (const at of [0, sealed[part].length - 1]) {
      const changed = Buffer.from(sealed[part]);
      changed[at] ^= 1;
      assert.throws(() => openFile(keys, T, V, { ...sealed, [part]: changed }), DocumentIntegrityError, `${part} ${at}`);
    }
  }
  assert.throws(() => openFile(keys, T, V, { ...sealed, bytes: sealed.bytes.subarray(0, 10) }), DocumentIntegrityError);
  assert.throws(() => openFile(keys, V, V, sealed), DocumentIntegrityError);
  assert.throws(() => openFile(keys, T, T, sealed), DocumentIntegrityError);
  assert.throws(() => openFile(parseMasterKeys(line("k1")), T, V, sealed), DocumentIntegrityError);
});

test("a new master key is used for new files while the old one still opens older ones", () => {
  const old = line("k1");
  const sealed = sealFile(parseMasterKeys(old), T, V, file);
  const rotated = parseMasterKeys(`${line("k2")}\n${old}\n`);
  assert.equal(sealFile(rotated, T, V, file).keyId, "k2");
  assert.deepEqual(openFile(rotated, T, V, sealed), file);
  assert.throws(() => openFile(parseMasterKeys(line("k2")), T, V, sealed), /not configured/);
});

test("a bad key file is refused without repeating it", () => {
  const short = `k1:${randomBytes(16).toString("base64")}`;
  for (const text of ["", "\n", "secret-value", short, `${line("a")}\n${line("a")}`]) {
    assert.throws(() => parseMasterKeys(text), (error) => text.trim() === "" || !error.message.includes(text.split(":")[1] ?? text));
  }
});

test("the kind of file is decided from its contents", () => {
  assert.equal(detectMediaType(Buffer.from("%PDF-1.4")), "application/pdf");
  assert.equal(detectMediaType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(detectMediaType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  for (const other of ["", "%PD", "<svg onload=alert(1)>", "<html>", " %PDF-1.4", "PK\u0003\u0004", "GIF89a"]) {
    assert.equal(detectMediaType(Buffer.from(other)), null, other);
  }
});

test("file names are cleaned for display", () => {
  assert.equal(cleanFileName("../../etc/passwd"), "passwd");
  assert.equal(cleanFileName("C:\\Users\\ada\\id card.pdf"), "id card.pdf");
  assert.equal(cleanFileName("in\u202evoice\u0000\r\n.pdf"), "invoice.pdf");
  assert.equal(cleanFileName("Pièce d'identité 身份证.jpg"), "Pièce d'identité 身份证.jpg");
  for (const nothing of ["", "  ", "..", "a/", "\u0000"]) assert.equal(cleanFileName(nothing), null);
});

test("dates are real, and a document is valid through its expiry date", () => {
  assert.equal(isCalendarDate("2028-02-29"), true);
  for (const bad of ["2027-02-29", "2027-13-01", "27-01-01", "0001-01-01", "2027-01-01T00:00:00Z"]) assert.equal(isCalendarDate(bad), false, bad);
  assert.equal(isExpired("2026-12-30", new Date("2026-12-30T23:59:59Z")), false);
  assert.equal(isExpired("2026-12-30", new Date("2026-12-31T00:00:00Z")), true);
  assert.equal(isExpired(null, new Date()), false);
  assert.equal(expiryError("REQUIRED", null).code, "expiry_date_required");
  assert.equal(expiryError("NONE", "2030-01-01").code, "expiry_date_not_allowed");
  assert.equal(expiryError("OPTIONAL", null), null);
});
