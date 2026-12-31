// Copying and checking stored document files (W4.5).
// Runbook: ops/runbooks/document-storage.md
//
// Works through DocumentStore, so it is the same for every storage provider. A
// backup is an ordinary folder that behaves as one more store. Files are never
// deleted or replaced, and they stay encrypted throughout.

import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, open, readdir, readFile, stat, unlink } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

import type { DocumentStore, DocumentStoreErrorType } from "@tovaryn/contracts";

import { DocumentIntegrityError, openFile, type MasterKeys } from "./domain/document-crypto.js";
import { DOCUMENT_MAX_BYTES } from "./domain/document.js";

/** The largest file, with its encryption tag. */
const MAX_STORED_BYTES = DOCUMENT_MAX_BYTES + 16;
const KEY = /^tenants(\/[A-Za-z0-9_-]+)+$/;

function fault(type: DocumentStoreErrorType, message: string): Error {
  return Object.assign(new Error(message), { name: "DocumentStoreError", type });
}

const codeOf = (error: unknown): unknown => (error as { code?: unknown } | null)?.code;

export function createFolderStore(root: string): DocumentStore {
  const pathOf = (key: string): string => {
    if (!KEY.test(key)) throw fault("invalid_response", "A stored file has an unexpected name.");
    return join(root, ...key.split("/"));
  };
  const sizeOf = async (path: string): Promise<number | null> => {
    try {
      return (await stat(path)).size;
    } catch (error) {
      if (codeOf(error) === "ENOENT") return null;
      throw error;
    }
  };

  return {
    async putOnce(key, bytes) {
      const path = pathOf(key);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      // Written beside its place and then linked, so half a file never has a real name.
      const temporary = join(dirname(path), `.${randomUUID()}`);
      const file = await open(temporary, "wx", 0o600);
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      try {
        await link(temporary, path);
      } catch (error) {
        if (codeOf(error) === "EEXIST") throw fault("exists", "A file is already stored under this key.");
        throw error;
      } finally {
        await unlink(temporary);
      }
    },
    async get(key, maxBytes) {
      const path = pathOf(key);
      const size = await sizeOf(path);
      if (size === null) throw fault("not_found", "No file is stored under this key.");
      if (size > maxBytes) throw fault("invalid_response", "The stored file is larger than expected.");
      return readFile(path);
    },
    async head(key) {
      const sizeBytes = await sizeOf(pathOf(key));
      return sizeBytes === null ? null : { sizeBytes };
    },
    async list(prefix) {
      let names: string[];
      try {
        const entries = await readdir(root, { recursive: true, withFileTypes: true });
        names = entries.filter((entry) => entry.isFile())
          .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"));
      } catch (error) {
        if (codeOf(error) !== "ENOENT") throw error;
        names = [];
      }
      return { keys: names.filter((name) => KEY.test(name) && name.startsWith(prefix)).sort(), nextCursor: null };
    }
  };
}

async function* keysIn(store: DocumentStore): AsyncGenerator<string> {
  let cursor: string | undefined;
  do {
    const page = await store.list("tenants/", cursor);
    yield* page.keys;
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
}

export interface CopySummary {
  copied: number;
  alreadyThere: number;
  /** Present on both sides with different sizes. Neither is touched. */
  different: string[];
}

export async function copyFiles(from: DocumentStore, to: DocumentStore): Promise<CopySummary> {
  const summary: CopySummary = { copied: 0, alreadyThere: 0, different: [] };
  for await (const key of keysIn(from)) {
    const there = await to.head(key);
    if (there !== null) {
      const here = await from.head(key);
      if (here?.sizeBytes === there.sizeBytes) summary.alreadyThere += 1;
      else summary.different.push(key);
      continue;
    }
    await to.putOnce(key, await from.get(key, MAX_STORED_BYTES));
    summary.copied += 1;
  }
  return summary;
}

export interface FileRecord {
  id: string;
  tenantId: string;
  objectKey: string;
  sizeBytes: number;
  sha256: Buffer;
  keyId: string;
  wrappedKey: Buffer;
  nonce: Buffer;
}

/**
 * One JSON object per line, then `{"records": n}`. Without a matching count the
 * list was cut short, and a short list must never look like a clean result.
 */
export function parseFileRecords(text: string): FileRecord[] {
  const records: FileRecord[] = [];
  let expected: number | null = null;
  for (const line of text.split("\n").filter((entry) => entry.trim() !== "")) {
    const row = JSON.parse(line) as Record<string, unknown>;
    if (typeof row.records === "number") {
      expected = row.records;
      continue;
    }
    const field = (name: string): string => {
      if (typeof row[name] !== "string") throw new Error(`A file record has no ${name}.`);
      return row[name];
    };
    const bytes = (name: string): Buffer => Buffer.from(field(name), "hex");
    records.push({
      id: field("id"), tenantId: field("tenant_id"), objectKey: field("object_key"), sizeBytes: Number(row.size_bytes),
      sha256: bytes("sha256"), keyId: field("key_id"), wrappedKey: bytes("wrapped_key"), nonce: bytes("nonce")
    });
  }
  if (expected !== records.length) throw new Error("The list of files from the database is incomplete.");
  return records;
}

export interface CheckSummary {
  opened: number;
  missing: string[];
  /** Changed, cut short, or sealed with a key that is not in the key file. */
  unreadable: string[];
  /** Left by uploads whose record was never saved. Expected now and then. */
  withoutRecord: number;
}

/** Opens every file the database knows, exactly as a download would. */
export async function checkFiles(records: FileRecord[], store: DocumentStore, keys: MasterKeys): Promise<CheckSummary> {
  const summary: CheckSummary = { opened: 0, missing: [], unreadable: [], withoutRecord: 0 };
  for (const record of records) {
    try {
      const bytes = await store.get(record.objectKey, record.sizeBytes + 16);
      const file = openFile(keys, record.tenantId, record.id, { ...record, bytes });
      if (!createHash("sha256").update(file).digest().equals(record.sha256)) throw new DocumentIntegrityError();
      summary.opened += 1;
    } catch (error) {
      const type = (error as { type?: unknown } | null)?.type;
      if (type === "not_found") summary.missing.push(record.id);
      else if (type === "invalid_response" || error instanceof DocumentIntegrityError) summary.unreadable.push(record.id);
      else throw error;
    }
  }
  const known = new Set(records.map((record) => record.objectKey));
  for await (const key of keysIn(store)) if (!known.has(key)) summary.withoutRecord += 1;
  return summary;
}
