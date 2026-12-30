// AWS Signature Version 4 for S3, with a signed payload hash.
//
// Only what four small requests need, so the platform carries no cloud SDK.
// Checked against the worked examples AWS publishes (tests/api/document-store-s3.test.mjs).

import { createHash, createHmac } from "node:crypto";

export interface SigningInput {
  method: string;
  url: URL;
  /** Lowercase names. `host`, `x-amz-date` and `x-amz-content-sha256` are added. */
  headers: Record<string, string>;
  body: Uint8Array;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  now: Date;
}

const hmac = (key: string | Buffer, text: string): Buffer => createHmac("sha256", key).update(text, "utf8").digest();
const sha256Hex = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex");

/** RFC 3986: encodeURIComponent leaves these five alone and AWS does not. */
export const encodeSegment = (value: string): string =>
  encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Returns every header to send, `authorization` included and `host` left out. */
export function signRequest(input: SigningInput): Record<string, string> {
  const timestamp = input.now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const date = timestamp.slice(0, 8);
  const payloadHash = sha256Hex(input.body);

  const headers: Record<string, string> = {
    ...input.headers,
    host: input.url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": timestamp
  };
  const names = Object.keys(headers).sort();
  const signedHeaders = names.join(";");
  const query = [...input.url.searchParams.entries()]
    .map(([name, value]) => `${encodeSegment(name)}=${encodeSegment(value)}`)
    .sort()
    .join("&");

  const canonical = [
    input.method,
    input.url.pathname,
    query,
    ...names.map((name) => `${name}:${(headers[name] as string).trim().replace(/ +/g, " ")}`),
    "",
    signedHeaders,
    payloadHash
  ].join("\n");

  const scope = `${date}/${input.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", timestamp, scope, sha256Hex(canonical)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${input.secretAccessKey}`, date), input.region), "s3"), "aws4_request");
  const signature = createHmac("sha256", key).update(toSign, "utf8").digest("hex");

  // fetch sets Host itself, from the same URL.
  delete headers.host;
  return {
    ...headers,
    authorization:
      `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope},` +
      `SignedHeaders=${signedHeaders},Signature=${signature}`
  };
}
