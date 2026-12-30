// Navigation shell (ticket B11).
//
// Shows who is signed in and logout. Links to customer search and the
// home page. Used only on authenticated routes; unauthenticated users see
// the login page instead.

"use client";

import Link from "next/link";
import { useAuth } from "./auth-provider";

export function Nav() {
  const { username, roles, isAuthenticated, logout } = useAuth();

  return (
    <nav style={{ padding: "1rem 0", borderBottom: "1px solid #e5e7eb", marginBottom: "1.5rem" }}>
      <div style={{ maxWidth: 900, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem 1rem" }}>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "0.5rem 1.25rem" }}>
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
              <Link
                href="/operational-requests"
                style={{ color: "#2563eb", textDecoration: "none", fontWeight: 500 }}
              >
                Approval queue
              </Link>
              <Link
                href="/cases"
                style={{ color: "#2563eb", textDecoration: "none", fontWeight: 500 }}
              >
                Cases
              </Link>
              <Link
                href="/dashboard"
                style={{ color: "#2563eb", textDecoration: "none", fontWeight: 500 }}
              >
                Dashboard
              </Link>
              <Link
                href="/onboarding/clients/create"
                style={{ color: "#2563eb", textDecoration: "none", fontWeight: 500 }}
              >
                Onboard client
              </Link>
            </>
          )}
        </div>
        {isAuthenticated ? (
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <span style={{ fontSize: "0.875rem", color: "#374151" }}>
              {username ?? "Signed in"}
              {roles.length > 0 && <span style={{ color: "#6b7280" }}> · {roles.join(", ")}</span>}
            </span>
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
          </div>
        ) : null}
      </div>
    </nav>
  );
}
