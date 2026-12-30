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
                {["Request", "Submitted", "Assigned to", "Request ID"].map((title) => (
                  <th key={title} style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>{title}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} style={{ borderBottom: "1px solid #e5e7eb", fontSize: "0.9rem" }}>
                  <td style={{ padding: "0.5rem" }}>
                    <Link href={`/operational-requests/${item.id}`} style={{ color: "#2563eb", textDecoration: "none" }}>
                      {requestTypeLabel(item.request_type)}
                    </Link>
                  </td>
                  <td style={{ padding: "0.5rem" }}>{new Date(item.created_at).toLocaleString()}</td>
                  <td style={{ padding: "0.5rem" }}>{item.assignee_subject ?? "Nobody"}</td>
                  <td style={{ padding: "0.5rem", color: "#6b7280" }}>{item.id}</td>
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
