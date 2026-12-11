// Who is signed in (issue #137). Returns claims for display, never a token.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { configOrNull, misconfigured, reader, withCookies } from "@/lib/server/next";
import { devSessionView, resolveSession, sessionView } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const config = configOrNull();
  if (config === null) return misconfigured();
  const session = await resolveSession(config, reader(req));
  if (session === null) {
    return withCookies(NextResponse.json({ authenticated: false, mode: config.mode }, { status: 401 }), []);
  }
  const view = config.mode === "dev" ? devSessionView(session.accessToken, session.accessExpiresAt) : sessionView(session.accessToken, session.accessExpiresAt);
  return withCookies(NextResponse.json({ ...view, mode: config.mode }), session.setCookies);
}
