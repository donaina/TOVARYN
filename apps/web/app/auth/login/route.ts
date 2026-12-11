// Start sign-in (issue #137): authorization code + PKCE against Keycloak.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { appUrl, configOrNull, misconfigured, withCookies } from "@/lib/server/next";
import { authorizeUrl, devSessionCookies, flowCookie, newLoginFlow, safeReturnTo } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const config = configOrNull();
  if (config === null) return misconfigured();
  const returnTo = safeReturnTo(req.nextUrl.searchParams.get("returnTo"));

  if (config.mode === "dev") {
    const cookies = await devSessionCookies(config, req.nextUrl.searchParams.get("as"));
    if (cookies === null) return NextResponse.redirect(appUrl(config, "/login"), 303);
    return withCookies(NextResponse.redirect(appUrl(config, returnTo), 303), cookies);
  }

  const flow = newLoginFlow(returnTo);
  return withCookies(NextResponse.redirect(authorizeUrl(config, flow), 303), [await flowCookie(config, flow)]);
}
