// Document settings (W4.1). Off unless TOVARYN_DOCUMENTS=on, and then every
// setting is required: a half-configured feature must stop the API, not surprise
// the first person who uploads. Secrets come from files, never from the values.

import { readFileSync } from "node:fs";

import type { DocumentStore } from "@tovaryn/contracts";

import { parseMasterKeys, type MasterKeys } from "./domain/document-crypto.js";

export interface DocumentsConfig {
  store: DocumentStore;
  keys: MasterKeys;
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

export function documentsFromEnv(
  env: NodeJS.ProcessEnv,
  createStore: (_settings: DocumentStoreSettings) => DocumentStore,
  readFile: (_path: string) => string = (path) => readFileSync(path, "utf8")
): DocumentsConfig | undefined {
  const mode = env.TOVARYN_DOCUMENTS?.trim() || "off";
  if (mode === "off") return undefined;
  if (mode !== "on") throw new DocumentsConfigError("TOVARYN_DOCUMENTS must be on or off.");
  if (!env.DATABASE_URL) throw new DocumentsConfigError("Documents need DATABASE_URL.");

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

  const keyText = secret("TOVARYN_DOCUMENT_KEYS_FILE");
  const connection = {
    endpoint: setting("TOVARYN_DOCUMENT_STORE_ENDPOINT"),
    bucket: setting("TOVARYN_DOCUMENT_STORE_BUCKET"),
    region: env.TOVARYN_DOCUMENT_STORE_REGION?.trim() || "us-east-1",
    accessKeyId: secret("TOVARYN_DOCUMENT_STORE_ACCESS_KEY_FILE"),
    secretAccessKey: secret("TOVARYN_DOCUMENT_STORE_SECRET_KEY_FILE"),
    allowHttp: env.TOVARYN_DOCUMENT_STORE_ALLOW_HTTP?.trim() === "true"
  };
  try {
    return { keys: parseMasterKeys(keyText), store: createStore(connection) };
  } catch (error) {
    throw new DocumentsConfigError(error instanceof Error ? error.message : "Invalid document settings.");
  }
}
