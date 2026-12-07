"use client";

import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/components/auth-provider";
import { readCustomer, type CustomerDetail } from "@/lib/api";

export default function CustomerDetailPage() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();
  const params = useParams();
  const customerId = params.customerId as string | undefined;

  if (!isAuthenticated) {
    router.push("/login");
    return null;
  }

  const [customer, setCustomer] = useState<CustomerDetail | null>(null);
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
  }, [customerId, router]);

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

  if (!customer) {
    return null;
  }

  return (
    <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
      <nav style={{ marginBottom: "1.5rem" }}>
        <Link
          href="/customers"
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          ← Back to search
        </Link>
        <span style={{ marginLeft: "0.5rem", color: "#6b7280" }}>·</span>
        <Link
          href={`/customers/${customer.id}/accounts`}
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          Linked accounts
        </Link>
        <span style={{ marginLeft: "0.5rem", color: "#6b7280" }}>·</span>
        <Link
          href={`/customers/${customer.id}/phone-change-requests/create`}
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          Request phone change
        </Link>
        <span style={{ marginLeft: "0.5rem", color: "#6b7280" }}>·</span>
        <Link
          href={`/customers/${customer.id}/savings-applications/create`}
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          Apply for savings account
        </Link>
        <span style={{ marginLeft: "0.5rem", color: "#6b7280" }}>·</span>
        <Link
          href={`/customers/${customer.id}/savings-applications`}
          style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.95rem" }}
        >
          Savings applications
        </Link>
      </nav>

      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>
        {customer.display_name}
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
          {customer.id}
        </code>
      </p>

      <section style={{ marginBottom: "1.5rem" }}>
        <h2
          style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}
        >
          Source attribution
        </h2>
        <dl
          style={{
            display: "grid",
            gridTemplateColumns: "140px 1fr",
            gap: "0.5rem",
          }}
        >
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>System</dt>
          <dd style={{ fontSize: "0.95rem" }}>{customer.source.system}</dd>
          <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>Observed at</dt>
          <dd style={{ fontSize: "0.95rem" }}>{customer.source.as_of}</dd>
          {customer.source.stale && (
            <>
              <dt style={{ color: "#6b7280", fontSize: "0.875rem" }}>
                Freshness
              </dt>
              <dd
                style={{
                  color: "#991b1b",
                  fontSize: "0.9rem",
                  fontWeight: 500,
                }}
              >
                Stale
              </dd>
            </>
          )}
        </dl>
      </section>

      {customer.status && (
        <section style={{ marginBottom: "1.5rem" }}>
          <h2
            style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}
          >
            Status
          </h2>
          <p style={{ fontSize: "0.95rem", color: "#374151" }}>
            {customer.status}
          </p>
        </section>
      )}

      {customer.operational_context && customer.operational_context.length > 0 && (
        <section style={{ marginBottom: "1.5rem" }}>
          <h2
            style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}
          >
            Operational context
          </h2>
          <ul
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "0.5rem",
              listStyle: "none",
              padding: 0,
              margin: 0,
            }}
          >
            {customer.operational_context.map((ctx) => (
              <li
                key={ctx}
                style={{
                  background: "#e5e7eb",
                  color: "#111827",
                  padding: "0.25rem 0.6rem",
                  borderRadius: "0.375rem",
                  fontSize: "0.875rem",
                }}
              >
                {ctx}
              </li>
            ))}
          </ul>
        </section>
      )}

      {customer.identifiers && customer.identifiers.length > 0 && (
        <section>
          <h2
            style={{ fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 }}
          >
            Identifiers
          </h2>
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {customer.identifiers.map((id) => (
              <li
                key={`${id.type}-${id.masked_value}`}
                style={{ marginBottom: "0.375rem" }}
              >
                <span
                  style={{
                    display: "inline-block",
                    minWidth: 100,
                    color: "#6b7280",
                    fontSize: "0.875rem",
                  }}
                >
                  {id.type}
                </span>
                <span
                  style={{
                    fontFamily: "ui-monospace, SFMono-Regular, monospace",
                    fontSize: "0.9rem",
                  }}
                >
                  {id.masked_value}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
