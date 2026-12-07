"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import { getDashboardCounts, type DashboardCounts } from "@/lib/api";

const TENANT_ID = "11111111-1111-1111-1111-111111111111";

const CASE_STATUSES = ["NEW", "ASSIGNED", "IN_PROGRESS", "PENDING_EXTERNAL_INPUT", "RESOLVED", "CLOSED"] as const;
const SLA_STATES = ["ON_TRACK", "BREACHED", "COMPLETED"] as const;
const AGE_BUCKETS = ["0_24h", "1_7d", "7d_plus"] as const;

const REQUEST_STATUSES = ["PENDING_APPROVAL", "APPROVED", "REJECTED", "CANCELLED"] as const;

export default function DashboardPage() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();

  const [counts, setCounts] = useState<DashboardCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      router.push("/login");
      return;
    }
    setLoading(true);
    setError(null);
    getDashboardCounts(TENANT_ID).then(
      (c) => {
        setCounts(c);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        if ((err as { status?: number }).status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load dashboard counts.");
      }
    );
  }, [router, isAuthenticated]);

  if (loading) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <p style={{ color: "#6b7280" }}>Loading dashboard…</p>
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

  if (!counts) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <p style={{ color: "#6b7280" }}>No dashboard data available.</p>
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
          → Cases
        </Link>
      </nav>

      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>Operations dashboard</h1>
      <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
        Tenant ID:{" "}
        <code style={{ background: "#f3f4f6", padding: "0.1rem 0.4rem", borderRadius: "0.25rem" }}>
          {TENANT_ID}
        </code>{" "}
        &nbsp;·&nbsp; Computed at{" "}
        <code style={{ background: "#f3f4f6", padding: "0.1rem 0.4rem", borderRadius: "0.25rem" }}>
          {counts.computed_at}
        </code>
      </p>

      <section style={{ marginBottom: "1.5rem" }}>
        <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
          Cases by status
        </h2>
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          {CASE_STATUSES.map((s) => {
            const n = counts.cases.by_status[s] ?? 0;
            return (
              <div
                key={s}
                style={{
                  border: "1px solid #e5e7eb",
                  borderRadius: "0.375rem",
                  padding: "0.75rem 1rem",
                  minWidth: "140px"
                }}
              >
                <div style={{ fontSize: "0.8rem", color: "#6b7280", textTransform: "lowercase" }}>
                  {s.replace(/_/g, " ")}
                </div>
                <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#111827" }}>{n}</div>
              </div>
            );
          })}
          <div
            style={{
              border: "1px solid #e5e7eb",
              borderRadius: "0.375rem",
              padding: "0.75rem 1rem",
              minWidth: "140px"
            }}
          >
            <div style={{ fontSize: "0.8rem", color: "#6b7280", textTransform: "lowercase" }}>total</div>
            <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#111827" }}>
              {counts.cases.total}
            </div>
          </div>
        </div>
      </section>

      <section style={{ marginBottom: "1.5rem" }}>
        <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
          Cases by SLA state
        </h2>
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          {SLA_STATES.map((s) => {
            const n = counts.cases.by_sla_state[s] ?? 0;
            return (
              <div
                key={s}
                style={{
                  border: "1px solid #e5e7eb",
                  borderRadius: "0.375rem",
                  padding: "0.75rem 1rem",
                  minWidth: "140px"
                }}
              >
                <div style={{ fontSize: "0.8rem", color: "#6b7280", textTransform: "lowercase" }}>
                  {s.replace(/_/g, " ")}
                </div>
                <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#111827" }}>{n}</div>
              </div>
            );
          })}
          <div
            style={{
              border: "1px solid #e5e7eb",
              borderRadius: "0.375rem",
              padding: "0.75rem 1rem",
              minWidth: "140px"
            }}
          >
            <div style={{ fontSize: "0.8rem", color: "#6b7280", textTransform: "lowercase" }}>
              no sla policy
            </div>
            <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#111827" }}>
              {counts.cases.by_sla_state["null"] ?? 0}
            </div>
          </div>
        </div>
      </section>

      <section style={{ marginBottom: "1.5rem" }}>
        <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
          Cases by age bucket
        </h2>
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          {AGE_BUCKETS.map((b) => {
            const n = counts.cases.by_age_bucket[b] ?? 0;
            const label = b === "0_24h" ? "0–24h" : b === "1_7d" ? "1–7 days" : "7+ days";
            return (
              <div
                key={b}
                style={{
                  border: "1px solid #e5e7eb",
                  borderRadius: "0.375rem",
                  padding: "0.75rem 1rem",
                  minWidth: "140px"
                }}
              >
                <div style={{ fontSize: "0.8rem", color: "#6b7280" }}>{label}</div>
                <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#111827" }}>{n}</div>
              </div>
            );
          })}
        </div>
      </section>

      <section>
        <h2 style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}>
          Operational requests by status
        </h2>
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          {REQUEST_STATUSES.map((s) => {
            const n = counts.operational_requests.by_status[s] ?? 0;
            return (
              <div
                key={s}
                style={{
                  border: "1px solid #e5e7eb",
                  borderRadius: "0.375rem",
                  padding: "0.75rem 1rem",
                  minWidth: "160px"
                }}
              >
                <div style={{ fontSize: "0.8rem", color: "#6b7280", textTransform: "lowercase" }}>
                  {s.replace(/_/g, " ")}
                </div>
                <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#111827" }}>{n}</div>
              </div>
            );
          })}
          <div
            style={{
              border: "1px solid #e5e7eb",
              borderRadius: "0.375rem",
              padding: "0.75rem 1rem",
              minWidth: "160px"
            }}
          >
            <div style={{ fontSize: "0.8rem", color: "#6b7280", textTransform: "lowercase" }}>total</div>
            <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#111827" }}>
              {counts.operational_requests.total}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
