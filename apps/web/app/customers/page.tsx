"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { useStaff } from "@/components/hooks";
import { Alert, Field, errorText, isSignedOut } from "@/components/ui";
import { searchCustomers, type CustomerSearchResponse } from "@/lib/api";

// Kept in memory only, so "Back to search" returns to the same results without
// putting a customer's name in the address bar or in browser storage.
let last: { query: string; results: CustomerSearchResponse } | null = null;

export default function CustomersPage() {
  const { tenantId, can } = useStaff();
  const router = useRouter();
  const [query, setQuery] = useState(last?.query ?? "");
  const [found, setFound] = useState(last);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  useEffect(() => { last = found; }, [found]);

  if (tenantId === null) return null;

  const run = (text: string, cursor?: string) => {
    const ticket = ++latest.current;
    setBusy(true);
    setError(null);
    searchCustomers(text, { cursor }).then(
      (page) => {
        if (ticket !== latest.current) return;
        setFound((f) => ({
          query: text,
          results: cursor && f ? { items: [...f.results.items, ...page.items], next_cursor: page.next_cursor } : page
        }));
        setBusy(false);
      },
      (err) => {
        if (ticket !== latest.current) return;
        setBusy(false);
        if (isSignedOut(err)) {
          router.push("/login");
          return;
        }
        setError(errorText(err, "The search did not work. Try again."));
      }
    );
  };

  const items = found?.results.items ?? [];

  return (
    <div className="page">
      <div className="head">
        <h1>Find a customer</h1>
        {can("request.create") && <Link href="/onboarding/clients/create" className="btn">New customer</Link>}
      </div>
      <form
        className="search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const text = query.trim();
          if (text) run(text);
          else setError("Type a name or customer number first.");
        }}
      >
        <Field id="q" label="Name or customer number" value={query} onChange={setQuery} />
        <button type="submit" className="btn primary" disabled={busy}>{busy ? "Searching…" : "Search"}</button>
      </form>

      {error && <Alert>{error}</Alert>}

      {found && items.length === 0 && (
        <p className="section muted">No customer matches “{found.query}”. Check the spelling, or search by customer number.</p>
      )}
      {items.length > 0 && (
        <div className="section">
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th scope="col">Customer</th><th scope="col">Account number</th></tr></thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id}>
                    <th scope="row"><Link href={`/customers/${encodeURIComponent(c.id)}`}>{c.display_name}</Link></th>
                    <td className="mono">{c.identifiers?.[0]?.masked_value ?? "None"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {found?.results.next_cursor && (
            <button type="button" className="btn" style={{ marginTop: 20 }} disabled={busy} onClick={() => run(found.query, found.results.next_cursor ?? undefined)}>
              {busy ? "Loading…" : "Load more"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
