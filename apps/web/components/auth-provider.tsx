// Client auth provider (issue #137).
//
// Reads the server-side session (claims only) and exposes login/logout. The
// session is re-read every minute so the server can refresh tokens and the UI
// notices an ended session.

"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { getMe } from "../lib/api";
import { fetchSession, startLogin, submitLogout } from "../lib/auth";
import type { SessionInfo } from "../lib/auth";

interface AuthContextValue {
  loading: boolean;
  isAuthenticated: boolean;
  mode: "oidc" | "dev";
  /** Institution from the signed-in session. Never null while signed in. */
  tenantId: string | null;
  /** The signed-in person's id, as the API records makers and assignees. */
  subject: string | null;
  username: string | null;
  roles: string[];
  /**
   * May this person do it? Decides what is offered, never what is allowed: the
   * API checks every call. False until known; true when it could not be read, so
   * a failed check never hides someone's work.
   */
  can: (_permission: string) => boolean;
  login: (_returnTo?: string, _devUser?: "maker" | "checker") => void;
  logout: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionInfo | null>(null);

  const refresh = useCallback(async () => {
    setSession(await fetchSession());
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const subject = session?.authenticated ? (session.subject ?? null) : null;
  const [allowed, setAllowed] = useState<{ subject: string; permissions: readonly string[] | null } | null>(null);
  useEffect(() => {
    if (subject === null) return;
    let current = true;
    getMe().then(
      (me) => { if (current) setAllowed({ subject, permissions: me.permissions }); },
      () => { if (current) setAllowed({ subject, permissions: null }); }
    );
    return () => { current = false; };
  }, [subject]);
  const can = useCallback(
    (permission: string) => allowed !== null && allowed.subject === subject && (allowed.permissions?.includes(permission) ?? true),
    [allowed, subject]
  );

  const value: AuthContextValue = {
    loading: session === null,
    isAuthenticated: session?.authenticated === true,
    mode: session?.mode ?? "oidc",
    tenantId: session?.tenantId ?? null,
    subject: session?.subject ?? null,
    username: session?.username ?? null,
    roles: session?.roles ?? [],
    can,
    login: startLogin,
    logout: submitLogout,
    refresh
  };

  // Pages redirect to /login when not authenticated, so nothing renders until
  // the first session check has answered. A signed-in account with no
  // institution stops here: every page needs one, and none may be assumed.
  let content = children;
  if (session === null) {
    content = <p className="page muted">Loading…</p>;
  } else if (value.isAuthenticated && value.tenantId === null) {
    content = (
      <main className="page narrow">
        <h1>No institution on this account</h1>
        <p style={{ margin: "12px 0 24px" }}>
          Your sign-in worked, but this account is not linked to an institution. Ask an administrator to fix it.
        </p>
        <button type="button" className="btn" onClick={submitLogout}>Sign out</button>
      </main>
    );
  }
  return <AuthContext.Provider value={value}>{content}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (ctx === null) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return ctx;
}
