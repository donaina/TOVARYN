"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import {
  createCase,
  generateIdempotencyKey,
  type CaseCreateRequest
} from "@/lib/api";

const TENANT_ID = "11111111-1111-1111-1111-111111111111";

const CASE_TYPES = ["CUSTOMER_COMPLAINT", "ACCOUNT_QUERY", "FEE_DISPUTE", "CARD_ISSUE"] as const;
const PRIORITIES = ["LOW", "NORMAL", "HIGH"] as const;

export default function CaseCreatePage() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [receipt, setReceipt] = useState<any>(null);

  // Form state
  const [caseType, setCaseType] = useState<typeof CASE_TYPES[number]>(CASE_TYPES[0]);
  const [summary, setSummary] = useState("");
  const [priority, setPriority] = useState<typeof PRIORITIES[number]>("NORMAL");
  const [customerReference, setCustomerReference] = useState("");
  const [slaDueAt, setSlaDueAt] = useState("");
  const [requestId, setRequestId] = useState("");

  useEffect(() => {
    if (!isAuthenticated) {
      router.push("/login");
      return;
    }
    setLoading(false);
  }, [router, isAuthenticated]);

  if (loading) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <p style={{ color: "#6b7280" }}>Loading…</p>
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
            marginBottom: "1rem"
          }}
        >
          {error}
        </div>
      </div>
    );
  }

  if (submitted && receipt) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <nav style={{ marginBottom: "1.5rem" }}>
          <Link
            href="/cases"
            style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
          >
            ← Back to cases
          </Link>
        </nav>

        <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>
          Case created
        </h1>
        <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
          The case has been opened and is awaiting triage. A team member can assign
          it and move it through the lifecycle.
        </p>

        <section style={{ marginBottom: "1.5rem" }}>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            Case reference
          </h2>
          <p style={{ fontSize: "0.95rem", color: "#374151", fontFamily: "ui-monospace, SFMono-Regular, monospace" }}>
            {receipt.id}
          </p>
          <p style={{ fontSize: "0.875rem", color: "#6b7280", marginTop: "0.25rem" }}>
            Status: {receipt.status}
          </p>
        </section>

        <section style={{ marginBottom: "1.5rem" }}>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            Case details
          </h2>
          <dl
            style={{
              display: "grid",
              gridTemplateColumns: "160px 1fr",
              gap: "0.5rem",
              marginBottom: "1rem"
            }}
          >
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Type</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{receipt.case_type}</dd>
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Priority</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{receipt.priority}</dd>
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Summary</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{receipt.summary}</dd>
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Version</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{receipt.version}</dd>
          </dl>
        </section>

        <section>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            What happens next
          </h2>
          <ul style={{ color: "#374151", paddingLeft: "1.25rem", margin: 0 }}>
            <li style={{ marginBottom: "0.5rem" }}>
              The case starts in <code>NEW</code> status and is unassigned.
            </li>
            <li style={{ marginBottom: "0.5rem" }}>
              An operations team member with <code>case.assign</code> can assign it
              to themselves or another eligible person.
            </li>
            <li style={{ marginBottom: "0.5rem" }}>
              The assignee can transition the case through <code>IN_PROGRESS</code>,
              <code>PENDING_EXTERNAL_INPUT</code> and <code>RESOLVED</code> before a
              separate person with <code>case.close</code> closes it.
            </li>
          </ul>
        </section>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
      <nav style={{ marginBottom: "1.5rem" }}>
        <Link
          href="/cases"
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          ← Back to cases
        </Link>
      </nav>

      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>Create case</h1>
      <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
        Open a new case for tenant <code style={{ background: "#f3f4f6", padding: "0.1rem 0.4rem", borderRadius: "0.25rem" }}>{TENANT_ID}</code>. Synthetic data only.
      </p>

      {error && (
        <div
          style={{
            background: "#fef2f2",
            border: "1px solid #fee2e2",
            color: "#991b1b",
            padding: "0.75rem",
            borderRadius: "0.375rem",
            marginBottom: "1rem"
          }}
        >
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          setSubmitting(true);

          if (!summary.trim()) {
            setError("Summary is required.");
            setSubmitting(false);
            return;
          }

          const body: CaseCreateRequest = {
            case_type: caseType,
            summary: summary.trim(),
            priority,
            ...(customerReference.trim() ? { customer_reference: customerReference.trim() } : {}),
            ...(slaDueAt ? { sla_due_at: slaDueAt } : {}),
            ...(requestId.trim() ? { request_id: requestId.trim() } : {})
          };

          const idempotencyKey = generateIdempotencyKey();
          createCase(TENANT_ID, body, idempotencyKey).then(
            (c) => {
              setReceipt(c);
              setSubmitted(true);
              setSubmitting(false);
            },
            (err) => {
              setSubmitting(false);
              if ((err as { status?: number }).status === 401) {
                router.push("/login");
                return;
              }
              setError(err instanceof Error ? err.message : "Failed to create case.");
            }
          );
        }}
        style={{ display: "flex", flexDirection: "column", gap: "1rem" }}
      >
        <div>
          <label
            htmlFor="caseType"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Case type
          </label>
          <select
            id="caseType"
            value={caseType}
            onChange={(e) => setCaseType(e.target.value as typeof CASE_TYPES[number])}
            disabled={submitting}
            style={{
              width: "100%",
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              boxSizing: "border-box"
            }}
          >
            {CASE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <p style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "0.25rem" }}>
            Case type code. An uppercase code such as CUSTOMER_COMPLAINT.
          </p>
        </div>

        <div>
          <label
            htmlFor="summary"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Summary
          </label>
          <textarea
            id="summary"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="e.g. Customer reports a duplicate debit on their savings account"
            disabled={submitting}
            rows={4}
            style={{
              width: "100%",
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              boxSizing: "border-box"
            }}
          />
          <p style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "0.25rem" }}>
            Short description of the case. 1–2000 characters. Synthetic data only.
          </p>
        </div>

        <div>
          <label
            htmlFor="priority"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Priority
          </label>
          <select
            id="priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value as typeof PRIORITIES[number])}
            disabled={submitting}
            style={{
              width: "100%",
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              boxSizing: "border-box"
            }}
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <p style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "0.25rem" }}>
            Case priority.
          </p>
        </div>

        <div>
          <label
            htmlFor="customerReference"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Customer reference
          </label>
          <input
            id="customerReference"
            type="text"
            value={customerReference}
            onChange={(e) => setCustomerReference(e.target.value)}
            placeholder="e.g. CUST-1001"
            disabled={submitting}
            style={{
              width: "100%",
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              boxSizing: "border-box"
            }}
          />
          <p style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "0.25rem" }}>
            Optional CBA-side customer reference. Not authoritative.
          </p>
        </div>

        <div>
          <label
            htmlFor="slaDueAt"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            SLA due at
          </label>
          <input
            id="slaDueAt"
            type="datetime-local"
            value={slaDueAt}
            onChange={(e) => setSlaDueAt(e.target.value)}
            disabled={submitting}
            style={{
              width: "100%",
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              boxSizing: "border-box"
            }}
          />
          <p style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "0.25rem" }}>
            Optional SLA due time in ISO-8601 UTC. Leave blank for no SLA policy.
          </p>
        </div>

        <div>
          <label
            htmlFor="requestId"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Linked request ID
          </label>
          <input
            id="requestId"
            type="text"
            value={requestId}
            onChange={(e) => setRequestId(e.target.value)}
            placeholder="e.g. 22222222-0000-0000-0000-000000000002"
            disabled={submitting}
            style={{
              width: "100%",
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              boxSizing: "border-box"
            }}
          />
          <p style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "0.25rem" }}>
            Optional UUID of an operational request to link to this case.
          </p>
        </div>

        <button
          type="submit"
          disabled={submitting}
          style={{
            background: submitting ? "#9ca3af" : "#111827",
            color: "#ffffff",
            border: "none",
            padding: "0.6rem 1.25rem",
            borderRadius: "0.375rem",
            fontSize: "0.95rem",
            cursor: submitting ? "not-allowed" : "pointer"
          }}
        >
          {submitting ? "Creating…" : "Create case"}
        </button>

        <p style={{ marginTop: "1rem", fontSize: "0.875rem", color: "#6b7280" }}>
          Requires <code>case.create</code> permission. Cases are created in
          <code>NEW</code> status and are unassigned until a team member takes them.
        </p>
      </form>
    </div>
  );
}
