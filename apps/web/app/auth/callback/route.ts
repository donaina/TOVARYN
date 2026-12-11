// Finish sign-in (issue #137): check state, exchange the code with the PKCE
// verifier, verify the ID token nonce, then store the session cookies.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { appUrl, configOrNull, misconfigured, reader, withCookies } from "@/lib/server/next";
import { cookie, exchangeCode, FLOW_COOKIE, sessionCookies, statesMatch, TokenEndpointError, unseal } from "@/lib/server/session";
import type { LoginFlow } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const config = configOrNull();
  if (config === null || config.mode !== "oidc") return misconfigured();
  const clearFlow = cookie(config, FLOW_COOKIE, "", 0);
  const fail = (reason: string) =>
    withCookies(NextResponse.redirect(appUrl(config, `/login?error=${encodeURIComponent(reason)}`), 303), [clearFlow]);

  const flow = await unseal<LoginFlow>(reader(req)(FLOW_COOKIE), config.sessionKey);
  const params = req.nextUrl.searchParams;
  if (flow === null) return fail("expired");
  if (!statesMatch(flow.state, params.get("state"))) return fail("state");
  if (params.get("error") !== null) return fail("denied");
  const code = params.get("code");
  if (code === null || code === "" || code.length > 4096) return fail("code");

  try {
    const tokens = await exchangeCode(config, flow, code);
    return withCookies(NextResponse.redirect(appUrl(config, flow.returnTo), 303), [clearFlow, ...(await sessionCookies(config, tokens))]);
  } catch (error) {
    const reason = error instanceof TokenEndpointError ? error.oauthError : "verification";
    process.stderr.write(`web sign-in failed: ${reason}\n`);
    return fail("signin");
  }
}
