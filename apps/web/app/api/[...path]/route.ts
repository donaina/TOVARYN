// Same-origin API proxy (issue #137). The browser calls /web/api/v1/...; this
// handler attaches the session's bearer token server-side and forwards to the
// TOVARYN API over the private network. Only API v1 paths and an allow-list
// of headers pass; cookies never reach the API. Only a document's own file may be
// larger than a form, or come back as a download (issue #197).

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { configOrNull, misconfigured, reader, withCookies } from "@/lib/server/next";
import {
  apiPathFrom,
  documentTransfer,
  FORWARDED_DOWNLOAD_HEADERS,
  FORWARDED_REQUEST_HEADERS,
  FORWARDED_RESPONSE_HEADERS,
  MAX_BODY_BYTES,
  MAX_DOCUMENT_BYTES,
  readBody,
  resolveSession,
  sameOriginWrite
} from "@/lib/server/session";

export const dynamic = "force-dynamic";

/** An upload is held in memory until the API has it, so only a few at once. */
const UPLOADS_AT_ONCE = 4;
let uploading = 0;

function envelope(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, category: status === 401 ? "authentication" : "authorization", message, correlation_id: null, details: [] } }, { status });
}

async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }): Promise<NextResponse> {
  const config = configOrNull();
  if (config === null) return misconfigured();
  if (!sameOriginWrite(config, req.method, req.headers.get("origin"))) {
    return envelope(403, "CSRF_REJECTED", "Cross-origin request refused.");
  }
  const apiPath = apiPathFrom((await ctx.params).path);
  if (apiPath === null) return envelope(404, "NOT_FOUND", "Unknown API path.");

  const session = await resolveSession(config, reader(req));
  if (session === null) return envelope(401, "UNAUTHENTICATED", "Sign in again.");

  const headers = new Headers({ Authorization: `Bearer ${session.accessToken}` });
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = req.headers.get(name);
    if (value !== null) headers.set(name, value);
  }

  const transfer = documentTransfer(req.method, apiPath);
  const call = async (body?: Uint8Array<ArrayBuffer>): Promise<Response | null> => {
    try {
      return await fetch(`${config.apiInternalUrl}${apiPath}${req.nextUrl.search}`, {
        method: req.method,
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(transfer === null ? 30_000 : 120_000)
      });
    } catch {
      return null;
    }
  };

  let upstream: Response | null;
  if (["GET", "HEAD"].includes(req.method)) {
    upstream = await call();
  } else {
    if (transfer === "upload" && uploading >= UPLOADS_AT_ONCE) {
      const busy = envelope(429, "RATE_LIMITED", "Several files are being uploaded right now. Try again in a few seconds.");
      busy.headers.set("Retry-After", "5");
      return withCookies(busy, session.setCookies);
    }
    if (transfer === "upload") uploading += 1;
    try {
      const body = await readBody(req, transfer === "upload" ? MAX_DOCUMENT_BYTES : MAX_BODY_BYTES);
      if (body === "incomplete") {
        return withCookies(envelope(408, "REQUEST_TIMEOUT", "Not everything arrived. Send it again."), session.setCookies);
      }
      if (body === "too_large") {
        return withCookies(envelope(413, "PAYLOAD_TOO_LARGE", transfer === "upload" ? "The file is larger than 10 MB." : "Request body too large."), session.setCookies);
      }
      upstream = await call(body);
    } finally {
      if (transfer === "upload") uploading -= 1;
    }
  }
  if (upstream === null) {
    return withCookies(
      NextResponse.json({ error: { code: "API_UNAVAILABLE", category: "dependency", message: "The API is unavailable.", correlation_id: null, details: [] } }, { status: 502 }),
      session.setCookies
    );
  }

  // A file is passed on as it arrives instead of being held here.
  const file = transfer === "download" && upstream.status === 200;
  const out = new NextResponse(upstream.status === 204 ? null : file ? upstream.body : await upstream.arrayBuffer(), { status: upstream.status });
  for (const name of file ? [...FORWARDED_RESPONSE_HEADERS, ...FORWARDED_DOWNLOAD_HEADERS] : FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) out.headers.set(name, value);
  }
  return withCookies(out, session.setCookies);
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE };
