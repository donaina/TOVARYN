"use client";

// Home: what is waiting, what is unconfirmed, and how cases stand.

import Link from "next/link";

import { useCustomerNames } from "@/components/customer-names";
import { useLoad, useStaff } from "@/components/hooks";
import { Alert, requestName } from "@/components/ui";
import { useUnconfirmed } from "@/components/unconfirmed";
import {
  getDashboardCounts,
  listCases,
  listOperationalRequests,
  requestTypeLabel,
  type CasePage,
  type DashboardCounts,
  type OperationalRequestPage,
} from "@/lib/api";
import { plural, when, words } from "@/lib/format";

const OPEN = ["NEW", "ASSIGNED", "IN_PROGRESS", "PENDING_EXTERNAL_INPUT"] as const;
const AGES = [["0_24h", "Up to a day"], ["1_7d", "1 to 7 days"], ["7d_plus", "Over 7 days"]] as const;
const REQUEST_STATUSES = ["PENDING_APPROVAL", "APPROVED", "REJECTED", "CANCELLED"] as const;
const CASES_READ = 100;

function Waiting({ tenantId, subject, decides, total }: { tenantId: string; subject: string | null; decides: boolean; total: number | null }) {
  const { data, error } = useLoad<OperationalRequestPage>(
    tenantId,
    () => listOperationalRequests(tenantId, { status: "PENDING_APPROVAL" }),
    "The waiting requests could not be loaded."
  );
  const items = data?.items ?? [];
  const shown = items.slice(0, 3);
  const names = useCustomerNames(shown.map((i) => i.customer_reference));
  const count = total ?? items.length;
  const more = data?.next_cursor !== null && total === null ? "+" : "";
  const oldest = items.find((i) => i.maker.subject !== subject);
  const mine = items.filter((i) => i.maker.subject === subject).length;

  return (
    <section className="band" aria-label="Waiting requests">
      <div>
        <h1>
          {data === null
            ? error ? "Waiting requests" : "Loading…"
            : count === 0 ? "Nothing is waiting for a decision" : `${count}${more} ${count === 1 ? "request is" : "requests are"} waiting for a decision`}
        </h1>
        {error && <p>{error}</p>}
        {mine > 0 && (
          <p>
            {mine < items.length
              ? `You submitted ${mine} of them, so someone else decides ${mine === 1 ? "that one" : "those"}.`
              : `You submitted ${mine === 1 ? "it" : "them"}, so someone else decides.`}
          </p>
        )}
        {decides && oldest && <Link href={`/operational-requests/${oldest.id}`} className="btn primary">Start with the oldest</Link>}
      </div>
      {shown.length > 0 && (
        <ul>
          {shown.map((item) => (
            <li key={item.id}>
              <Link href={`/operational-requests/${item.id}`}>{requestName(item, names)}</Link>
              <span>{requestTypeLabel(item.request_type)}, {item.sla_due_at ? `by ${when(item.sla_due_at)}` : when(item.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Cases({ tenantId, counts }: { tenantId: string; counts: DashboardCounts }) {
  const { data } = useLoad<CasePage>(tenantId, () => listCases(tenantId, { limit: CASES_READ }), "");
  const by = counts.cases.by_status;
  const open = OPEN.reduce((sum, s) => sum + (by[s] ?? 0), 0);
  const late = (data?.items ?? []).filter((c) => c.sla_state === "BREACHED" && c.status !== "RESOLVED" && c.status !== "CLOSED");

  return (
    <section className="section">
      <div className="head">
        <h2>{plural(open, "open case")}</h2>
        <Link href="/cases">See all cases</Link>
      </div>
      <p className="muted small">Only cases you can see.</p>
      {open > 0 && (
        <>
          <div className="bar" role="img" aria-label={OPEN.map((s) => `${by[s] ?? 0} ${words(s).toLowerCase()}`).join(", ")}>
            {OPEN.map((s, i) => (by[s] ? <div key={s} className={`s${i}`} style={{ flex: `${by[s]} 1 0` }}>{by[s]}</div> : null))}
          </div>
          <div className="key" aria-hidden="true">
            {OPEN.map((s, i) => <span key={s}><i className={`s${i}`} />{words(s)}</span>)}
          </div>
        </>
      )}
      {late.length > 0 && (
        <div className="table-scroll" style={{ marginTop: 24 }}>
          <table className="table">
            <thead><tr><th scope="col">Past its deadline</th><th scope="col">Assigned</th><th scope="col">Deadline</th></tr></thead>
            <tbody>
              {late.slice(0, 5).map((c) => (
                <tr key={c.id}>
                  <th scope="row"><Link href={`/cases/${c.id}`}>{c.summary ?? words(c.case_type)}</Link></th>
                  <td>{c.assignee_subject === null ? "Nobody yet" : "Yes"}</td>
                  <td className="late">{c.sla_due_at ? when(c.sla_due_at) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.has_more && <p className="muted small" style={{ marginTop: 12 }}>Deadlines are checked for the {CASES_READ} newest cases.</p>}
    </section>
  );
}

function CountTable({ title, rows }: { title: string; rows: [string, number][] }) {
  return (
    <div>
      <h2>{title}</h2>
      <table className="table" style={{ marginTop: 8 }}>
        <tbody>
          {rows.map(([label, n]) => (
            <tr key={label}><th scope="row" style={{ fontWeight: 400 }}>{label}</th><td className="count" style={{ textAlign: "right" }}>{n}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function HomePage() {
  const { tenantId, subject, can } = useStaff();
  const { data: counts, error } = useLoad<DashboardCounts>(
    can("case.view") ? tenantId : null,
    () => getDashboardCounts(tenantId as string),
    "The numbers could not be loaded."
  );
  const unconfirmed = useUnconfirmed(tenantId);
  if (tenantId === null) return null;

  return (
    <div className="page" style={{ paddingTop: 28 }}>
      {can("request.view") ? (
        <Waiting tenantId={tenantId} subject={subject} decides={can("workflow.approve")} total={counts?.operational_requests.by_status.PENDING_APPROVAL ?? null} />
      ) : (
        <h1>Home</h1>
      )}

      {unconfirmed.items.length > 0 && (
        <section className="notice">
          <div>
            <h2>{unconfirmed.title}</h2>
            <p>The core banking system did not answer. The change may have worked. Check before anyone sends it again.</p>
          </div>
          <div>{unconfirmed.links}</div>
        </section>
      )}

      {error && <Alert>{error}</Alert>}
      {counts && (
        <>
          <Cases tenantId={tenantId} counts={counts} />
          <div className="columns section">
            <CountTable title="Cases by age" rows={AGES.map(([k, label]) => [label, counts.cases.by_age_bucket[k] ?? 0])} />
            <CountTable title="Requests" rows={REQUEST_STATUSES.map((s) => [words(s), counts.operational_requests.by_status[s] ?? 0])} />
          </div>
          <p className="muted small" style={{ marginTop: 16 }}>Counted {when(counts.computed_at)}.</p>
        </>
      )}
    </div>
  );
}
