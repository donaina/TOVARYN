// Client auth provider (ticket B11).
//
// Holds the dev bearer token in React context and exposes login/logout.
// B08b (Keycloak OIDC) is blocked; this is a dev/mock substitute.

"use client";

import { createContext, useContext, useState, useCallback, ReactNode } from "react";
import { getDevToken, setDevToken, clearDevToken, getDevTenantId, setDevTenantId } from "../lib/auth";

interface AuthContextValue {
  token: string | null;
  tenantId: string | null;
  isAuthenticated: boolean;
  login: (_token: string, _tenantId: string) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => getDevToken());
  const [tenantId, setTenantIdState] = useState<string | null>(() => getDevTenantId());

  const login = useCallback((tok: string, tenant: string) => {
    setDevToken(tok);
    setDevTenantId(tenant);
    setToken(tok);
    setTenantIdState(tenant);
  }, []);

  const logout = useCallback(() => {
    clearDevToken();
    setToken(null);
    setTenantIdState(null);
  }, []);

  return (
    <AuthContext.Provider value={{ token, tenantId, isAuthenticated: token !== null, login, logout }}>
      {children}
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
