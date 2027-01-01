"use client";

// One customer: who they are, their accounts, cases and requests.

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { Documents } from "@/components/documents";
import { useLoad, useStaff } from "@/components/hooks";
import { useColleagues } from "@/components/staff";
import { Alert, Pair, Sign, errorText, requestState } from "@/components/ui";
import {
  listCases,
  listCustomerAccounts,
  listOperationalRequests,
  readCustomer,
  readCustomerRelationship,
  requestTypeLabel,
  type AccountSummary,
  type CasePage,
  type CustomerDetail,
  type CustomerRelationship,
  type OperationalRequestQueueItem,
} from "@/lib/api";
import { masked, when, words } from "@/lib/format";

/** The API lists oldest first; read a customer's whole history, up to this many. */
const REQUESTS_MAX = 500;

async function customerRequests(tenantId: string, customerId: string) {
  const items: OperationalRequestQueueItem[] = [];
  let cursor: string | undefined;
  do {
    const page = await listOperationalRequests(tenantId, { customer_reference: customerId, limit: 100, cursor });
    items.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor && items.length < REQUESTS_MAX);
  return { items: items.reverse(), complete: !cursor };
}

function Accounts({ customerId }: { customerId: string }) {
  const { data, loading, error } = useLoad<AccountSummary[]>(customerId, () => listCustomerAccounts(customerId), "The accounts could not be loaded.");
  return (
    <section id="accounts">
      <h2>Accounts</h2>
      {loading && <p className="muted" style={{ marginTop: 12 }}>Loading accounts…</p>}
      {error && <Alert>{error}</Alert>}
      {data?.length === 0 && <p className="muted" style={{ marginTop: 12 }}>No accounts yet.</p>}
      {data && data.length > 0 && (
        <>
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th scope="col">Product</th><th scope="col">Number</th><th scope="col">Currency</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {data.map((a) => (
                  <tr key={a.id}>
                    <th scope="row">{a.product_name ?? "Account"}</th>
                    <td className="mono">{masked(a.masked_account_number)}</td>
                    <td>{a.currency ?? "Not given"}</td>
                    <td>{a.status ? words(a.status) : "Not given"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small" style={{ marginTop: 14 }}>From the core banking system, read {when(data[0].source.as_of)}.</p>
        </>
      )}
    </section>
  );
}

function Requests({ tenantId, customerId }: { tenantId: string; customerId: string }) {
  const { data, loading, error } = useLoad(
    `${tenantId}/${customerId}`,
    () => customerRequests(tenantId, customerId),
    "The requests could not be loaded."
  );
  return (
    <section id="requests" className="side">
      <h2>Requests</h2>
      {loading && <p className="muted" style={{ marginTop: 12 }}>Loading requests…</p>}
      {error && <Alert>{error}</Alert>}
      {data?.items.length === 0 && <p className="muted" style={{ marginTop: 12 }}>No requests about this customer yet.</p>}
      {data?.items.map((r) => (
        <div key={r.id} className="request-line">
          <Sign status={r.status} size={24} />
          <div>
            <Link href={`/operational-requests/${r.id}`}>{requestTypeLabel(r.request_type)}</Link>
            <div className="muted small">{requestState(r.status, r.outcome_status)}, {when(r.updated_at)}</div>
          </div>
        </div>
      ))}
      {data && !data.complete && <p className="muted small" style={{ marginTop: 12 }}>Only the first {REQUESTS_MAX} requests are shown.</p>}
      {data && data.items.length > 0 && (
        <p className="muted small" style={{ marginTop: 14 }}>A full square means two people signed. An empty half has no approval.</p>
      )}
    </section>
  );
}

function Cases({ tenantId, customerId }: { tenantId: string; customerId: string }) {
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const query = { customer_reference: customerId, limit: 25 };
  const { data, loading, error, setData } = useLoad<CasePage>(
    `${tenantId}/${customerId}`,
    () => listCases(tenantId, query),
    "The cases could not be loaded."
  );
  const loadMore = () => {
    if (!data?.next_cursor) return;
    setMore({ busy: true, error: null });
    listCases(tenantId, { ...query, cursor: data.next_cursor }).then(
      (page) => {
        setData((d) => ({ ...page, items: [...(d?.items ?? []), ...page.items] }));
        setMore({ busy: false, error: null });
      },
      (err) => setMore({ busy: false, error: errorText(err, "More cases could not be loaded.") })
    );
  };
  return (
    <section id="cases" className="section">
      <h2>Cases</h2>
      {loading && <p className="muted" style={{ marginTop: 12 }}>Loading cases…</p>}
      {error && <Alert>{error}</Alert>}
      {data?.items.length === 0 && <p className="muted" style={{ marginTop: 12 }}>No cases about this customer that you can see.</p>}
      {data && data.items.length > 0 && (
        <div className="table-scroll">
          <table className="table">
            <thead><tr><th scope="col">Case</th><th scope="col">Status</th><th scope="col">Opened</th></tr></thead>
            <tbody>
              {data.items.map((c) => (
                <tr key={c.id}>
                  <th scope="row"><Link href={`/cases/${c.id}`}>{c.summary ?? words(c.case_type)}</Link></th>
                  <td>{words(c.status)}</td>
                  <td>{when(c.opened_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.next_cursor && (
        <button type="button" className="btn" style={{ marginTop: 16 }} onClick={loadMore} disabled={more.busy}>{more.busy ? "Loading…" : "Load more"}</button>
      )}
      {more.error && <Alert>{more.error}</Alert>}
    </section>
  );
}

/** What TOVARYN itself holds, when the core banking system cannot show the customer. */
function WithoutCore({ tenantId, record, gone }: { tenantId: string; record: CustomerRelationship; gone: boolean }) {
  const { can } = useStaff();
  const { nameOf } = useColleagues();
  const id = record.customer_id;
  return (
    <>
      <div className="head">
        <div>
          <h1>{record.name ?? `Customer ${id}`}</h1>
          <p className="muted" style={{ marginTop: 6 }}>
            Number <span className="mono">{id}</span>.{record.name !== null && record.name_as_of !== null && ` Name as read from the core banking system ${when(record.name_as_of)}.`}
          </p>
        </div>
        {can("case.create") && !gone && (
          <div className="row"><Link href={`/cases/create?customer=${encodeURIComponent(id)}`} className="btn primary">Open a case</Link></div>
        )}
      </div>
      <Alert>
        {gone
          ? "The core banking system no longer has a customer with this number. What was recorded in TOVARYN is kept below."
          : "The core banking system could not be read, so the status, phone number, accounts and any documents are missing. What was recorded in TOVARYN is below. Try again later for the rest."}
      </Alert>
      <div className="profile">
        <div className="wide">
          <section id="looked-after">
            <h2>Looked after by</h2>
            {record.branch === null && record.manager_subject === null
              ? <p className="muted" style={{ marginTop: 12 }}>Nobody has been chosen yet.</p>
              : (
                <dl className="pairs">
                  <Pair label="Relationship manager">{record.manager_subject === null ? "None" : nameOf(record.manager_subject)}</Pair>
                  <Pair label="Branch">{record.branch?.label ?? "None"}</Pair>
                  {record.since !== null && <Pair label="Since">{when(record.since)}</Pair>}
                </dl>
              )}
          </section>
          {can("case.view") && <Cases tenantId={tenantId} customerId={id} />}
        </div>
        {can("request.view") && <Requests tenantId={tenantId} customerId={id} />}
      </div>
    </>
  );
}

export default function CustomerPage() {
  const { tenantId, can } = useStaff();
  const customerId = useParams().customerId as string;
  const { data: customer, loading, error, status } = useLoad<CustomerDetail>(
    tenantId === null ? null : customerId,
    () => readCustomer(customerId),
    "This customer could not be loaded."
  );
  // Asked only when the core banking system failed (503) or has no such customer (404).
  const missing = status === 503 || status === 404;
  const { data: record, loading: looking } = useLoad<CustomerRelationship>(
    tenantId !== null && missing && can("crm.view") ? `${tenantId}/${customerId}` : null,
    () => readCustomerRelationship(tenantId as string, customerId),
    "TOVARYN's record of this customer could not be loaded."
  );
  if (tenantId === null) return null;

  const back = <Link href="/customers" className="back">Back to search</Link>;
  if (loading || looking) return <div className="page">{back}<p className="muted">Loading customer…</p></div>;
  if (missing && record?.recorded) {
    return <div className="page">{back}<WithoutCore tenantId={tenantId} record={record} gone={status === 404} /></div>;
  }
  if (status === 404) {
    return <div className="page">{back}<h1>Customer not found</h1><p className="muted">There is no customer with number {customerId}.</p></div>;
  }
  if (customer === null) return <div className="page">{back}<Alert>{error}</Alert></div>;

  const base = `/customers/${encodeURIComponent(customer.id)}`;
  return (
    <div className="page">
      {back}
      <div className="head">
        <div>
          <h1>{customer.display_name}</h1>
          <p className="muted" style={{ marginTop: 6 }}>
            {customer.status ? `${words(customer.status)} customer` : "Customer"}, number <span className="mono">{customer.id}</span>. {customer.phone_masked ? `Phone ${masked(customer.phone_masked)}` : "No phone number recorded"}
          </p>
        </div>
        <div className="row">
          {can("request.create") && (
            <>
              <Link href={`${base}/phone-change-requests/create`} className="btn">Change phone number</Link>
              <Link href={`${base}/savings-applications/create`} className="btn">Apply for savings</Link>
            </>
          )}
          {can("case.create") && <Link href={`/cases/create?customer=${encodeURIComponent(customer.id)}`} className="btn primary">Open a case</Link>}
        </div>
      </div>

      {customer.source.stale && (
        <Alert>These details are from {when(customer.source.as_of)} and may be out of date.</Alert>
      )}

      <div className="profile">
        <div className="wide">
          <Accounts customerId={customer.id} />
          {can("case.view") && <Cases tenantId={tenantId} customerId={customer.id} />}
          <Documents type="CUSTOMER" id={customer.id} />
          {(customer.identifiers?.length ?? 0) > 0 && (
            <section className="section">
              <h2>Identifiers</h2>
              <dl className="pairs">
                {customer.identifiers?.map((i) => (
                  <Pair key={`${i.type}-${i.masked_value}`} label={words(i.type)}><span className="mono">{masked(i.masked_value)}</span></Pair>
                ))}
              </dl>
            </section>
          )}
          {(customer.operational_context?.length ?? 0) > 0 && (
            <section className="section">
              <h2>Notes from the core banking system</h2>
              <p style={{ marginTop: 10 }}>{customer.operational_context?.join(", ")}</p>
            </section>
          )}
        </div>
        {can("request.view") && <Requests tenantId={tenantId} customerId={customer.id} />}
      </div>
    </div>
  );
}
