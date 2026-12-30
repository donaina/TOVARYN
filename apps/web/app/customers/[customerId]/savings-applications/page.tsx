"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import {
  listOperationalRequests,
  type OperationalRequestQueueItem,
} from "@/lib/api";

export default function CustomerSavingsApplicationsPage() {
  const { isAuthenticated, tenantId } = useAuth();
  const router = useRouter();
  const params = useParams();
  const customerId = params.customerId as string | undefined;

  const [items, setItems] = useState<OperationalRequestQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated || tenantId === null) {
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
    // Savings applications use request_type "SAVINGS_APPLICATION".
    listOperationalRequests(tenantId, {
      request_type: "SAVINGS_APPLICATION",
    }).then(
      (page) => {
        setItems(page.items);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        if ((err as { status?: number }).status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load savings applications.");
      }
    );
  }, [customerId, router, isAuthenticated, tenantId]);

  if (loading) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <p style={{ color: "#6b7280" }}>Loading savings applications…</p>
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
      <nav style={{ marginBottom: "1.5rem" }}>
        <Link
          href={`/customers/${customerId}`}
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          ← Back to customer
        </Link>
        <span style={{ marginLeft: "0.5rem", color: "#6b7280" }}>·</span>
        <Link
          href="/customers"
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          Back to search
        </Link>
      </nav>

      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>
        Savings applications
      </h1>
      <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
        Customer ID:{" "}
        <code
          style={{
            background: "#f3f4f6",
            padding: "0.1rem 0.4rem",
            borderRadius: "0.25rem",
          }}
        >
          {customerId}
        </code>
      </p>

      {items.length === 0 && (
        <div style={{ color: "#6b7280", padding: "1rem" }}>
          No savings applications found for this customer.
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
                  Workflow status
                </th>
                <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>
                  Outcome status
                </th>
                <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>
                  Version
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
                  <td style={{ padding: "0.5rem", fontSize: "0.9rem" }}>{item.version}</td>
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
                      View status history
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
