"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import { listCases, type CaseWire } from "@/lib/api";

const TENANT_ID = "11111111-1111-1111-1111-111111111111";

const CASE_STATUSES = ["NEW", "ASSIGNED", "IN_PROGRESS", "PENDING_EXTERNAL_INPUT", "RESOLVED", "CLOSED"];

export default function CaseListPage() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();

  const [items, setItems] = useState<CaseWire[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState({ status: "", case_type: "", assignee_subject: "" });
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) {
      router.push("/login");
      return;
    }
    setLoading(true);
    setError(null);
    listCases(TENANT_ID, {
      status: filters.status || undefined,
      case_type: filters.case_type || undefined,
      assignee_subject: filters.assignee_subject || undefined
    }).then(
      (page) => {
        setItems(page.items);
        setNextCursor(page.next_cursor);
        setHasMore(page.has_more);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        if ((err as { status?: number }).status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load cases.");
      }
    );
  }, [router, isAuthenticated, filters]);

  const loadMore = () => {
    if (!nextCursor || !hasMore) return;
    setLoading(true);
    listCases(TENANT_ID, {
      status: filters.status || undefined,
      case_type: filters.case_type || undefined,
      assignee_subject: filters.assignee_subject || undefined,
      cursor: nextCursor
    }).then(
      (page) => {
        setItems((prev) => [...prev, ...page.items]);
        setNextCursor(page.next_cursor);
        setHasMore(page.has_more);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        setError(err instanceof Error ? err.message : "Failed to load more cases.");
      }
    );
  };

  if (loading) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <p style={{ color: "#6b7280" }}>Loading cases…</p>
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

  return (
    <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
      <nav style={{ marginBottom: "1.5rem" }}>
        <Link
          href="/dashboard"
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          ← Dashboard
        </Link>
        <span style={{ marginLeft: "0.5rem", color: "#6b7280" }}>·</span>
        <Link
          href="/cases/create"
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          Create case
        </Link>
      </nav>

      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>Cases</h1>
      <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
        Tenant ID: <code style={{ background: "#f3f4f6", padding: "0.1rem 0.4rem", borderRadius: "0.25rem" }}>{TENANT_ID}</code>
      </p>

      <div
        style={{
          display: "flex",
          gap: "0.75rem",
          marginBottom: "1rem",
          alignItems: "center",
          flexWrap: "wrap"
        }}
      >
        {CASE_STATUSES.map((status) => (
          <button
            key={status}
            onClick={() =>
              setFilters((prev) => ({ ...prev, status: prev.status === status ? "" : status }))
            }
            style={{
              padding: "0.25rem 0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              background: filters.status === status ? "#111827" : "#ffffff",
              color: filters.status === status ? "#ffffff" : "#374151",
              fontSize: "0.85rem",
              cursor: "pointer"
            }}
          >
            {status}
          </button>
        ))}
      </div>

      {items.length === 0 && (
        <div style={{ color: "#6b7280", padding: "1rem" }}>
          No cases found for this tenant.
        </div>
      )}

      {items.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: "1.5rem" }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "2px solid #e5e7eb" }}>
              <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Case ID</th>
              <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Type</th>
              <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Status</th>
              <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Priority</th>
              <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Assignee</th>
              <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>SLA</th>
              <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Age</th>
              <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Created</th>
              <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} style={{ borderBottom: "1px solid #e5e7eb" }}>
                <td style={{ padding: "0.5rem", fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: "0.9rem" }}>
                  {item.id}
                </td>
                <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>{item.case_type}</td>
                <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>
                  <span
                    style={{
                      display: "inline-block",
                      padding: "0.125rem 0.5rem",
                      borderRadius: "0.25rem",
                      background: "#e5e7eb",
                      color: "#111827",
                      fontSize: "0.8rem",
                      fontWeight: 600
                    }}
                  >
                    {item.status}
                  </span>
                </td>
                <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>{item.priority}</td>
                <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>{item.assignee_subject ?? "—"}</td>
                <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>{item.sla_state ?? "—"}</td>
                <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>{Math.round(item.age_ms / 1000 / 60)} min</td>
                <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>{item.opened_at}</td>
                <td style={{ padding: "0.5rem" }}>
                  <Link
                    href={`/cases/${item.id}`}
                    style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.9rem" }}
                  >
                    View
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {hasMore && nextCursor && (
        <button
          onClick={loadMore}
          disabled={loading}
          style={{
            padding: "0.5rem 1rem",
            border: "1px solid #d1d5db",
            borderRadius: "0.375rem",
            background: loading ? "#9ca3af" : "#111827",
            color: "#ffffff",
            fontSize: "0.9rem",
            cursor: loading ? "not-allowed" : "pointer"
          }}
        >
          {loading ? "Loading…" : "Load more"}
        </button>
      )}
    </div>
  );
}
