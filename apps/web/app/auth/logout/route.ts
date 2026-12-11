// Sign out (issue #137): revoke the refresh token, clear cookies, end the
// identity-provider session. POST only, same origin only.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { appUrl, configOrNull, misconfigured, reader, withCookies } from "@/lib/server/next";
import { clearedSessionCookies, endSessionUrl, REFRESH_COOKIE, revokeRefreshToken, sameOriginWrite, unseal } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest): Promise<NextResponse> {
  const config = configOrNull();
  if (config === null) return misconfigured();
  if (!sameOriginWrite(config, "POST", req.headers.get("origin"))) {
    return NextResponse.json({ error: { code: "CSRF_REJECTED", message: "Cross-origin request refused." } }, { status: 403 });
  }
  if (config.mode === "oidc") {
    const refresh = await unseal<{ t: string }>(reader(req)(REFRESH_COOKIE), config.sessionKey);
    if (refresh !== null) await revokeRefreshToken(config, refresh.t);
  }
  const target = config.mode === "oidc" ? endSessionUrl(config) : appUrl(config, "/login");
  return withCookies(NextResponse.redirect(target, 303), clearedSessionCookies(config));
}
