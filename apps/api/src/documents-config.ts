// Document settings (W4.1). Off unless TOVARYN_DOCUMENTS=on, and then every
// setting is required: a half-configured feature must stop the API, not surprise
// the first person who uploads. Secrets come from files, never from the values.

import { readFileSync } from "node:fs";
import { statfs } from "node:fs/promises";

import type { DocumentStore } from "@tovaryn/contracts";

import { parseMasterKeys, type MasterKeys } from "./domain/document-crypto.js";

export interface DocumentsConfig {
  store: DocumentStore;
  keys: MasterKeys;
  space?: DocumentSpace;
}

/** Room left where files are kept. Only for storage on the same disk as this process. */
export interface DocumentSpace {
  minFreeBytes: number;
  /** Null when it could not be read, which counts as no room. */
  freeBytes: () => Promise<number | null>;
}

export async function hasRoom(space: DocumentSpace | undefined): Promise<boolean> {
  if (space === undefined) return true;
  const free = await space.freeBytes();
  return free !== null && free >= space.minFreeBytes;
}

export interface DocumentStoreSettings {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  allowHttp: boolean;
}

export class DocumentsConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocumentsConfigError";
  }
}

type ReadFile = (_path: string) => string;
type CreateStore = (_settings: DocumentStoreSettings) => DocumentStore;
const readText: ReadFile = (path) => readFileSync(path, "utf8");

function reader(env: NodeJS.ProcessEnv, readFile: ReadFile) {
  const setting = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) throw new DocumentsConfigError(`Documents are on but ${name} is not set.`);
    return value;
  };
  const secret = (name: string): string => {
    const path = setting(name);
    try {
      return readFile(path).trim();
    } catch {
      throw new DocumentsConfigError(`The file named by ${name} could not be read.`);
    }
  };
  return { setting, secret };
}

function checked<T>(make: () => T): T {
  try {
    return make();
  } catch (error) {
    throw new DocumentsConfigError(error instanceof Error ? error.message : "Invalid document settings.");
  }
}

export function documentKeysFromEnv(env: NodeJS.ProcessEnv, readFile: ReadFile = readText): MasterKeys {
  const text = reader(env, readFile).secret("TOVARYN_DOCUMENT_KEYS_FILE");
  return checked(() => parseMasterKeys(text));
}

export function documentStoreFromEnv(env: NodeJS.ProcessEnv, createStore: CreateStore, readFile: ReadFile = readText): DocumentStore {
  const { setting, secret } = reader(env, readFile);
  const connection = {
    endpoint: setting("TOVARYN_DOCUMENT_STORE_ENDPOINT"),
    bucket: setting("TOVARYN_DOCUMENT_STORE_BUCKET"),
    region: env.TOVARYN_DOCUMENT_STORE_REGION?.trim() || "us-east-1",
    accessKeyId: secret("TOVARYN_DOCUMENT_STORE_ACCESS_KEY_FILE"),
    secretAccessKey: secret("TOVARYN_DOCUMENT_STORE_SECRET_KEY_FILE"),
    allowHttp: env.TOVARYN_DOCUMENT_STORE_ALLOW_HTTP?.trim() === "true"
  };
  return checked(() => createStore(connection));
}

function spaceFromEnv(env: NodeJS.ProcessEnv): DocumentSpace | undefined {
  const path = env.TOVARYN_DOCUMENT_SPACE_PATH?.trim();
  if (!path) return undefined;
  const raw = env.TOVARYN_DOCUMENT_MIN_FREE_GB?.trim() || "20";
  if (!/^[1-9]\d{0,4}$/.test(raw)) throw new DocumentsConfigError("TOVARYN_DOCUMENT_MIN_FREE_GB must be a whole number from 1 to 99999.");
  return {
    minFreeBytes: Number(raw) * 1e9,
    async freeBytes() {
      try {
        const { bavail, bsize } = await statfs(path);
        return bavail * bsize;
      } catch {
        return null;
      }
    }
  };
}

export function documentsFromEnv(env: NodeJS.ProcessEnv, createStore: CreateStore, readFile: ReadFile = readText): DocumentsConfig | undefined {
  const mode = env.TOVARYN_DOCUMENTS?.trim() || "off";
  if (mode === "off") return undefined;
  if (mode !== "on") throw new DocumentsConfigError("TOVARYN_DOCUMENTS must be on or off.");
  if (!env.DATABASE_URL) throw new DocumentsConfigError("Documents need DATABASE_URL.");
  const space = spaceFromEnv(env);
  return {
    keys: documentKeysFromEnv(env, readFile),
    store: documentStoreFromEnv(env, createStore, readFile),
    ...(space === undefined ? {} : { space })
  };
}
