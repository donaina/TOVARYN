// Client-side session helpers for the staff web app (issue #137).
//
// The browser holds no token. Sign-in, the session cookies and the bearer
// token live on the Next.js server (lib/server/session.ts); the browser only
// learns who is signed in from /web/auth/session.

export const BASE_PATH = "/web";

export interface SessionInfo {
  authenticated: boolean;
  mode: "oidc" | "dev";
  subject?: string;
  username?: string | null;
  tenantId?: string | null;
  roles?: string[];
  expiresAt?: number;
}

export async function fetchSession(): Promise<SessionInfo> {
  try {
    const res = await fetch(`${BASE_PATH}/auth/session`, { credentials: "same-origin", cache: "no-store" });
    const body = (await res.json()) as SessionInfo;
    return { ...body, authenticated: res.ok && body.authenticated === true };
  } catch {
    return { authenticated: false, mode: "oidc" };
  }
}

/** Full-page navigation: the login route redirects to the identity provider. */
export function startLogin(returnTo?: string, devUser?: "maker" | "checker"): void {
  const params = new URLSearchParams();
  if (returnTo) params.set("returnTo", returnTo);
  if (devUser) params.set("as", devUser);
  const query = params.toString();
  window.location.assign(`${BASE_PATH}/auth/login${query ? `?${query}` : ""}`);
}

/** Logout is a same-origin POST (CSRF-checked server-side), submitted as a form. */
export function submitLogout(): void {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = `${BASE_PATH}/auth/logout`;
  document.body.appendChild(form);
  form.submit();
}
