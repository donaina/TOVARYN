"use client";

import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/components/auth-provider";
import { listCustomerAccounts, type AccountSummary } from "@/lib/api";

export default function CustomerAccountsPage() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();
  const params = useParams();
  const customerId = params.customerId as string | undefined;

  if (!isAuthenticated) {
    router.push("/login");
    return null;
  }

  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!customerId) {
      setError("Missing customer ID.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setNotFound(false);
    listCustomerAccounts(customerId).then(
      (list) => {
        setAccounts(list);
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
        setError(err instanceof Error ? err.message : "Failed to load accounts.");
      }
    );
  }, [customerId, router]);

  if (loading) {
    return (
      <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
        <p style={{ color: "#6b7280" }}>Loading accounts…</p>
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

      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>Linked accounts</h1>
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

      {accounts.length === 0 && (
        <div style={{ color: "#6b7280", padding: "1rem" }}>
          No linked accounts found for this customer.
        </div>
      )}

      {accounts.length > 0 && (
        <>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "2px solid #e5e7eb" }}>
                  <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Account</th>
                  <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Masked number</th>
                  <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Product</th>
                  <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Currency</th>
                  <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Status</th>
                  <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Source</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => (
                  <tr key={account.id} style={{ borderBottom: "1px solid #f3f4f6" }}>
                    <td style={{ padding: "0.75rem", fontSize: "0.95rem" }}>
                      <code
                        style={{
                          background: "#f3f4f6",
                          padding: "0.1rem 0.4rem",
                          borderRadius: "0.25rem",
                        }}
                      >
                        {account.id}
                      </code>
                    </td>
                    <td
                      style={{
                        padding: "0.75rem",
                        fontSize: "0.95rem",
                        fontFamily: "ui-monospace, SFMono-Regular, monospace",
                      }}
                    >
                      {account.masked_account_number}
                    </td>
                    <td style={{ padding: "0.75rem", fontSize: "0.95rem" }}>
                      {account.product_name ?? "—"}
                    </td>
                    <td style={{ padding: "0.75rem", fontSize: "0.95rem" }}>
                      {account.currency ?? "—"}
                    </td>
                    <td style={{ padding: "0.75rem", fontSize: "0.95rem" }}>
                      {account.status ?? "—"}
                    </td>
                    <td style={{ padding: "0.75rem", fontSize: "0.875rem", color: "#6b7280" }}>
                      {account.source.system}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ marginTop: "0.75rem", fontSize: "0.875rem", color: "#6b7280" }}>
            Account numbers are masked as received from the core banking adapter.
          </p>
        </>
      )}
    </div>
  );
}
