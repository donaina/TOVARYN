// Same-origin API proxy (issue #137). The browser calls /web/api/v1/...; this
// handler attaches the session's bearer token server-side and forwards to the
// TOVARYN API over the private network. Only API v1 paths and an allow-list
// of headers pass; cookies never reach the API.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { configOrNull, misconfigured, reader, withCookies } from "@/lib/server/next";
import {
  apiPathFrom,
  FORWARDED_REQUEST_HEADERS,
  FORWARDED_RESPONSE_HEADERS,
  resolveSession,
  sameOriginWrite
} from "@/lib/server/session";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024;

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

  let body: ArrayBuffer | undefined;
  if (!["GET", "HEAD"].includes(req.method)) {
    body = await req.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) return envelope(413, "PAYLOAD_TOO_LARGE", "Request body too large.");
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${config.apiInternalUrl}${apiPath}${req.nextUrl.search}`, {
      method: req.method,
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(30_000)
    });
  } catch {
    return NextResponse.json({ error: { code: "API_UNAVAILABLE", category: "dependency", message: "The API is unavailable.", correlation_id: null, details: [] } }, { status: 502 });
  }

  const out = new NextResponse(upstream.status === 204 ? null : await upstream.arrayBuffer(), { status: upstream.status });
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) out.headers.set(name, value);
  }
  return withCookies(out, session.setCookies);
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE };
