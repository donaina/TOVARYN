"use client";

// Staff sign-in (issue #137). OIDC: one button that starts the Keycloak
// authorization-code + PKCE flow. Dev mode (never in production): pick a
// synthetic maker or checker.

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { useAuth } from "@/components/auth-provider";

const ERRORS: Record<string, string> = {
  expired: "The sign-in attempt expired. Please try again.",
  state: "The sign-in response did not match this browser. Please try again.",
  denied: "Sign-in was cancelled or refused.",
  code: "The sign-in response was incomplete. Please try again.",
  signin: "Sign-in could not be completed. Please try again."
};

const button = {
  background: "#111827",
  color: "#ffffff",
  border: "none",
  padding: "0.6rem 1.25rem",
  borderRadius: "0.375rem",
  fontSize: "0.95rem",
  cursor: "pointer"
} as const;

function LoginContent() {
  const { isAuthenticated, loading, mode, login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const error = params.get("error");
  const returnTo = params.get("returnTo") ?? "/customers";

  useEffect(() => {
    if (isAuthenticated) router.replace("/customers");
  }, [isAuthenticated, router]);

  return (
    <div style={{ maxWidth: 420, margin: "4rem auto", padding: "0 1rem" }}>
      <h1 style={{ fontSize: "1.5rem", marginBottom: "1rem" }}>Staff sign-in</h1>
      {error && (
        <p role="alert" style={{ color: "#b91c1c", marginBottom: "1rem", fontSize: "0.875rem" }}>
          {ERRORS[error] ?? ERRORS.signin}
        </p>
      )}
      {loading ? (
        <p style={{ color: "#6b7280" }}>Checking your session…</p>
      ) : mode === "dev" ? (
        <>
          <p style={{ color: "#6b7280", marginBottom: "1rem" }}>
            Development sign-in with synthetic users. Refused in production.
          </p>
          <div style={{ display: "flex", gap: "0.75rem" }}>
            <button type="button" style={button} onClick={() => login(returnTo, "maker")}>
              Sign in as maker
            </button>
            <button type="button" style={button} onClick={() => login(returnTo, "checker")}>
              Sign in as checker
            </button>
          </div>
        </>
      ) : (
        <>
          <p style={{ color: "#6b7280", marginBottom: "1rem" }}>
            You will be sent to the TOVARYN identity provider to sign in.
          </p>
          <button type="button" style={button} onClick={() => login(returnTo)}>
            Sign in
          </button>
        </>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginContent />
    </Suspense>
  );
}
