// Server-side OIDC session for the staff web app (issue #137, B08 web half).
//
// The browser never holds a token. Next.js route handlers run the
// authorization-code + PKCE flow against the `tovaryn-web` Keycloak client,
// keep the access and refresh tokens in two encrypted httpOnly cookies, and
// forward `/web/api/*` to the API with the bearer attached server-side.
//
// This module has no Next.js imports so it can be tested directly. It never
// logs a token, code, verifier or cookie value.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { createRemoteJWKSet, decodeJwt, EncryptJWT, jwtDecrypt, jwtVerify } from "jose";
import type { JWTVerifyGetKey } from "jose";

export const BASE_PATH = "/web";
export const ACCESS_COOKIE = "tovaryn_at";
export const REFRESH_COOKIE = "tovaryn_rt";
export const FLOW_COOKIE = "tovaryn_oidc_flow";
const FLOW_TTL_SECONDS = 600;
/** Refresh this long before the access token expires. */
const REFRESH_SKEW_SECONDS = 30;

export class WebAuthConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebAuthConfigError";
  }
}

export interface OidcConfig {
  mode: "oidc";
  /** Public issuer (browser-facing); also the expected `iss`. */
  issuer: string;
  /** Base for back-channel calls (token, certs), e.g. http://keycloak:8080/auth/realms/tovaryn. */
  internalBase: string;
  clientId: string;
  /** Browser origin of this app, e.g. https://localhost:18443. */
  publicOrigin: string;
  apiInternalUrl: string;
  sessionKey: Uint8Array;
  secureCookies: boolean;
}

export interface DevConfig {
  mode: "dev";
  publicOrigin: string;
  apiInternalUrl: string;
  sessionKey: Uint8Array;
  secureCookies: boolean;
}

export type WebAuthConfig = OidcConfig | DevConfig;

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim() ?? "";
  if (value === "") throw new WebAuthConfigError(`${name} is required.`);
  return value;
}

function absoluteUrl(name: string, raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new WebAuthConfigError(`${name} must be an absolute URL.`);
  }
  if (url.username !== "" || url.password !== "") throw new WebAuthConfigError(`${name} must not carry credentials.`);
  return raw.replace(/\/+$/, "");
}

/**
 * Default-deny, like the API: WEB_AUTH_MODE must be set, and `dev` is refused
 * when NODE_ENV=production.
 */
export function webAuthConfigFromEnv(env: NodeJS.ProcessEnv): WebAuthConfig {
  const mode = env.WEB_AUTH_MODE?.trim();
  const secret = required(env, "WEB_SESSION_SECRET");
  if (secret.length < 32) throw new WebAuthConfigError("WEB_SESSION_SECRET must be at least 32 characters.");
  // A fixed-length AES-256 key derived from the configured secret.
  const sessionKey = new Uint8Array(createHash("sha256").update(secret).digest());
  const publicOrigin = absoluteUrl("WEB_PUBLIC_ORIGIN", required(env, "WEB_PUBLIC_ORIGIN"));
  const apiInternalUrl = absoluteUrl("API_INTERNAL_URL", required(env, "API_INTERNAL_URL"));
  const secureCookies = publicOrigin.startsWith("https://");

  if (mode === "dev") {
    if (env.NODE_ENV === "production") {
      throw new WebAuthConfigError("WEB_AUTH_MODE=dev is refused when NODE_ENV=production.");
    }
    return { mode: "dev", publicOrigin, apiInternalUrl, sessionKey, secureCookies };
  }
  if (mode !== "oidc") {
    throw new WebAuthConfigError("WEB_AUTH_MODE must be oidc (or dev outside production).");
  }
  if (env.NODE_ENV === "production" && !secureCookies) {
    throw new WebAuthConfigError("WEB_PUBLIC_ORIGIN must be https in production.");
  }
  return {
    mode: "oidc",
    issuer: absoluteUrl("OIDC_ISSUER", required(env, "OIDC_ISSUER")),
    internalBase: absoluteUrl("OIDC_INTERNAL_BASE", env.OIDC_INTERNAL_BASE?.trim() || required(env, "OIDC_ISSUER")),
    clientId: required(env, "OIDC_CLIENT_ID"),
    publicOrigin,
    apiInternalUrl,
    sessionKey,
    secureCookies
  };
}

export function redirectUri(config: WebAuthConfig): string {
  return `${config.publicOrigin}${BASE_PATH}/auth/callback`;
}

// ── PKCE login flow ─────────────────────────────────────────────────────────

const b64url = (bytes: Buffer): string => bytes.toString("base64url");

export interface LoginFlow {
  state: string;
  nonce: string;
  verifier: string;
  /** Path under BASE_PATH to return to after login. */
  returnTo: string;
}

/** Only same-app relative paths; anything else returns to the home page. */
export function safeReturnTo(value: string | null | undefined): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  if (/[\r\n]/.test(value) || value.length > 512) return "/";
  return value;
}

export function newLoginFlow(returnTo: string | null | undefined): LoginFlow {
  return {
    state: b64url(randomBytes(32)),
    nonce: b64url(randomBytes(32)),
    verifier: b64url(randomBytes(48)),
    returnTo: safeReturnTo(returnTo)
  };
}

export function authorizeUrl(config: OidcConfig, flow: LoginFlow): string {
  const challenge = b64url(createHash("sha256").update(flow.verifier).digest());
  const url = new URL(`${config.issuer}/protocol/openid-connect/auth`);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    redirect_uri: redirectUri(config),
    scope: "openid",
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: challenge,
    code_challenge_method: "S256"
  }).toString();
  return url.toString();
}

export function endSessionUrl(config: OidcConfig): string {
  const url = new URL(`${config.issuer}/protocol/openid-connect/logout`);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    post_logout_redirect_uri: `${config.publicOrigin}${BASE_PATH}/login`
  }).toString();
  return url.toString();
}

export function statesMatch(expected: string, received: string | null): boolean {
  if (received === null) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ── Encrypted cookies ───────────────────────────────────────────────────────

export async function seal(payload: Record<string, unknown>, key: Uint8Array, ttlSeconds: number): Promise<string> {
  return new EncryptJWT(payload)
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuedAt()
    .setExpirationTime(`${Math.max(1, Math.floor(ttlSeconds))}s`)
    .encrypt(key);
}

/** Returns null for anything missing, tampered, foreign or expired. */
export async function unseal<T>(value: string | undefined, key: Uint8Array): Promise<T | null> {
  if (value === undefined || value === "") return null;
  try {
    const { payload } = await jwtDecrypt(value, key, { keyManagementAlgorithms: ["dir"], contentEncryptionAlgorithms: ["A256GCM"] });
    return payload as T;
  } catch {
    return null;
  }
}

export interface CookieSpec {
  name: string;
  value: string;
  maxAge: number;
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: string;
}

export function cookie(config: WebAuthConfig, name: string, value: string, maxAge: number): CookieSpec {
  // Lax: the callback is a top-level navigation from the identity provider.
  return { name, value, maxAge, httpOnly: true, secure: config.secureCookies, sameSite: "lax", path: BASE_PATH };
}

export async function flowCookie(config: WebAuthConfig, flow: LoginFlow): Promise<CookieSpec> {
  return cookie(config, FLOW_COOKIE, await seal({ ...flow }, config.sessionKey, FLOW_TTL_SECONDS), FLOW_TTL_SECONDS);
}

// ── Tokens and session ──────────────────────────────────────────────────────

export interface TokenSet {
  accessToken: string;
  refreshToken: string | null;
  /** Epoch seconds. */
  accessExpiresAt: number;
  refreshExpiresAt: number | null;
}

export interface SessionView {
  authenticated: true;
  subject: string;
  username: string | null;
  tenantId: string | null;
  roles: string[];
  expiresAt: number;
}

export type FetchLike = (_input: string, _init?: RequestInit) => Promise<Response>;

const keySets = new Map<string, JWTVerifyGetKey>();
function keySetFor(config: OidcConfig): JWTVerifyGetKey {
  const url = `${config.internalBase}/protocol/openid-connect/certs`;
  let set = keySets.get(url);
  if (set === undefined) {
    set = createRemoteJWKSet(new URL(url));
    keySets.set(url, set);
  }
  return set;
}

export class TokenEndpointError extends Error {
  constructor(readonly status: number, readonly oauthError: string) {
    super(`Token endpoint refused the request (${status} ${oauthError}).`);
    this.name = "TokenEndpointError";
  }
}

async function tokenRequest(config: OidcConfig, body: URLSearchParams, fetchImpl: FetchLike): Promise<Record<string, unknown>> {
  const res = await fetchImpl(`${config.internalBase}/protocol/openid-connect/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(10_000)
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const code = typeof json.error === "string" && /^[a-z_]{1,64}$/.test(json.error) ? json.error : "unknown";
    throw new TokenEndpointError(res.status, code);
  }
  return json;
}

function toTokenSet(json: Record<string, unknown>, now: number): TokenSet {
  const accessToken = json.access_token;
  if (typeof accessToken !== "string" || accessToken === "") throw new TokenEndpointError(502, "no_access_token");
  const expiresIn = typeof json.expires_in === "number" ? json.expires_in : 60;
  const refreshToken = typeof json.refresh_token === "string" && json.refresh_token !== "" ? json.refresh_token : null;
  const refreshIn = typeof json.refresh_expires_in === "number" && json.refresh_expires_in > 0 ? json.refresh_expires_in : null;
  return {
    accessToken,
    refreshToken,
    accessExpiresAt: now + expiresIn,
    refreshExpiresAt: refreshToken !== null && refreshIn !== null ? now + refreshIn : null
  };
}

/**
 * Exchange the authorization code (PKCE) and verify the ID token: signature,
 * issuer, audience and the nonce bound to this browser's login flow.
 */
export async function exchangeCode(
  config: OidcConfig,
  flow: LoginFlow,
  code: string,
  options: { fetchImpl?: FetchLike; getKey?: JWTVerifyGetKey; now?: number } = {}
): Promise<TokenSet> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const json = await tokenRequest(
    config,
    new URLSearchParams({
      grant_type: "authorization_code",
      client_id: config.clientId,
      code,
      redirect_uri: redirectUri(config),
      code_verifier: flow.verifier
    }),
    fetchImpl
  );
  const idToken = json.id_token;
  if (typeof idToken !== "string") throw new TokenEndpointError(502, "no_id_token");
  const { payload } = await jwtVerify(idToken, options.getKey ?? keySetFor(config), {
    issuer: config.issuer,
    audience: config.clientId,
    algorithms: ["RS256", "ES256"],
    clockTolerance: 5
  });
  if (payload.nonce !== flow.nonce) throw new TokenEndpointError(400, "nonce_mismatch");
  return toTokenSet(json, now);
}

export async function refreshTokens(config: OidcConfig, refreshToken: string, fetchImpl: FetchLike = fetch): Promise<TokenSet> {
  const json = await tokenRequest(
    config,
    new URLSearchParams({ grant_type: "refresh_token", client_id: config.clientId, refresh_token: refreshToken }),
    fetchImpl
  );
  return toTokenSet(json, Math.floor(Date.now() / 1000));
}

export async function revokeRefreshToken(config: OidcConfig, refreshToken: string, fetchImpl: FetchLike = fetch): Promise<void> {
  try {
    await fetchImpl(`${config.internalBase}/protocol/openid-connect/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: config.clientId, token: refreshToken, token_type_hint: "refresh_token" }),
      redirect: "error",
      signal: AbortSignal.timeout(5_000)
    });
  } catch {
    // Best effort: the cookies are cleared regardless.
  }
}

/** Session cookies for a token set. The refresh cookie outlives the access token. */
export async function sessionCookies(config: WebAuthConfig, tokens: TokenSet, now = Math.floor(Date.now() / 1000)): Promise<CookieSpec[]> {
  const accessTtl = Math.max(1, tokens.accessExpiresAt - now);
  const cookies = [
    cookie(config, ACCESS_COOKIE, await seal({ t: tokens.accessToken, e: tokens.accessExpiresAt }, config.sessionKey, accessTtl), accessTtl)
  ];
  if (tokens.refreshToken !== null) {
    const refreshTtl = Math.max(1, (tokens.refreshExpiresAt ?? now + 1800) - now);
    cookies.push(cookie(config, REFRESH_COOKIE, await seal({ t: tokens.refreshToken }, config.sessionKey, refreshTtl), refreshTtl));
  }
  return cookies;
}

export function clearedSessionCookies(config: WebAuthConfig): CookieSpec[] {
  return [ACCESS_COOKIE, REFRESH_COOKIE, FLOW_COOKIE].map((name) => cookie(config, name, "", 0));
}

/** What the browser may know about its session: claims, never the token. */
export function sessionView(accessToken: string, expiresAt: number): SessionView {
  const claims = decodeJwt(accessToken);
  const roles = Array.isArray(claims.roles) ? claims.roles.filter((r): r is string => typeof r === "string") : [];
  return {
    authenticated: true,
    subject: typeof claims.sub === "string" ? claims.sub : "",
    username: typeof claims.preferred_username === "string" ? claims.preferred_username : null,
    tenantId: typeof claims.tenant_id === "string" ? claims.tenant_id : null,
    roles,
    expiresAt
  };
}

// Concurrent proxied requests from one page must not race a rotating refresh
// token (Keycloak revokes the session on reuse). In-flight refreshes are
// shared per refresh token within this process.
const inFlight = new Map<string, Promise<TokenSet>>();

export interface ResolvedSession {
  accessToken: string;
  accessExpiresAt: number;
  /** Cookies to set when the tokens were refreshed. */
  setCookies: CookieSpec[];
}

export async function resolveSession(
  config: WebAuthConfig,
  read: (_name: string) => string | undefined,
  options: { fetchImpl?: FetchLike; now?: number } = {}
): Promise<ResolvedSession | null> {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const access = await unseal<{ t: string; e: number }>(read(ACCESS_COOKIE), config.sessionKey);
  if (access !== null && access.e - REFRESH_SKEW_SECONDS > now) {
    return { accessToken: access.t, accessExpiresAt: access.e, setCookies: [] };
  }
  if (config.mode !== "oidc") return access === null ? null : { accessToken: access.t, accessExpiresAt: access.e, setCookies: [] };

  const refresh = await unseal<{ t: string }>(read(REFRESH_COOKIE), config.sessionKey);
  if (refresh === null) return null;
  let pending = inFlight.get(refresh.t);
  if (pending === undefined) {
    pending = refreshTokens(config, refresh.t, options.fetchImpl);
    inFlight.set(refresh.t, pending);
    pending.finally(() => setTimeout(() => inFlight.delete(refresh.t), 5_000)).catch(() => {});
  }
  try {
    const tokens = await pending;
    return { accessToken: tokens.accessToken, accessExpiresAt: tokens.accessExpiresAt, setCookies: await sessionCookies(config, tokens, now) };
  } catch {
    return null;
  }
}

// ── Dev mode (outside production only) ──────────────────────────────────────

export const DEV_USERS = { maker: "dev-token-maker", checker: "dev-token-checker" } as const;

export async function devSessionCookies(config: DevConfig, who: string | null): Promise<CookieSpec[] | null> {
  const token = who === "checker" ? DEV_USERS.checker : who === "maker" ? DEV_USERS.maker : null;
  if (token === null) return null;
  const expiresAt = Math.floor(Date.now() / 1000) + 8 * 3600;
  return [cookie(config, ACCESS_COOKIE, await seal({ t: token, e: expiresAt }, config.sessionKey, 8 * 3600), 8 * 3600)];
}

export function devSessionView(token: string, expiresAt: number): SessionView {
  return {
    authenticated: true,
    // The same ids the API dev verifier uses, so "assign to me" is consistent.
    subject: token === DEV_USERS.checker ? "dev-staff-checker" : "dev-staff-maker",
    username: token === DEV_USERS.checker ? "dev checker" : "dev maker",
    tenantId: "11111111-1111-1111-1111-111111111111",
    roles: [],
    expiresAt
  };
}

// ── Proxy rules ─────────────────────────────────────────────────────────────

/** Request headers forwarded to the API; everything else (cookies included) is dropped. */
export const FORWARDED_REQUEST_HEADERS = ["accept", "content-type", "idempotency-key", "if-match", "x-correlation-id"] as const;
export const FORWARDED_RESPONSE_HEADERS = ["content-type", "etag", "location", "x-correlation-id", "x-request-id", "retry-after"] as const;

/** A download may also name its file, and keeps the API's rules for handling it. */
export const FORWARDED_DOWNLOAD_HEADERS = [
  "content-disposition", "content-length", "content-security-policy", "cross-origin-resource-policy", "x-content-type-options"
] as const;

export const MAX_BODY_BYTES = 64 * 1024;
/** The API's own limit for one document. */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

const DOCUMENT_CONTENT = /^\/api\/v1\/tenants\/[^/]+\/documents\/[^/]+\/versions\/[^/]+\/content$/;

/** Sending or fetching one document's file: the only calls that carry more than a form. */
export function documentTransfer(method: string, apiPath: string): "upload" | "download" | null {
  if (!DOCUMENT_CONTENT.test(apiPath)) return null;
  return method === "PUT" ? "upload" : method === "GET" ? "download" : null;
}

/** The whole body, or why not: over the limit, or too slow or cut off. */
export async function readBody(
  req: Pick<Request, "headers" | "body">, max: number, deadlineMs = 120_000
): Promise<Uint8Array<ArrayBuffer> | "too_large" | "incomplete"> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return "too_large";
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (req.body !== null) {
    const reader = req.body.getReader();
    let late = false;
    const deadline = setTimeout(() => {
      late = true;
      reader.cancel().catch(() => {});
    }, deadlineMs);
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > max) {
          reader.cancel().catch(() => {});
          return "too_large";
        }
        chunks.push(value);
      }
    } catch {
      return "incomplete";
    } finally {
      clearTimeout(deadline);
    }
    if (late) return "incomplete";
  }
  const whole = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.byteLength;
  }
  return whole;
}

/**
 * CSRF: a state-changing call must come from this app's own origin. Browsers
 * send Origin on cross-origin and same-origin POST/PUT/PATCH/DELETE fetches.
 */
export function sameOriginWrite(config: WebAuthConfig, method: string, origin: string | null): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) return true;
  return origin !== null && origin === config.publicOrigin;
}

/** Only API v1 paths, with no traversal. */
export function apiPathFrom(segments: readonly string[]): string | null {
  if (segments.length < 2 || segments[0] !== "v1") return null;
  if (segments.some((s) => s === "" || s === "." || s === ".." || /[\\/?#]/.test(s))) return null;
  return `/api/${segments.map(encodeURIComponent).join("/")}`;
}
