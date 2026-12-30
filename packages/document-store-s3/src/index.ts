// DocumentStore over the S3 protocol (W4.1, ADR-0009).
//
// Works with any service that speaks S3 with path-style addresses and honours
// `If-None-Match: *` on put. Files arrive already encrypted. There is no delete.

import { createHash } from "node:crypto";

import type { DocumentStore, DocumentStoreError, DocumentStoreErrorType } from "@tovaryn/contracts";

import { encodeSegment, signRequest } from "./sign.js";

export { signRequest } from "./sign.js";

export interface S3DocumentStoreConfig {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  timeoutMs?: number;
  /** For a private container network only. Loopback never needs it. */
  allowHttp?: boolean;
}

export class S3DocumentStoreError extends Error implements DocumentStoreError {
  override readonly name = "DocumentStoreError";
  readonly type: DocumentStoreErrorType;

  constructor(type: DocumentStoreErrorType, message: string) {
    super(message);
    this.type = type;
  }
}

const LOOPBACK = new Set(["127.0.0.1", "[::1]", "localhost"]);
const KEY = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/;
const PREFIX = /^([A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$/;
const SMALL_BODY = 1024 * 1024;

export function validateS3Config(config: S3DocumentStoreConfig): URL {
  let url: URL;
  try {
    url = new URL(config.endpoint);
  } catch {
    throw new Error("The document storage endpoint is not a valid address.");
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("The document storage endpoint must be a plain address with no path or credentials.");
  }
  const plainAllowed = config.allowHttp === true || LOOPBACK.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && plainAllowed)) {
    throw new Error("The document storage endpoint must use HTTPS.");
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(config.bucket)) throw new Error("Invalid document storage bucket.");
  if (!/^[a-z0-9-]{1,64}$/.test(config.region)) throw new Error("Invalid document storage region.");
  if (!/^[\x21-\x7e]+$/.test(config.accessKeyId) || !/^[\x21-\x7e]+$/.test(config.secretAccessKey)) {
    throw new Error("Invalid document storage credential.");
  }
  const timeout = config.timeoutMs ?? 10_000;
  if (!Number.isSafeInteger(timeout) || timeout < 100 || timeout > 60_000) {
    throw new Error("Invalid document storage timeout.");
  }
  return url;
}

async function readBounded(response: Response, maxBytes: number): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = 0;
  if (response.body !== null) {
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.byteLength;
      if (size > maxBytes) throw new S3DocumentStoreError("invalid_response", "Document storage sent more than expected.");
      parts.push(part);
    }
  }
  return Buffer.concat(parts, size);
}

const decodeXml = (text: string): string =>
  text.replace(/&(lt|gt|quot|apos|amp);/g, (_m, name: string) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[name] as string);

function xmlValues(xml: string, tag: string): string[] {
  return [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, "g"))].map((match) => decodeXml(match[1] as string));
}

export function createS3DocumentStore(
  config: S3DocumentStoreConfig,
  fetchImpl: typeof fetch = fetch
): DocumentStore {
  const endpoint = validateS3Config(config);
  const timeoutMs = config.timeoutMs ?? 10_000;

  async function request<T>(
    method: string,
    path: string,
    options: { query?: Record<string, string>; headers?: Record<string, string>; body?: Uint8Array },
    read: (_response: Response) => Promise<T>
  ): Promise<T> {
    const url = new URL(path, endpoint);
    // Set as text: searchParams would write a space as "+", which S3 signs differently.
    url.search = Object.entries(options.query ?? {})
      .map(([name, value]) => `${encodeSegment(name)}=${encodeSegment(value)}`)
      .join("&");
    const headers = signRequest({
      method,
      url,
      headers: options.headers ?? {},
      body: options.body ?? new Uint8Array(),
      region: config.region,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      now: new Date()
    });
    try {
      const response = await fetchImpl(url, {
        method,
        headers,
        body: options.body as BodyInit | undefined,
        redirect: "manual",
        // Covers the body as well as the first answer.
        signal: AbortSignal.timeout(timeoutMs)
      });
      return await read(response);
    } catch (error) {
      if (error instanceof S3DocumentStoreError) throw error;
      // The original may carry the address; it is not needed by the caller.
      throw new S3DocumentStoreError("unavailable", "Document storage did not answer.");
    }
  }

  async function refuse(response: Response): Promise<never> {
    const text = Buffer.from(await readBounded(response, SMALL_BODY)).toString("utf8");
    const code = xmlValues(text, "Code")[0] ?? "";
    if (response.status === 412 || response.status === 409) {
      throw new S3DocumentStoreError("exists", "A file is already stored under this key.");
    }
    if (response.status === 404 && code !== "NoSuchBucket") {
      throw new S3DocumentStoreError("not_found", "No file is stored under this key.");
    }
    if (response.status >= 500 || response.status === 429 || response.status === 408) {
      throw new S3DocumentStoreError("unavailable", `Document storage answered ${response.status}.`);
    }
    throw new S3DocumentStoreError("configuration", `Document storage refused the request (${response.status}).`);
  }

  function objectPath(key: string): string {
    if (!KEY.test(key) || key.length > 512) throw new Error("Invalid document storage key.");
    return `/${config.bucket}/${key}`;
  }

  return {
    async putOnce(key, bytes) {
      await request(
        "PUT",
        objectPath(key),
        {
          headers: {
            "content-type": "application/octet-stream",
            "if-none-match": "*",
            "x-amz-checksum-sha256": createHash("sha256").update(bytes).digest("base64")
          },
          body: bytes
        },
        async (response) => {
          if (response.status !== 200) await refuse(response);
          await response.body?.cancel();
        }
      );
    },

    async get(key, maxBytes) {
      return request("GET", objectPath(key), {}, async (response) =>
        response.status === 200 ? readBounded(response, maxBytes) : refuse(response)
      );
    },

    async head(key) {
      return request("HEAD", objectPath(key), {}, async (response) => {
        // HEAD has no body, so a missing bucket looks like a missing file here.
        if (response.status === 404) return null;
        if (response.status !== 200) return refuse(response);
        const sizeBytes = Number(response.headers.get("content-length") ?? "NaN");
        if (!Number.isSafeInteger(sizeBytes)) {
          throw new S3DocumentStoreError("invalid_response", "Document storage did not give a size.");
        }
        return { sizeBytes };
      });
    },

    async list(prefix, cursor) {
      if (!PREFIX.test(prefix)) throw new Error("Invalid document storage prefix.");
      const query: Record<string, string> = { "list-type": "2", prefix };
      if (cursor !== undefined) query["continuation-token"] = cursor;
      return request("GET", `/${config.bucket}`, { query }, async (response) => {
        if (response.status !== 200) return refuse(response);
        const xml = Buffer.from(await readBounded(response, 4 * SMALL_BODY)).toString("utf8");
        if (!xml.includes("<ListBucketResult")) {
          throw new S3DocumentStoreError("invalid_response", "Document storage sent an unreadable list.");
        }
        const more = xmlValues(xml, "IsTruncated")[0] === "true";
        const next = xmlValues(xml, "NextContinuationToken")[0];
        if (more && next === undefined) {
          throw new S3DocumentStoreError("invalid_response", "Document storage sent an incomplete list.");
        }
        return { keys: xmlValues(xml, "Key"), nextCursor: more ? (next as string) : null };
      });
    }
  };
}
