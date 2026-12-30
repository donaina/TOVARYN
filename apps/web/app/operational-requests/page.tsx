"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import {
  listOperationalRequests,
  requestTypeLabel,
  type OperationalRequestQueueItem,
} from "@/lib/api";

export default function OperationalRequestsQueuePage() {
  const { isAuthenticated, tenantId } = useAuth();
  const router = useRouter();

  const [items, setItems] = useState<OperationalRequestQueueItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated || tenantId === null) {
      router.push("/login");
      return;
    }
    setLoading(true);
    setError(null);
    listOperationalRequests(tenantId, { status: "PENDING_APPROVAL" }).then(
      (page) => {
        setItems(page.items);
        setNextCursor(page.next_cursor);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        if ((err as { status?: number }).status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load request queue.");
      }
    );
  }, [router, isAuthenticated, tenantId]);

  const loadMore = () => {
    if (nextCursor === null || tenantId === null) return;
    setLoadingMore(true);
    listOperationalRequests(tenantId, { status: "PENDING_APPROVAL", cursor: nextCursor }).then(
      (page) => {
        setItems((current) => [...current, ...page.items]);
        setNextCursor(page.next_cursor);
        setLoadingMore(false);
      },
      (err) => {
        setLoadingMore(false);
        setError(err instanceof Error ? err.message : "Failed to load more requests.");
      }
    );
  };

  if (loading) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <p style={{ color: "#6b7280" }}>Loading request queue…</p>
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

  return (
    <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>
        Request approval queue
      </h1>
      <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
        Requests waiting for a decision, oldest first. You cannot decide a
        request you submitted yourself.
      </p>

      {items.length === 0 && (
        <div style={{ color: "#6b7280", padding: "1rem" }}>
          No pending approval requests.
        </div>
      )}

      {items.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: "1.5rem" }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "2px solid #e5e7eb" }}>
                <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>
                  Request ID
                </th>
                <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>
                  Status
                </th>
                <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>
                  Outcome status
                </th>
                <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>
                  Request type
                </th>
                <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>
                  Version
                </th>
                <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>
                  Assignee
                </th>
                <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>
                  Created
                </th>
                <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr
                  key={item.id}
                  style={{ borderBottom: "1px solid #e5e7eb" }}
                >
                  <td style={{ padding: "0.5rem", fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: "0.9rem" }}>
                    {item.id}
                  </td>
                  <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>
                    <span
                      style={{
                        display: "inline-block",
                        padding: "0.125rem 0.5rem",
                        borderRadius: "0.25rem",
                        background: "#e5e7eb",
                        color: "#111827",
                        fontSize: "0.8rem",
                        fontWeight: 600,
                      }}
                    >
                      {item.status}
                    </span>
                  </td>
                  <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>
                    <span style={{ color: "#6b7280" }}>{item.outcome_status}</span>
                  </td>
                  <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>{requestTypeLabel(item.request_type)}</td>
                  <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>{item.version}</td>
                  <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>
                    {item.assignee_subject ?? "—"}
                  </td>
                  <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>{item.created_at}</td>
                  <td style={{ padding: "0.5rem" }}>
                    <Link
                      href={`/operational-requests/${item.id}`}
                      style={{
                        color: "#2563eb",
                        textDecoration: "none",
                        fontSize: "0.9rem",
                      }}
                    >
                      View details
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {nextCursor !== null && (
        <button type="button" onClick={loadMore} disabled={loadingMore} style={{ padding: "0.5rem 1rem" }}>
          {loadingMore ? "Loading…" : "Load more"}
        </button>
      )}
    </div>
  );
}
