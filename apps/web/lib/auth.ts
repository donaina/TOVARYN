// Client-side auth helpers for the staff web app (ticket B11).
//
// B08b (Keycloak realm and OIDC session) is blocked on a running identity
// provider, so this slice uses a dev/mock login: the user presents a bearer
// token, which is held in memory and sent to the API as an Authorization
// header. The real verifier lands in B08b. This must not be used in production.

export const TOKEN_STORAGE_KEY = "tovaryn_dev_token";
export const TENANT_STORAGE_KEY = "tovaryn_dev_tenant";

export interface DevPrincipal {
  subject: string;
  tenantId: string;
  permissions: string[];
}

/** Read the stored dev token, or null if none. */
export function getDevToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
    return raw === null ? null : raw;
  } catch {
    return null;
  }
}

/** Store the dev token in sessionStorage. */
export function setDevToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Storage unavailable; token lives in memory only for this session.
  }
}

/** Clear the stored dev token. */
export function clearDevToken(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore.
  }
}

/** Read the stored dev tenant id, or null. */
export function getDevTenantId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(TENANT_STORAGE_KEY);
    return raw === null ? null : raw;
  } catch {
    return null;
  }
}

/** Store the dev tenant id. */
export function setDevTenantId(tenantId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(TENANT_STORAGE_KEY, tenantId);
  } catch {
    // Ignore.
  }
}
