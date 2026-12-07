// Navigation shell (ticket B11).
//
// Shows tenant scope and login/logout. Links to customer search and the
// home page. Used only on authenticated routes; unauthenticated users see
// the login page instead.

"use client";

import Link from "next/link";
import { useAuth } from "./auth-provider";

export function Nav() {
  const { tenantId, isAuthenticated, logout } = useAuth();

  return (
    <nav style={{ padding: "1rem 0", borderBottom: "1px solid #e5e7eb", marginBottom: "1.5rem" }}>
      <div style={{ maxWidth: 900, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "1.5rem" }}>
          <Link href="/" style={{ fontWeight: 600, fontSize: "1.25rem", color: "#111827", textDecoration: "none" }}>
            TOVARYN
          </Link>
          {isAuthenticated && (
            <>
              <Link
                href="/customers"
                style={{ color: "#2563eb", textDecoration: "none", fontWeight: 500 }}
              >
                Customer search
              </Link>
              <span style={{ fontSize: "0.875rem", color: "#6b7280" }}>·</span>
              <Link
                href="/operational-requests"
                style={{ color: "#2563eb", textDecoration: "none", fontWeight: 500 }}
              >
                Approval queue
              </Link>
              <span style={{ fontSize: "0.875rem", color: "#6b7280" }}>·</span>
              <Link
                href="/cases"
                style={{ color: "#2563eb", textDecoration: "none", fontWeight: 500 }}
              >
                Cases
              </Link>
              <span style={{ fontSize: "0.875rem", color: "#6b7280" }}>·</span>
              <Link
                href="/dashboard"
                style={{ color: "#2563eb", textDecoration: "none", fontWeight: 500 }}
              >
                Dashboard
              </Link>
              <span style={{ fontSize: "0.875rem", color: "#6b7280" }}>·</span>
              <Link
                href="/onboarding/clients/create"
                style={{ color: "#2563eb", textDecoration: "none", fontWeight: 500 }}
              >
                Onboard client
              </Link>
              <span style={{ fontSize: "0.875rem", color: "#6b7280" }}>· Tenant: {tenantId}</span>
            </>
          )}
        </div>
        {isAuthenticated ? (
          <button
            onClick={logout}
            style={{
              background: "#ef4444",
              color: "#ffffff",
              border: "none",
              padding: "0.5rem 1rem",
              borderRadius: "0.375rem",
              fontSize: "0.875rem",
              cursor: "pointer",
            }}
          >
            Log out
          </button>
        ) : null}
      </div>
    </nav>
  );
}
