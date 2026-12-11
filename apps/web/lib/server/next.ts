// Next.js glue for lib/server/session.ts (issue #137). Server-only.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { BASE_PATH, webAuthConfigFromEnv } from "./session";
import type { CookieSpec, WebAuthConfig } from "./session";

let cached: WebAuthConfig | null = null;

/** Parsed once per process; a configuration error fails every auth route closed. */
export function webAuthConfig(): WebAuthConfig {
  if (cached === null) cached = webAuthConfigFromEnv(process.env);
  return cached;
}

export function reader(req: NextRequest): (_name: string) => string | undefined {
  return (name) => req.cookies.get(name)?.value;
}

export function withCookies<T extends NextResponse>(res: T, specs: readonly CookieSpec[]): T {
  for (const { name, value, ...options } of specs) res.cookies.set(name, value, options);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/** Absolute URL on this app's public origin (the request host is internal behind Caddy). */
export function appUrl(config: WebAuthConfig, path: string): string {
  return `${config.publicOrigin}${BASE_PATH}${path}`;
}

export function misconfigured(): NextResponse {
  // The reason goes to the server log only; the browser gets a generic error.
  return NextResponse.json({ error: { code: "WEB_AUTH_MISCONFIGURED", message: "Sign-in is not available." } }, { status: 500 });
}

export function configOrNull(): WebAuthConfig | null {
  try {
    return webAuthConfig();
  } catch (error) {
    process.stderr.write(`web auth configuration error: ${(error as Error).message}\n`);
    return null;
  }
}
