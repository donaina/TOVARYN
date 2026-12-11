// Client auth provider (issue #137).
//
// Reads the server-side session (claims only) and exposes login/logout. The
// session is re-read every minute so the server can refresh tokens and the UI
// notices an ended session.

"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { fetchSession, startLogin, submitLogout } from "../lib/auth";
import type { SessionInfo } from "../lib/auth";

interface AuthContextValue {
  loading: boolean;
  isAuthenticated: boolean;
  mode: "oidc" | "dev";
  tenantId: string | null;
  username: string | null;
  roles: string[];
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

  const value: AuthContextValue = {
    loading: session === null,
    isAuthenticated: session?.authenticated === true,
    mode: session?.mode ?? "oidc",
    tenantId: session?.tenantId ?? null,
    username: session?.username ?? null,
    roles: session?.roles ?? [],
    login: startLogin,
    logout: submitLogout,
    refresh
  };

  // Pages redirect to /login when not authenticated, so nothing renders until
  // the first session check has answered.
  return (
    <AuthContext.Provider value={value}>
      {session === null ? <p style={{ color: "#6b7280" }}>Loading…</p> : children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (ctx === null) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return ctx;
}
