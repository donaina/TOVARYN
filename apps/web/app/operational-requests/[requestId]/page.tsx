"use client";

import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/components/auth-provider";
import {
  REQUEST_TYPES,
  generateIdempotencyKey,
  readCustomer,
  getOperationalRequest,
  listSavingsProducts,
  requestTypeLabel,
  type DecisionReceipt,
  type OperationalRequestDetail,
} from "@/lib/api";

const page: CSSProperties = { maxWidth: 900, margin: "0 auto", padding: "0 1rem 3rem" };
const heading: CSSProperties = { fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 };
const muted: CSSProperties = { color: "#6b7280", fontSize: "0.875rem" };
const link: CSSProperties = { color: "#2563eb", textDecoration: "none" };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt style={muted}>{label}</dt>
      <dd style={{ margin: 0, fontSize: "0.95rem", overflowWrap: "anywhere" }}>{children}</dd>
    </>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return (
    <dl style={{ display: "grid", gridTemplateColumns: "minmax(110px, 170px) 1fr", gap: "0.5rem", margin: 0 }}>
      {children}
    </dl>
  );
}

const when = (value: string) => new Date(value).toLocaleString();

export default function OperationalRequestDetailPage() {
  const { isAuthenticated, tenantId, subject } = useAuth();
  const router = useRouter();
  const params = useParams();
  const requestId = params.requestId as string | undefined;

  const [request, setRequest] = useState<OperationalRequestDetail | null>(null);
  const [customerName, setCustomerName] = useState<string | null>(null);
  const [productName, setProductName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [decisionNote, setDecisionNote] = useState("");
  const [deciding, setDeciding] = useState<"approve" | "reject" | null>(null);
  const [result, setResult] = useState<{ action: "approve" | "reject"; receipt: DecisionReceipt } | null>(null);

  useEffect(() => {
    if (!isAuthenticated || tenantId === null) {
      router.push("/login");
      return;
    }
    if (!requestId) {
      setError("Missing request ID.");
      setLoading(false);
      return;
    }
    let current = true;
    setLoading(true);
    setError(null);
    setNotFound(false);
    setCustomerName(null);
    setProductName(null);

    getOperationalRequest(requestId).then(
      (detail) => {
        if (!current) return;
        setRequest(detail);
        setLoading(false);
        // Names help the checker, but the references alone are enough to go on.
        if (detail.customer_reference) {
          readCustomer(detail.customer_reference).then(
            (customer) => { if (current) setCustomerName(customer.display_name); },
            () => {}
          );
        }
        const command = detail.command;
        if (command && "product_id" in command) {
          listSavingsProducts().then(
            (products) => {
              if (current) setProductName(products.find((p) => p.id === command.product_id)?.name ?? null);
            },
            () => {}
          );
        }
      },
      (err) => {
        if (!current) return;
        setLoading(false);
        const status = (err as { status?: number }).status;
        if (status === 401) {
          router.push("/login");
          return;
        }
        if (status === 404) {
          setNotFound(true);
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load request.");
      }
    );
    return () => { current = false; };
  }, [requestId, router, isAuthenticated, tenantId]);

  const back = (
    <nav style={{ marginBottom: "1.5rem" }}>
      <Link href="/operational-requests" style={link}>← Back to queue</Link>
    </nav>
  );
  const errorBox = error && (
    <div
      role="alert"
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
  );

  if (loading) return <div style={page}><p style={muted}>Loading request…</p></div>;

  if (notFound) {
    return (
      <div style={page}>
        {back}
        <h1 style={{ fontSize: "1.5rem" }}>Request not found</h1>
        <p style={muted}>There is no request with ID {requestId}.</p>
      </div>
    );
  }

  if (!request) return <div style={page}>{back}{errorBox}</div>;

  if (result) {
    return (
      <div style={page}>
        {back}
        <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>
          {result.action === "approve" ? "Request approved" : "Request rejected"}
        </h1>
        <p style={{ ...muted, marginBottom: "1.5rem" }}>{requestTypeLabel(request.request_type)}</p>
        {result.action === "approve" && (
          <p>The change has been approved but may not have been carried out yet. Reopen this request to check its outcome.</p>
        )}
        <Rows>
          <Row label="Request ID">{result.receipt.request_id}</Row>
          {result.receipt.operation_id && <Row label="Operation ID">{result.receipt.operation_id}</Row>}
          <Row label="Your note">{decisionNote}</Row>
        </Rows>
      </div>
    );
  }

  const command = request.command;
  const type = REQUEST_TYPES[request.request_type];
  const customer = request.customer_reference;

  // Why this person cannot decide, or null when they can.
  let blocked: string | null = null;
  if (request.status !== "PENDING_APPROVAL") {
    blocked = "This request has already been decided or withdrawn.";
  } else if (request.maker.subject === subject) {
    blocked = "You submitted this request, so someone else must decide it.";
  } else if (type === undefined) {
    blocked = "This type of request cannot be decided here.";
  } else if (command === undefined) {
    blocked = "You do not have access to the customer details, so you cannot decide this request.";
  }

  const decide = (action: "approve" | "reject") => {
    if (type === undefined) return;
    if (!decisionNote.trim()) {
      setError("A decision note is required.");
      return;
    }
    setError(null);
    setDeciding(action);
    type[action](
      request.id,
      { expected_version: request.version, decision_note: decisionNote.trim() },
      generateIdempotencyKey()
    ).then(
      (receipt) => {
        setDeciding(null);
        setResult({ action, receipt });
      },
      (err) => {
        setDeciding(null);
        if ((err as { status?: number }).status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof Error ? err.message : `Failed to ${action} the request.`);
      }
    );
  };

  return (
    <div style={page}>
      {back}
      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>{requestTypeLabel(request.request_type)}</h1>
      <p style={{ ...muted, marginBottom: "1.5rem" }}>
        Submitted by {request.maker.display_name} on {when(request.created_at)}
      </p>

      {errorBox}

      <section style={{ marginBottom: "1.5rem" }}>
        <h2 style={heading}>What will change</h2>
        {command === undefined && <p style={muted}>You do not have access to the customer details.</p>}
        {command === null && (
          <p>The details of this change were not recorded, so it cannot be carried out. You can only reject it.</p>
        )}
        {command !== undefined && (
          <Rows>
            {customer && (
              <Row label="Customer">
                <Link href={`/customers/${encodeURIComponent(customer)}`} style={link}>
                  {customerName ? `${customerName} (${customer})` : customer}
                </Link>
              </Row>
            )}
            {command && "new_phone_masked" in command && (
              <Row label="New phone number">{command.new_phone_masked}</Row>
            )}
            {command && "firstname" in command && (
              <>
                <Row label="Name">{command.firstname} {command.lastname}</Row>
                <Row label="Active on creation">{command.active ? "Yes" : "No"}</Row>
                <Row label="Activation date">{command.activation_date}</Row>
                <Row label="Office ID">{command.office_id}</Row>
                <Row label="Legal form ID">{command.legal_form_id}</Row>
              </>
            )}
            {command && "product_id" in command && (
              <>
                <Row label="Product">
                  {productName ? `${productName} (${command.product_id})` : command.product_id}
                </Row>
                <Row label="Application date">{command.submitted_on_date}</Row>
              </>
            )}
            <Row label="Evidence reference">{request.evidence_reference ?? "None"}</Row>
          </Rows>
        )}
      </section>

      <section style={{ marginBottom: "1.5rem" }}>
        <h2 style={heading}>Progress</h2>
        <Rows>
          <Row label="Status">{request.status}</Row>
          <Row label="Outcome">{request.outcome_status}</Row>
          <Row label="Last updated">{when(request.updated_at)}</Row>
          {request.resolved_at && <Row label="Resolved">{when(request.resolved_at)}</Row>}
          <Row label="Request ID">{request.id}</Row>
          {request.operation_id && <Row label="Operation ID">{request.operation_id}</Row>}
          {request.external_reference && <Row label="External reference">{request.external_reference}</Row>}
        </Rows>
      </section>

      <section>
        <h2 style={heading}>Decision</h2>
        {blocked !== null ? (
          <p style={muted}>{blocked}</p>
        ) : (
          <>
            <label htmlFor="decision_note" style={{ display: "block", fontSize: "0.875rem", fontWeight: 500 }}>
              Decision note
            </label>
            <textarea
              id="decision_note"
              value={decisionNote}
              onChange={(e) => setDecisionNote(e.target.value)}
              disabled={deciding !== null}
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
            <p style={muted}>Say why you approve or reject. Leave out customer details.</p>
            <div style={{ display: "flex", gap: "0.75rem", marginTop: "0.75rem" }}>
              {(["approve", "reject"] as const).map((action) => {
                const disabled = deciding !== null || (action === "approve" && command === null);
                return (
                  <button
                    key={action}
                    type="button"
                    onClick={() => decide(action)}
                    disabled={disabled}
                    style={{
                      background: disabled ? "#9ca3af" : action === "approve" ? "#15803d" : "#dc2626",
                      color: "#ffffff",
                      border: "none",
                      padding: "0.6rem 1.25rem",
                      borderRadius: "0.375rem",
                      fontSize: "0.95rem",
                      cursor: disabled ? "not-allowed" : "pointer",
                    }}
                  >
                    {action === "approve"
                      ? deciding === "approve" ? "Approving…" : "Approve"
                      : deciding === "reject" ? "Rejecting…" : "Reject"}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
