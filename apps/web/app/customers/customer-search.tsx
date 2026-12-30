"use client";

import { useCallback, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { searchCustomers, type CustomerSearchResponse } from "@/lib/api";

export default function CustomerSearch() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [limit, setLimit] = useState(Number(searchParams.get("limit")) || 20);
  const [cursor, setCursor] = useState(searchParams.get("cursor") ?? undefined);
  const [results, setResults] = useState<CustomerSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  const search = useCallback(async () => {
    if (!query.trim()) {
      setError("Please enter a search term.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const page = await searchCustomers(query, { limit, cursor: cursor ?? undefined });
      setResults(page);
      setNextCursor(page.next_cursor);
    } catch (err) {
      if (err instanceof Error && (err as { status?: number }).status === 401) {
        router.push("/login");
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Failed to search customers. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, [query, limit, cursor, router]);

  // Initial search on mount if query present
  useEffect(() => {
    if (query.trim()) {
      search();
    }
  }, [search, query]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCursor(undefined);
    search();
  };

  const handleLoadMore = () => {
    if (!nextCursor || loading) return;
    setLoading(true);
    setError(null);
    searchCustomers(query, { limit, cursor: nextCursor }).then(
      (page) => {
        setResults((prev) => ({
          items: [...(prev?.items ?? []), ...page.items],
          next_cursor: page.next_cursor,
        }));
        setNextCursor(page.next_cursor);
        setLoading(false);
      },
      (err) => {
        setError(err instanceof Error ? err.message : "Failed to load more.");
        setLoading(false);
      }
    );
  };

  return (
    <div style={{ maxWidth: "900", margin: "0 auto", padding: "0 1rem 3rem" }}>
      <h1 style={{ fontSize: "1.5rem", marginBottom: "0.5rem" }}>Customer search</h1>
      <p style={{ color: "#6b7280", marginBottom: "1.5rem" }}>
        Search authorized customers by name or identifier. Results come from the
        core banking adapter; masked identifiers are shown as received.
      </p>

      <form
        onSubmit={handleSubmit}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "0.75rem",
          marginBottom: "1.5rem",
        }}
      >
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "end" }}>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Customer name or ID"
            style={{
              flex: 1,
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              boxSizing: "border-box",
            }}
          />
          <input
            type="number"
            value={limit}
            onChange={(e) => setLimit(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
            min="1"
            max="100"
            placeholder="Limit"
            style={{
              width: "90px",
              padding: "0.5rem",
              border: "1px solid #d1d5db",
              borderRadius: "0.375rem",
              fontSize: "0.9rem",
              boxSizing: "border-box",
            }}
          />
          <button
            type="submit"
            disabled={loading}
            style={{
              background: "#111827",
              color: "#ffffff",
              border: "none",
              padding: "0.5rem 1rem",
              borderRadius: "0.375rem",
              fontSize: "0.95rem",
              cursor: loading ? "not-allowed" : "pointer",
              opacity: loading ? 0.6 : 1,
            }}
          >
            {loading ? "Searching…" : "Search"}
          </button>
        </div>
      </form>

      {error && (
        <div
          style={{
            background: "#fef2f2",
            border: "1px solid #fee2e2",
            color: "#991b1b",
            padding: "0.75rem",
            borderRadius: "0.375rem",
            marginBottom: "1rem",
            fontSize: "0.95rem",
          }}
        >
          {error}
        </div>
      )}

      {loading && !results && (
        <p style={{ color: "#6b7280" }}>Searching…</p>
      )}

      {results && results.items.length === 0 && !error && !loading && (
        <div style={{ color: "#6b7280", padding: "1rem" }}>
          No customers found matching your search.
        </div>
      )}

      {results && results.items.length > 0 && (
        <>
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                marginBottom: "1rem",
              }}
            >
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "2px solid #e5e7eb" }}>
                  <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Customer</th>
                  <th
                    style={{
                      padding: "0.5rem",
                      fontSize: "0.875rem",
                      color: "#6b7280",
                      textAlign: "right",
                    }}
                  >
                    Masked ID
                  </th>
                  <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280" }}>Source</th>
                  <th style={{ padding: "0.5rem", fontSize: "0.875rem", color: "#6b7280", textAlign: "right" }}>&nbsp;</th>
                </tr>
              </thead>
              <tbody>
                {results.items.map((customer) => (
                  <tr key={customer.id} style={{ borderBottom: "1px solid #f3f4f6" }}>
                    <td style={{ padding: "0.75rem", fontSize: "0.95rem" }}>
                      <Link
                        href={`/customers/${customer.id}`}
                        style={{ color: "#2563eb", textDecoration: "none", fontWeight: 500 }}
                      >
                        {customer.display_name}
                      </Link>
                    </td>
                    <td
                      style={{
                        padding: "0.75rem",
                        fontSize: "0.875rem",
                        color: "#6b7280",
                        textAlign: "right",
                      }}
                    >
                      {customer.identifiers?.[0]?.masked_value ?? "—"}
                    </td>
                    <td style={{ padding: "0.75rem", fontSize: "0.875rem", color: "#6b7280" }}>
                      {customer.source.system}
                    </td>
                    <td style={{ padding: "0.75rem", textAlign: "right" }}>
                      <Link
                        href={`/customers/${customer.id}/accounts`}
                        style={{ color: "#2563eb", textDecoration: "none", fontSize: "0.875rem" }}
                      >
                        Accounts
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {results.next_cursor && (
            <button
              onClick={handleLoadMore}
              disabled={loading}
              style={{
                background: "#f3f4f6",
                color: "#111827",
                border: "1px solid #d1d5db",
                padding: "0.5rem 1rem",
                borderRadius: "0.375rem",
                fontSize: "0.9rem",
                cursor: loading ? "not-allowed" : "pointer",
              }}
            >
              {loading ? "Loading…" : "Load more"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
