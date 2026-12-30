"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import {
  checkSavingsProductEligibility,
  createSavingsApplication,
  listSavingsProducts,
  type SavingsProduct,
  type SavingsProductEligibility,
  generateIdempotencyKey,
  type CustomerDetail,
  type SavingsApplicationCreate,
  readCustomer,
} from "@/lib/api";

const DATE_FORMAT_OPTIONS = [
  "dd MM yyyy",
  "dd-MM-yyyy",
  "dd/MM/yyyy",
  "MM-dd-yyyy",
  "MM/dd/yyyy",
  "yyyy-MM-dd",
] as const;

export default function CreateSavingsApplicationPage() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();
  const params = useParams();
  const customerId = params.customerId as string | undefined;

  const [customer, setCustomer] = useState<CustomerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [productId, setProductId] = useState("");
  const [dateFormat, setDateFormat] = useState<typeof DATE_FORMAT_OPTIONS[number]>(DATE_FORMAT_OPTIONS[0]);
  const [locale, setLocale] = useState("en");
  const [submittedOnDate, setSubmittedOnDate] = useState("");
  const [evidenceReference, setEvidenceReference] = useState("");
  const [reasonCode, setReasonCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [receipt, setReceipt] = useState<any>(null);
  const [products, setProducts] = useState<SavingsProduct[] | null>(null);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [eligibility, setEligibility] = useState<SavingsProductEligibility | null>(null);
  const [eligibilityError, setEligibilityError] = useState<string | null>(null);

  // The maker picks from the products the core banking system offers (J3).
  useEffect(() => {
    if (!isAuthenticated) return;
    listSavingsProducts().then(setProducts, (err) => {
      setProducts([]);
      setProductsError(err instanceof Error ? err.message : "Failed to load savings products.");
    });
  }, [isAuthenticated]);

  // Ask the core whether this customer may apply for the chosen product.
  useEffect(() => {
    setEligibility(null);
    setEligibilityError(null);
    if (!customerId || !productId) return;
    let current = true;
    checkSavingsProductEligibility(Number(productId), customerId).then(
      (result) => current && setEligibility(result),
      (err) => current && setEligibilityError(err instanceof Error ? err.message : "Eligibility check failed.")
    );
    return () => {
      current = false;
    };
  }, [customerId, productId]);

  const selectedProduct = products?.find((p) => String(p.id) === productId);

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
          Savings application submitted
        </h1>
        <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
          The application has been created and is awaiting approval by a checker.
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
            Application details
          </h2>
          <dl
            style={{
              display: "grid",
              gridTemplateColumns: "160px 1fr",
              gap: "0.5rem",
              marginBottom: "1rem",
            }}
          >
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Product</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>
              {selectedProduct ? `${selectedProduct.name} (${selectedProduct.shortName})` : productId}
            </dd>
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Date format</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{dateFormat}</dd>
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Locale</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{locale}</dd>
            <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Submitted on</dt>
            <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{submittedOnDate}</dd>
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
            Reason code
          </h2>
          <p style={{ fontSize: "0.95rem", color: "#374151" }}>{reasonCode}</p>
        </section>

        <section style={{ marginBottom: "1.5rem" }}>
          <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
            What happens next
          </h2>
          <ul style={{ color: "#374151", paddingLeft: "1.25rem", margin: 0 }}>
            <li style={{ marginBottom: "0.5rem" }}>
              A separate checker (different staff member) must review and approve or
              reject this application.
            </li>
            <li style={{ marginBottom: "0.5rem" }}>
              Self-approval is not permitted — the maker cannot decide their own
              request.
            </li>
            <li style={{ marginBottom: "0.5rem" }}>
              Approval authorizes execution but does not confirm the core-banking
              write succeeded.
            </li>
            <li>The account remains pending until separately approved and activated;
              no automatic activation occurs.</li>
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
        Apply for savings account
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
          if (!productId.trim()) {
            setError("Choose a savings product.");
            setSubmitting(false);
            return;
          }
          if (eligibility?.eligible !== true) {
            setError(eligibility ? eligibility.reason : "Wait for the eligibility check to finish.");
            setSubmitting(false);
            return;
          }
          if (!submittedOnDate.trim()) {
            setError("Submitted on date is required.");
            setSubmitting(false);
            return;
          }
          if (!evidenceReference.trim() || !reasonCode.trim()) {
            setError("Evidence reference and reason code are required.");
            setSubmitting(false);
            return;
          }

          const productIdNum = Number(productId);
          if (!Number.isInteger(productIdNum) || productIdNum < 1) {
            setError("productId must be a positive integer.");
            setSubmitting(false);
            return;
          }
          if (!/^\d{4}-\d{2}-\d{2}$/.test(submittedOnDate)) {
            setError("submittedOnDate must be in YYYY-MM-DD format.");
            setSubmitting(false);
            return;
          }
          if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(locale)) {
            setError("locale must be a valid locale, e.g. en or en-GB.");
            setSubmitting(false);
            return;
          }

          const idempotencyKey = generateIdempotencyKey();
          const body: SavingsApplicationCreate = {
            clientId: Number(customerId),
            productId: productIdNum,
            dateFormat,
            locale: locale.trim(),
            submittedOnDate: submittedOnDate.trim(),
            evidence_reference: evidenceReference.trim(),
            reason_code: reasonCode.trim(),
          };

          createSavingsApplication(customerId, body, idempotencyKey).then(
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
              setError(err instanceof Error ? err.message : "Failed to create savings application.");
            }
          );
        }}
        style={{ display: "flex", flexDirection: "column", gap: "1rem" }}
      >
        <div>
          <label
            htmlFor="productId"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Savings product
          </label>
          <select
            id="productId"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            disabled={submitting || products === null || products.length === 0}
            style={{
              width: "100%",
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              boxSizing: "border-box",
            }}
          >
            <option value="">
              {products === null ? "Loading products…" : products.length === 0 ? "No products available" : "Choose a product"}
            </option>
            {(products ?? []).map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name} ({p.shortName}, {p.currency})
              </option>
            ))}
          </select>
          {productsError && (
            <p role="alert" style={{ fontSize: "0.8rem", color: "#991b1b", marginTop: "0.25rem" }}>
              {productsError}
            </p>
          )}
          {eligibility && (
            <p
              role="status"
              style={{ fontSize: "0.8rem", color: eligibility.eligible ? "#166534" : "#991b1b", marginTop: "0.25rem" }}
            >
              {eligibility.eligible ? "Eligible. " : "Not eligible. "}
              {eligibility.reason}
            </p>
          )}
          {eligibilityError && (
            <p role="alert" style={{ fontSize: "0.8rem", color: "#991b1b", marginTop: "0.25rem" }}>
              {eligibilityError}
            </p>
          )}
          <p style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "0.25rem" }}>
            Products offered by the core banking system. Each needs approval and
            activation after the application.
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
            Locale, e.g. en or en-GB.
          </p>
        </div>

        <div>
          <label
            htmlFor="submittedOnDate"
            style={{ display: "block", fontSize: "0.875rem", fontWeight: 500, marginBottom: "0.25rem" }}
          >
            Submitted on date
          </label>
          <input
            id="submittedOnDate"
            type="date"
            value={submittedOnDate}
            onChange={(e) => setSubmittedOnDate(e.target.value)}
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
            Application submission date in YYYY-MM-DD format.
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
            placeholder="e.g. new_savings_account"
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

        <button
          type="submit"
          disabled={submitting || eligibility?.eligible !== true}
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
          {submitting ? "Submitting…" : "Submit application"}
        </button>

        <p style={{ marginTop: "1rem", fontSize: "0.875rem", color: "#6b7280" }}>
          Requires <code>request.create</code> permission. A separate checker with{" "}
          <code>workflow.approve</code> must approve or reject before any account is
          created in the core banking system.
        </p>
      </form>
    </div>
  );
}
