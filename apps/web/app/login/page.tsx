"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";

const DEV_TOKEN = "dev-token-123";
const DEV_TENANT = "11111111-1111-1111-1111-111111111111";

export default function LoginPage() {
  const { login, isAuthenticated } = useAuth();
  const router = useRouter();
  const [token, setToken] = useState(DEV_TOKEN);
  const [tenantId, setTenantId] = useState(DEV_TENANT);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthenticated) {
      router.push("/customers");
    }
  }, [isAuthenticated, router]);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!token.trim() || !tenantId.trim()) {
      setError("Token and tenant are required.");
      return;
    }
    login(token, tenantId);
    router.push("/customers");
  };

  return (
    <div style={{ maxWidth: 420, margin: "4rem auto", padding: "0 1rem" }}>
      <h1 style={{ fontSize: "1.5rem", marginBottom: 1 }}>Staff sign-in (dev)</h1>
      <p style={{ color: "#6b7280", marginBottom: 1.5 }}>
        B08b Keycloak OIDC is not yet provisioned. This is a dev/mock login for
        local verification only — never for production.
      </p>
      {error && (
        <p style={{ color: "#ef4444", marginBottom: 1, fontSize: "0.875rem" }}>{error}</p>
      )}
      <form onSubmit={handleLogin} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
        <div>
          <label
            htmlFor="token"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Bearer token
          </label>
          <input
            id="token"
            type="text"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="e.g. dev-token-123"
            style={{
              width: "100%",
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              boxSizing: "border-box",
            }}
          />
        </div>
        <div>
          <label
            htmlFor="tenantId"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Tenant ID
          </label>
          <input
            id="tenantId"
            type="text"
            value={tenantId}
            onChange={(e) => setTenantId(e.target.value)}
            placeholder="e.g. 11111111-..."
            style={{
              width: "100%",
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              boxSizing: "border-box",
            }}
          />
        </div>
        <button
          type="submit"
          style={{
            background: "#111827",
            color: "#ffffff",
            border: "none",
            padding: "0.6rem 1.25rem",
            borderRadius: "0.375rem",
            fontSize: "0.95rem",
            cursor: "pointer",
          }}
        >
          Sign in
        </button>
      </form>
      <p style={{ marginTop: 1.5, fontSize: "0.875rem", color: "#6b7280" }}>
        Dev defaults: tenant{" "}
        <code>{DEV_TENANT}</code>. Tokens:
        <code>dev-token-maker</code> (can create requests) or{" "}
        <code>dev-token-checker</code> (can approve/reject).
      </p>
    </div>
  );
}
