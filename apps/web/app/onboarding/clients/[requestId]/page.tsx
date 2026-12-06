"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import {
  approveOnboardingClient,
  generateIdempotencyKey,
  getOperationalRequest,
  listOperationalRequests,
  rejectOnboardingClient,
  type OperationalRequest,
} from "@/lib/api";

const TENANT_ID = "11111111-1111-1111-1111-111111111111";

export default function OnboardingClientDetailPage() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();
  const params = useParams();
  const requestId = params.requestId as string | undefined;

  const [request, setRequest] = useState<OperationalRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Approve/reject form state
  const [version, setVersion] = useState<number | null>(null);
  const [decisionNote, setDecisionNote] = useState("");
  const [deciding, setDeciding] = useState(false);
  const [decided, setDecided] = useState(false);
  const [decisionResult, setDecisionResult] = useState<{ action: string; receipt: any } | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      router.push("/login");
      return;
    }
    if (!requestId) {
      setError("Missing request ID.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setNotFound(false);

    // Load detail
    getOperationalRequest(requestId).then(
      (detail) => {
        setRequest(detail);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        if ((err as { status?: number }).status === 401) {
          router.push("/login");
          return;
        }
        if ((err as { status?: number }).status === 404) {
          setNotFound(true);
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load request.");
      }
    );

    // Load queue to find version for optimistic locking
    listOperationalRequests(TENANT_ID).then(
      (page) => {
        const item = page.items.find((i) => i.id === requestId);
        if (item) {
          setVersion(item.version);
        }
      },
      () => {
        // Non-fatal: version lookup failed; user can enter manually if needed
      }
    );
  }, [requestId, router, isAuthenticated]);

  if (loading) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <p style={{ color: "#6b7280" }}>Loading request…</p>
      </div>
    );
  }

  if (notFound) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <h1 style={{ fontSize: "1.5rem" }}>Request not found</h1>
        <p style={{ color: "#6b7280" }}>
          No onboarding request with ID{" "}
          <code
            style={{
              background: "#f3f4f6",
              padding: "0.1rem 0.4rem",
              borderRadius: "0.25rem",
            }}
          >
            {requestId}
          </code>
          was found.
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <div
          style={{
            background: "#fef2f2",
            border: "1px solid #fee2e2",
            color: "#991b1b",
            padding: "0.75rem",
            borderRadius: "0.375rem",
            marginBottom: "1rem",
          }}
        >
          {error}
        </div>
      </div>
    );
  }

  if (!request) return null;

  // Decision result screen
  if (decided && decisionResult) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <nav style={{ marginBottom: "1.5rem" }}>
          <Link
            href="/operational-requests"
            style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
          >
            ← Back to approval queue
          </Link>
        </nav>

        <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>
          Decision recorded
        </h1>
        <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
          The onboarding request has been {decisionResult.action.toLowerCase()}.
        </p>

        <section style={{ marginBottom: "1.5rem" }}>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            Request reference
          </h2>
          <p style={{ fontSize: "0.95rem", color: "#374151", fontFamily: "ui-monospace, SFMono-Regular, monospace" }}>
            {decisionResult.receipt.request_id}
          </p>
        </section>

        {decisionResult.action === "APPROVED" && decisionResult.receipt.operation_id && (
          <section style={{ marginBottom: "1.5rem" }}>
            <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
              Operation
            </h2>
            <p style={{ fontSize: "0.95rem", color: "#374151", fontFamily: "ui-monospace, SFMono-Regular, monospace" }}>
              {decisionResult.receipt.operation_id}
            </p>
            <p style={{ fontSize: "0.875rem", color: "#6b7280", marginTop: "0.25rem" }}>
              Approval authorizes client creation in the core banking system. The
              operation status can be checked to see whether the write completed.
            </p>
          </section>
        )}

        <section>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            Decision note
          </h2>
          <p style={{ fontSize: "0.95rem", color: "#374151" }}>{decisionNote}</p>
        </section>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
      <nav style={{ marginBottom: "1.5rem" }}>
        <Link
          href="/operational-requests"
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          ← Back to approval queue
        </Link>
      </nav>

      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>
        Onboarding request detail
      </h1>

      {error && (
        <div
          style={{
            background: "#fef2f2",
            border: "1px solid #fee2e2",
            color: "#991b1b",
            padding: "0.75rem",
            borderRadius: "0.375rem",
            marginBottom: "1rem",
          }}
        >
          {error}
        </div>
      )}

      <section style={{ marginBottom: "1.5rem" }}>
        <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
          Request reference
        </h2>
        <dl
          style={{
            display: "grid",
            gridTemplateColumns: "160px 1fr",
            gap: "0.5rem",
            marginBottom: "1rem",
          }}
        >
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>ID</dt>
          <dd style={{ fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: "0.9rem" }}>
            {request.id}
          </dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Workflow status</dt>
          <dd style={{ fontSize: "0.95rem", fontWeight: 600 }}>{request.status}</dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Outcome status</dt>
          <dd style={{ fontSize: "0.95rem" }}>{request.outcome_status}</dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Created at</dt>
          <dd style={{ fontSize: "0.9rem" }}>{request.created_at}</dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Updated at</dt>
          <dd style={{ fontSize: "0.9rem" }}>{request.updated_at}</dd>
          {request.resolved_at && (
            <>
              <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Resolved at</dt>
              <dd style={{ fontSize: "0.9rem" }}>{request.resolved_at}</dd>
            </>
          )}
          {request.evidence_reference && (
            <>
              <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Evidence reference</dt>
              <dd style={{ fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: "0.9rem" }}>
                {request.evidence_reference}
              </dd>
            </>
          )}
          {request.operation_id && (
            <>
              <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Operation ID</dt>
              <dd style={{ fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: "0.9rem" }}>
                {request.operation_id}
              </dd>
            </>
          )}
          {request.external_reference && (
            <>
              <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>External reference</dt>
              <dd style={{ fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: "0.9rem" }}>
                {request.external_reference}
              </dd>
            </>
          )}
          {request.correlation_id && (
            <>
              <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Correlation ID</dt>
              <dd style={{ fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: "0.9rem" }}>
                {request.correlation_id}
              </dd>
            </>
          )}
        </dl>
      </section>

      <section style={{ marginBottom: "1.5rem" }}>
        <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
          Client information (from request)
        </h2>
        <p style={{ color: "#6b7280", fontSize: "0.875rem" }}>
          Client details are recorded in the request and visible through the
          core-banking channel. The operational request record shows workflow
          state only.
        </p>
      </section>

      {request.status === "PENDING_APPROVAL" && version !== null && (
        <section style={{ marginBottom: "1.5rem" }}>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            Checker decision
          </h2>
          <p style={{ color: "#6b7280", marginBottom: "0.5rem", fontSize: "0.875rem" }}>
            Request version: <strong>{version}</strong>. Self-decision is not
            permitted — a different staff member from the maker must decide.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);

              if (!decisionNote.trim()) {
                setError("A decision note is required.");
                return;
              }
              if (version === null) {
                setError("Request version is unavailable.");
                return;
              }

              setDeciding(true);
            }}
            style={{ display: "flex", flexDirection: "column", gap: "1rem" }}
          >
            <div>
              <label
                htmlFor="decision_note"
                style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
              >
                Decision note
              </label>
              <textarea
                id="decision_note"
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                placeholder="Justification for approve or reject"
                disabled={deciding}
                rows={3}
                style={{
                  width: "100%",
                  padding: "0.5rem",
                  border: "1px solid #d1d5db",
                  borderRadius: "0.375rem",
                  fontSize: "0.95rem",
                  boxSizing: "border-box",
                }}
              />
              <p style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "0.25rem" }}>
                Checker justification only — no client identity values or sensitive
                evidence text.
              </p>
            </div>

            <div style={{ display: "flex", gap: "0.75rem" }}>
              <button
                type="button"
                onClick={() => {
                  if (!requestId) {
                    setError("Missing request ID.");
                    return;
                  }
                  if (!decisionNote.trim()) {
                    setError("A decision note is required.");
                    return;
                  }
                  if (version === null) {
                    setError("Request version is unavailable.");
                    return;
                  }
                  setDeciding(true);
                  const idempotencyKey = generateIdempotencyKey();
                  approveOnboardingClient(
                    requestId,
                    { expected_version: version, decision_note: decisionNote.trim() },
                    idempotencyKey
                  ).then(
                    (r) => {
                      setDecided(true);
                      setDecisionResult({ action: "APPROVED", receipt: r });
                      setDeciding(false);
                    },
                    (err) => {
                      setDeciding(false);
                      if ((err as { status?: number }).status === 401) {
                        router.push("/login");
                        return;
                      }
                      setError(err instanceof Error ? err.message : "Failed to approve onboarding request.");
                    }
                  );
                }}
                disabled={deciding}
                style={{
                  background: deciding ? "#9ca3af" : "#16a34a",
                  color: "#ffffff",
                  border: "none",
                  padding: "0.6rem 1.25rem",
                  borderRadius: "0.375rem",
                  fontSize: "0.95rem",
                  cursor: deciding ? "not-allowed" : "pointer",
                }}
              >
                {deciding ? "Approving…" : "Approve"}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!requestId) {
                    setError("Missing request ID.");
                    return;
                  }
                  if (!decisionNote.trim()) {
                    setError("A decision note is required.");
                    return;
                  }
                  if (version === null) {
                    setError("Request version is unavailable.");
                    return;
                  }
                  setDeciding(true);
                  const idempotencyKey = generateIdempotencyKey();
                  rejectOnboardingClient(
                    requestId,
                    { expected_version: version, decision_note: decisionNote.trim() },
                    idempotencyKey
                  ).then(
                    (r) => {
                      setDecided(true);
                      setDecisionResult({ action: "REJECTED", receipt: r });
                      setDeciding(false);
                    },
                    (err) => {
                      setDeciding(false);
                      if ((err as { status?: number }).status === 401) {
                        router.push("/login");
                        return;
                      }
                      setError(err instanceof Error ? err.message : "Failed to reject onboarding request.");
                    }
                  );
                }}
                disabled={deciding}
                style={{
                  background: deciding ? "#9ca3af" : "#dc2626",
                  color: "#ffffff",
                  border: "none",
                  padding: "0.6rem 1.25rem",
                  borderRadius: "0.375rem",
                  fontSize: "0.95rem",
                  cursor: deciding ? "not-allowed" : "pointer",
                }}
              >
                {deciding ? "Rejecting…" : "Reject"}
              </button>
            </div>
          </form>
        </section>
      )}

      {request.status !== "PENDING_APPROVAL" && (
        <section style={{ marginBottom: "1.5rem" }}>
          <p style={{ color: "#6b7280", fontSize: "0.875rem" }}>
            This request is no longer pending approval (status:{" "}
            <strong>{request.status}</strong>). No further decisions can be made.
          </p>
        </section>
      )}

      {!version && request.status === "PENDING_APPROVAL" && !decided && (
        <section style={{ marginBottom: "1.5rem" }}>
          <p style={{ color: "#6b7280", fontSize: "0.875rem" }}>
            Request version is being loaded. Please wait or refresh the page.
          </p>
        </section>
      )}
    </div>
  );
}
