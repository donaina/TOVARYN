"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import {
  createOnboardingClient,
  generateIdempotencyKey,
  type ClientOnboardingCreate,
} from "@/lib/api";

const DATE_FORMAT_OPTIONS = [
  "dd MM yyyy",
  "dd-MM-yyyy",
  "dd/MM/yyyy",
  "MM-dd-yyyy",
  "MM/dd/yyyy",
  "yyyy-MM-dd",
] as const;

export default function CreateOnboardingClientPage() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [firstname, setFirstname] = useState("");
  const [lastname, setLastname] = useState("");
  const [active, setActive] = useState(true);
  const [officeId, setOfficeId] = useState("");
  const [legalFormId, setLegalFormId] = useState("");
  const [dateFormat, setDateFormat] = useState<typeof DATE_FORMAT_OPTIONS[number]>(DATE_FORMAT_OPTIONS[0]);
  const [activationDate, setActivationDate] = useState("");
  const [locale, setLocale] = useState("en");
  const [evidenceReference, setEvidenceReference] = useState("");
  const [reasonCode, setReasonCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [receipt, setReceipt] = useState<any>(null);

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
            marginBottom: "1rem",
          }}
        >
          {error}
        </div>
      </div>
    );
  }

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
          Client onboarding request submitted
        </h1>
        <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
          The request has been created and is awaiting approval by a checker.
        </p>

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
            Client details
          </h2>
          <dl
            style={{
              display: "grid",
              gridTemplateColumns: "160px 1fr",
              gap: "0.5rem",
              marginBottom: "1rem",
            }}
          >
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>First name</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{firstname}</dd>
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Last name</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{lastname}</dd>
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Office ID</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{officeId}</dd>
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Legal form ID</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{legalFormId}</dd>
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Locale</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{locale}</dd>
          </dl>
        </section>

        <section style={{ marginBottom: "1.5rem" }}>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            Evidence reference
          </h2>
          <p style={{ fontSize: "0.95rem", color: "#374151" }}>{evidenceReference}</p>
        </section>

        <section style={{ marginBottom: "1.5rem" }}>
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
            <li style={{ marginBottom: "0.5rem" }}>
              Approval authorizes client creation in the core banking system but does
              not confirm the write succeeded. The operation status can be checked
              afterwards.
            </li>
            <li style={{ marginBottom: "0.5rem" }}>
              Rejected requests create no client record.
            </li>
          </ul>
        </section>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>
        Onboard new client
      </h1>
      <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
        Enter minimum synthetic client information. All fields are required. Real
        identity data must not be used.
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

          if (
            !firstname.trim() ||
            !lastname.trim() ||
            !officeId.trim() ||
            !legalFormId.trim() ||
            !activationDate.trim() ||
            !locale.trim() ||
            !evidenceReference.trim() ||
            !reasonCode.trim()
          ) {
            setError("All fields are required.");
            setSubmitting(false);
            return;
          }

          const officeIdNum = Number(officeId);
          const legalFormIdNum = Number(legalFormId);
          if (!Number.isInteger(officeIdNum) || officeIdNum < 1) {
            setError("officeId must be a positive integer.");
            setSubmitting(false);
            return;
          }
          if (!Number.isInteger(legalFormIdNum) || legalFormIdNum < 1) {
            setError("legalFormId must be a positive integer.");
            setSubmitting(false);
            return;
          }
          if (!/^\d{4}-\d{2}-\d{2}$/.test(activationDate)) {
            setError("activationDate must be in YYYY-MM-DD format.");
            setSubmitting(false);
            return;
          }
          if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(locale)) {
            setError("locale must be a valid locale, e.g. en or en-GB.");
            setSubmitting(false);
            return;
          }

          const idempotencyKey = generateIdempotencyKey();
          const body: ClientOnboardingCreate = {
            firstname: firstname.trim(),
            lastname: lastname.trim(),
            active,
            officeId: officeIdNum,
            legalFormId: legalFormIdNum,
            dateFormat,
            activationDate,
            locale: locale.trim(),
            evidence_reference: evidenceReference.trim(),
            reason_code: reasonCode.trim(),
          };

          createOnboardingClient(body, idempotencyKey).then(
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
              setError(err instanceof Error ? err.message : "Failed to create onboarding request.");
            }
          );
        }}
        style={{ display: "flex", flexDirection: "column", gap: "1rem" }}
      >
        <div>
          <label
            htmlFor="firstname"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            First name
          </label>
          <input
            id="firstname"
            type="text"
            value={firstname}
            onChange={(e) => setFirstname(e.target.value)}
            placeholder="e.g. Jane"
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
            Client first name. 1–200 characters. Synthetic data only.
          </p>
        </div>

        <div>
          <label
            htmlFor="lastname"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Last name
          </label>
          <input
            id="lastname"
            type="text"
            value={lastname}
            onChange={(e) => setLastname(e.target.value)}
            placeholder="e.g. Doe"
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
            Client last name. 1–200 characters. Synthetic data only.
          </p>
        </div>

        <div>
          <label
            htmlFor="active"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Active
          </label>
          <select
            id="active"
            value={active ? "true" : "false"}
            onChange={(e) => setActive(e.target.value === "true")}
            disabled={submitting}
            style={{
              width: "100%",
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              boxSizing: "border-box",
            }}
          >
            <option value="true">Yes — active</option>
            <option value="false">No — not active</option>
          </select>
          <p style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "0.25rem" }}>
            Whether the client is active. The core bank creates clients immediately
            Active; this records the requested state.
          </p>
        </div>

        <div>
          <label
            htmlFor="officeId"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Office ID
          </label>
          <input
            id="officeId"
            type="text"
            value={officeId}
            onChange={(e) => setOfficeId(e.target.value)}
            placeholder="e.g. 1"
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
            Core-banking office ID the client belongs to. Positive integer.
          </p>
        </div>

        <div>
          <label
            htmlFor="legalFormId"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Legal form ID
          </label>
          <input
            id="legalFormId"
            type="text"
            value={legalFormId}
            onChange={(e) => setLegalFormId(e.target.value)}
            placeholder="e.g. 1"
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
            Core-banking legal form ID for the client. Positive integer.
          </p>
        </div>

        <div>
          <label
            htmlFor="dateFormat"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Date format
          </label>
          <select
            id="dateFormat"
            value={dateFormat}
            onChange={(e) => setDateFormat(e.target.value as (typeof DATE_FORMAT_OPTIONS)[number])}
            disabled={submitting}
            style={{
              width: "100%",
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              boxSizing: "border-box",
            }}
          >
            {DATE_FORMAT_OPTIONS.map((fmt) => (
              <option key={fmt} value={fmt}>
                {fmt}
              </option>
            ))}
          </select>
          <p style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "0.25rem" }}>
            Date format used for date fields.
          </p>
        </div>

        <div>
          <label
            htmlFor="activationDate"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Activation date
          </label>
          <input
            id="activationDate"
            type="date"
            value={activationDate}
            onChange={(e) => setActivationDate(e.target.value)}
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
            Client activation date in YYYY-MM-DD format. Locale must be present.
          </p>
        </div>

        <div>
          <label
            htmlFor="locale"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Locale
          </label>
          <input
            id="locale"
            type="text"
            value={locale}
            onChange={(e) => setLocale(e.target.value)}
            placeholder="e.g. en or en-GB"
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
            Locale, e.g. en or en-GB. Required when activation date is present.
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
            Reference to authorization-scoped verification evidence, not raw identity
            documents.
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
            placeholder="e.g. new_customer_onboarding"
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

        <div style={{ marginTop: "0.5rem" }}>
          <p style={{ fontSize: "0.8rem", color: "#6b7280", marginBottom: "0.5rem" }}>
            Duplicate screening note: clients are screened for potential duplicates
            by firstname + lastname + office ID. The checker reviews any candidate
            duplicates before deciding.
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
          {submitting ? "Submitting…" : "Create onboarding request"}
        </button>

        <p style={{ marginTop: "1rem", fontSize: "0.875rem", color: "#6b7280" }}>
          Requires <code>request.create</code> permission. A separate checker with{" "}
          <code>workflow.approve</code> must approve or reject before any client is
          created in the core banking system.
        </p>
      </form>
    </div>
  );
}
