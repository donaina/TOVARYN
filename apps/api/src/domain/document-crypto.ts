// File encryption (W4.1). Design: docs/11-Build-Packs/document-management/r1/data.md
//
// Every upload attempt gets its own random AES-256-GCM key. That key is wrapped
// by a master key read from a secret file. The institution and version are bound
// into both, so a file moved to another record, or changed by one bit, will not
// open. Losing the master key loses the files.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export interface MasterKeys {
  /** The key new files use. */
  current: string;
  keys: ReadonlyMap<string, Buffer>;
}

export interface SealedFile {
  /** Ciphertext followed by its tag. */
  bytes: Buffer;
  keyId: string;
  wrappedKey: Buffer;
  nonce: Buffer;
}

/** The file did not open: it was changed, swapped, or the key is wrong. */
export class DocumentIntegrityError extends Error {
  constructor(message = "The stored file could not be opened.") {
    super(message);
    this.name = "DocumentIntegrityError";
  }
}

/**
 * One `id:base64` pair per line. The first is used for new files; the others
 * still open older ones. Messages never repeat the contents.
 */
export function parseMasterKeys(text: string): MasterKeys {
  const keys = new Map<string, Buffer>();
  for (const line of text.split("\n").map((entry) => entry.trim()).filter((entry) => entry !== "")) {
    const match = /^([a-z0-9][a-z0-9-]{0,63}):([A-Za-z0-9+/]{43}=)$/.exec(line);
    if (match === null) throw new Error("Each document key must be written as id:base64, with 32 bytes of key.");
    if (keys.has(match[1] as string)) throw new Error("Two document keys have the same id.");
    keys.set(match[1] as string, Buffer.from(match[2] as string, "base64"));
  }
  const current = keys.keys().next();
  if (current.done === true) throw new Error("The document key file is empty.");
  return { current: current.value, keys };
}

const context = (purpose: string, tenantId: string, versionId: string): Buffer =>
  Buffer.from(`tovaryn-document-v1|${purpose}|${tenantId.toLowerCase()}|${versionId.toLowerCase()}`, "utf8");

function encrypt(key: Buffer, nonce: Buffer, aad: Buffer, plain: Uint8Array): Buffer {
  const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(aad);
  return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

function decrypt(key: Buffer, nonce: Uint8Array, aad: Buffer, sealed: Uint8Array): Buffer {
  if (nonce.byteLength !== NONCE_BYTES || sealed.byteLength < TAG_BYTES) throw new DocumentIntegrityError();
  const split = sealed.byteLength - TAG_BYTES;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(aad);
    decipher.setAuthTag(sealed.subarray(split));
    return Buffer.concat([decipher.update(sealed.subarray(0, split)), decipher.final()]);
  } catch {
    throw new DocumentIntegrityError();
  }
}

export function sealFile(master: MasterKeys, tenantId: string, versionId: string, plain: Uint8Array): SealedFile {
  const fileKey = randomBytes(KEY_BYTES);
  const nonce = randomBytes(NONCE_BYTES);
  const wrapNonce = randomBytes(NONCE_BYTES);
  return {
    bytes: encrypt(fileKey, nonce, context("file", tenantId, versionId), plain),
    keyId: master.current,
    wrappedKey: Buffer.concat([
      wrapNonce,
      encrypt(master.keys.get(master.current) as Buffer, wrapNonce, context("key", tenantId, versionId), fileKey)
    ]),
    nonce
  };
}

export function openFile(
  master: MasterKeys,
  tenantId: string,
  versionId: string,
  sealed: { bytes: Uint8Array; keyId: string; wrappedKey: Uint8Array; nonce: Uint8Array }
): Buffer {
  const masterKey = master.keys.get(sealed.keyId);
  if (masterKey === undefined) throw new DocumentIntegrityError("The key that sealed this file is not configured.");
  const fileKey = decrypt(
    masterKey,
    sealed.wrappedKey.subarray(0, NONCE_BYTES),
    context("key", tenantId, versionId),
    sealed.wrappedKey.subarray(NONCE_BYTES)
  );
  return decrypt(fileKey, sealed.nonce, context("file", tenantId, versionId), sealed.bytes);
}
