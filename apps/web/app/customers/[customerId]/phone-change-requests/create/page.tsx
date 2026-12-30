"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import {
  createPhoneChangeRequest,
  generateIdempotencyKey,
  maskPhone,
  readCustomer,
  type CustomerDetail,
} from "@/lib/api";

export default function CreatePhoneChangeRequestPage() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();
  const params = useParams();
  const customerId = params.customerId as string | undefined;

  const [customer, setCustomer] = useState<CustomerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [newPhone, setNewPhone] = useState("");
  const [reasonCode, setReasonCode] = useState("");
  const [evidenceReference, setEvidenceReference] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [receipt, setReceipt] = useState<any>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      router.push("/login");
      return;
    }
    if (!customerId) {
      setError("Missing customer ID.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setNotFound(false);
    readCustomer(customerId).then(
      (detail) => {
        setCustomer(detail);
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
        setError(err instanceof Error ? err.message : "Failed to load customer.");
      }
    );
  }, [customerId, router, isAuthenticated]);

  if (loading) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <p style={{ color: "#6b7280" }}>Loading customer…</p>
      </div>
    );
  }

  if (notFound) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <h1 style={{ fontSize: "1.5rem" }}>Customer not found</h1>
        <p style={{ color: "#6b7280" }}>
          No customer with ID{" "}
          <code
            style={{
              background: "#f3f4f6",
              padding: "0.1rem 0.4rem",
              borderRadius: "0.25rem",
            }}
          >
            {customerId}
          </code>
          was found.
        </p>
      </div>
    );
  }

  // Only a failed load replaces the page; a form error must keep what was typed.
  if (error && !customer) {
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

  if (!customer) return null;

  // Submission result screen
  if (submitted && receipt) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <nav style={{ marginBottom: "1.5rem" }}>
          <Link
            href="/customers"
            style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
          >
            ← Back to search
          </Link>
        </nav>

        <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>
          Phone-change request submitted
        </h1>
        <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
          The request has been created and is awaiting approval by a checker.
        </p>

        <section style={{ marginBottom: "1.5rem" }}>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            Customer
          </h2>
          <p style={{ fontSize: "0.95rem", color: "#374151" }}>
            {customer.display_name} (ID: {customer.id})
          </p>
        </section>

        <section style={{ marginBottom: "1.5rem" }}>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            Request reference
          </h2>
          <p style={{ fontSize: "0.95rem", color: "#374151", fontFamily: "ui-monospace, SFMono-Regular, monospace" }}>
            {receipt.request_id}
          </p>
          <p style={{ fontSize: "0.875rem", color: "#6b7280", marginTop: "0.25rem" }}>
            Status: {receipt.status}
          </p>
        </section>

        <section style={{ marginBottom: "1.5rem" }}>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            New phone (masked)
          </h2>
          <p style={{ fontSize: "0.95rem", color: "#374151" }}>{maskPhone(newPhone)}</p>
          <p style={{ fontSize: "0.875rem", color: "#6b7280", marginTop: "0.25rem" }}>
            The full phone number is not shown in status responses. It is recorded
            in the request and visible only through the core-banking channel.
          </p>
        </section>

        <section style={{ marginBottom: "1.5rem" }}>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            Evidence reference
          </h2>
          <p style={{ fontSize: "0.95rem", color: "#374151" }}>{evidenceReference}</p>
        </section>

        <section>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            What happens next
          </h2>
          <ul style={{ color: "#374151", paddingLeft: "1.25rem", margin: 0 }}>
            <li style={{ marginBottom: "0.5rem" }}>
              A separate checker (different staff member) must review and approve or
              reject this request.
            </li>
            <li style={{ marginBottom: "0.5rem" }}>
              Self-approval is not permitted — the maker cannot decide their own
              request.
            </li>
            <li>Approval authorizes execution but does not confirm the core-banking
              write succeeded.</li>
          </ul>
        </section>
      </div>
    );
  }

  if (!customer) return null;

  return (
    <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
      <nav style={{ marginBottom: "1.5rem" }}>
        <Link
          href={`/customers/${customer.id}`}
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          ← Back to {customer.display_name}
        </Link>
      </nav>

      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>
        Request phone change
      </h1>
      <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
        Customer: <strong>{customer.display_name}</strong> (ID: {customer.id})
      </p>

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

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          setSubmitting(true);

          if (!customerId) {
            setError("Missing customer ID.");
            setSubmitting(false);
            return;
          }
          if (!newPhone.trim() || !reasonCode.trim() || !evidenceReference.trim()) {
            setError("All fields are required.");
            setSubmitting(false);
            return;
          }

          const idempotencyKey = generateIdempotencyKey();
          createPhoneChangeRequest(customerId, { new_phone: newPhone.trim(), reason_code: reasonCode.trim(), evidence_reference: evidenceReference.trim() }, idempotencyKey).then(
            (r) => {
              setReceipt(r);
              setSubmitted(true);
              setSubmitting(false);
            },
            (err) => {
              setSubmitting(false);
              if ((err as { status?: number }).status === 401) {
                router.push("/login");
                return;
              }
              setError(err instanceof Error ? err.message : "Failed to create request.");
            }
          );
        }}
        style={{ display: "flex", flexDirection: "column", gap: "1rem" }}
      >
        <div>
          <label
            htmlFor="new_phone"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            New phone number
          </label>
          <input
            id="new_phone"
            type="text"
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            placeholder="e.g. 07000000002"
            disabled={submitting}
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
            Between 5 and 32 characters. The full number is masked in status responses.
          </p>
        </div>

        <div>
          <label
            htmlFor="reason_code"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Reason code
          </label>
          <input
            id="reason_code"
            type="text"
            value={reasonCode}
            onChange={(e) => setReasonCode(e.target.value)}
            placeholder="e.g. customer_request"
            disabled={submitting}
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
            Institution-approved reason code.
          </p>
        </div>

        <div>
          <label
            htmlFor="evidence_reference"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Evidence reference
          </label>
          <input
            id="evidence_reference"
            type="text"
            value={evidenceReference}
            onChange={(e) => setEvidenceReference(e.target.value)}
            placeholder="e.g. DOC-2026-001"
            disabled={submitting}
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
            Reference to authorization-scoped verification evidence, not raw identity documents.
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
            cursor: submitting ? "not-allowed" : "pointer",
          }}
        >
          {submitting ? "Submitting…" : "Submit request"}
        </button>

        <p style={{ marginTop: 1, fontSize: "0.875rem", color: "#6b7280" }}>
          Requires <code>request.create</code> permission. A separate checker with{" "}
          <code>workflow.approve</code> must approve or reject before any change is
          applied to the core banking system.
        </p>
      </form>
    </div>
  );
}
