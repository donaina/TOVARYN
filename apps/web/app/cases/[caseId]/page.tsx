"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import { getCase, type CaseWire } from "@/lib/api";

const TENANT_ID = "11111111-1111-1111-1111-111111111111";

export default function CaseDetailPage() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();
  const params = useParams();

  const caseId = params.caseId as string | undefined;

  const [item, setItem] = useState<CaseWire | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      router.push("/login");
      return;
    }
    if (!caseId) {
      setError("Missing case ID.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    getCase(caseId, TENANT_ID).then(
      (c) => {
        setItem(c);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        if ((err as { status?: number }).status === 401) {
          router.push("/login");
          return;
        }
        if ((err as { status?: number }).status === 404) {
          setError("Case not found.");
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load case.");
      }
    );
  }, [router, isAuthenticated, caseId]);

  if (loading) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <p style={{ color: "#6b7280" }}>Loading case…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <nav style={{ marginBottom: "1rem" }}>
          <Link
            href="/cases"
            style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
          >
            ← Back to cases
          </Link>
        </nav>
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

  if (!item) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <p style={{ color: "#6b7280" }}>No case to display.</p>
      </div>
    );
  }

  const slaLabel = item.sla_state ?? "—";
  const ageMinutes = Math.round(item.age_ms / 1000 / 60);

  return (
    <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
      <nav style={{ marginBottom: "1rem" }}>
        <Link
          href="/cases"
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          ← Back to cases
        </Link>
      </nav>

      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>Case detail</h1>
      <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
        Tenant ID:{" "}
        <code style={{ background: "#f3f4f6", padding: "0.1rem 0.4rem", borderRadius: "0.25rem" }}>
          {TENANT_ID}
        </code>
      </p>

      <section style={{ marginBottom: "1.5rem" }}>
        <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
          Case reference
        </h2>
        <dl
          style={{
            display: "grid",
            gridTemplateColumns: "160px 1fr",
            gap: "0.5rem",
            marginBottom: "1rem"
          }}
        >
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Case ID</dt>
          <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{item.id}</dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Type</dt>
          <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{item.case_type}</dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Status</dt>
          <dd style={{ fontSize: "0.95rem", color: "#374151", fontWeight: 600 }}>
            {item.status}
          </dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Priority</dt>
          <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{item.priority}</dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Assignee</dt>
          <dd style={{ fontSize: "0.95rem", color: "#374151" }}>
            {item.assignee_subject ?? "— (unassigned)"}
          </dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Customer reference</dt>
          <dd style={{ fontSize: "0.95rem", color: "#374151" }}>
            {item.customer_reference ?? "—"}
          </dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>SLA state</dt>
          <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{slaLabel}</dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Age</dt>
          <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{ageMinutes} min</dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Opened</dt>
          <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{item.opened_at}</dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Updated</dt>
          <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{item.updated_at}</dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Version</dt>
          <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{item.version}</dd>
          {item.resolved_at && (
            <>
              <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Resolved</dt>
              <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{item.resolved_at}</dd>
            </>
          )}
          {item.closed_at && (
            <>
              <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Closed</dt>
              <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{item.closed_at}</dd>
            </>
          )}
          {item.sla_due_at && (
            <>
              <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>SLA due</dt>
              <dd style={{ fontSize: "0.95rem", color: "#374151" }}>{item.sla_due_at}</dd>
            </>
          )}
        </dl>
      </section>

      <section style={{ marginBottom: "1.5rem" }}>
        <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
          Summary
        </h2>
        <p style={{ fontSize: "0.95rem", color: "#374151", whiteSpace: "pre-wrap" }}>
          {item.summary ?? "—"}
        </p>
      </section>

      <section style={{ marginBottom: "1.5rem" }}>
        <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
          Resolution note
        </h2>
        <p style={{ fontSize: "0.95rem", color: "#374151", whiteSpace: "pre-wrap" }}>
          {item.resolution_note ?? "—"}
        </p>
      </section>

      <section>
        <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
          Linked requests
        </h2>
        {item.linked_request_ids.length === 0 && (
          <p style={{ color: "#6b7280", fontSize: "0.9rem" }}>No linked operational requests.</p>
        )}
        {item.linked_request_ids.length > 0 && (
          <ul style={{ color: "#374151", paddingLeft: "1.25rem", margin: 0 }}>
            {item.linked_request_ids.map((rid) => (
              <li key={rid} style={{ marginBottom: "0.25rem" }}>
                <code style={{ fontSize: "0.9rem", fontFamily: "ui-monospace, SFMono-Regular, monospace" }}>
                  {rid}
                </code>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
