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

function LoginContent() {
  const { isAuthenticated, loading, mode, login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const error = params.get("error");
  const returnTo = params.get("returnTo") ?? "/dashboard";

  useEffect(() => {
    if (isAuthenticated) router.replace("/dashboard");
  }, [isAuthenticated, router]);

  return (
    <div className="entrance">
      <div className="brand">TOVARYN</div>
      <div className="entrance-card">
        <h1>Staff sign-in</h1>
        {error && <div role="alert" className="alert">{ERRORS[error] ?? ERRORS.signin}</div>}
        {loading ? (
          <p>Checking your session…</p>
        ) : mode === "dev" ? (
          <>
            <p>Development sign-in with made-up people. Refused in production.</p>
            <button type="button" className="btn primary" onClick={() => login(returnTo, "maker")}>Sign in as maker</button>
            <button type="button" className="btn on-dark" onClick={() => login(returnTo, "checker")}>Sign in as checker</button>
          </>
        ) : (
          <>
            <p>You will enter your username and password on the next page.</p>
            <button type="button" className="btn primary" onClick={() => login(returnTo)}>Sign in</button>
          </>
        )}
      </div>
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
