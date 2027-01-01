"use client";

// How cases stand, counted when asked from the cases this person can see.

import Link from "next/link";
import { useMemo, useState } from "react";

import { useCaseLists } from "@/components/case-lists";
import { useLoad, useStaff } from "@/components/hooks";
import { Alert, CountTable, Field, Tile } from "@/components/ui";
import { getCaseSummary, type CaseSummaryWire, type Counted, type Timeliness } from "@/lib/cases";
import { when, words } from "@/lib/format";

const PERIODS = [["7", "The last 7 days"], ["30", "The last 30 days"], ["90", "The last 90 days"], ["365", "The last 365 days"]]
  .map(([value, label]) => ({ value, label }));
const DAY_MS = 86_400_000;

const TOLD: [keyof Timeliness, string][] = [
  ["on_time", "On time"], ["late", "Late, or not yet and already late"], ["waiting", "Not yet, still in time"],
  ["not_given", "Closed without it"], ["no_deadline", "No deadline for it"]
];

function hours(n: number | null): string {
  if (n === null) return "None resolved";
  return n < 48 ? `${Math.round(n * 10) / 10} hours` : `${Math.round(n / 2.4) / 10} days`;
}

export default function CaseSummaryPage() {
  const { tenantId } = useStaff();
  const lists = useCaseLists();
  const [days, setDays] = useState("30");
  // Fixed when the period is chosen, so the same question is not asked again on every draw.
  const period = useMemo(() => {
    const to = new Date();
    return { from: new Date(to.getTime() - Number(days) * DAY_MS).toISOString(), to: to.toISOString() };
  }, [days]);
  const { data, loading, error } = useLoad<CaseSummaryWire>(
    tenantId === null ? null : `${tenantId}/${period.from}/${period.to}`,
    () => getCaseSummary(tenantId as string, period.from, period.to),
    "The summary could not be loaded."
  );
  if (tenantId === null) return null;

  const rows = (counted: Counted[], name: (_code: string) => string, none: string): [string, number][] =>
    counted.map((c) => [c.code === null ? none : name(c.code), c.count]);
  const told = (t: Timeliness) => TOLD.filter(([k]) => t[k] > 0).map(([k, label]): [string, number] => [label, t[k]]);

  return (
    <div className="page">
      <Link href="/cases" className="back">Back to cases</Link>
      <h1>Case summary</h1>
      <p className="muted">Only cases you can see.{data && ` Counted ${when(data.computed_at)}.`}</p>
      {error && <Alert>{error}</Alert>}
      {lists.error && <Alert>{lists.error}</Alert>}

      {data && (
        <section className="section" aria-labelledby="open-now">
          <h2 id="open-now">Open now</h2>
          <dl className="tiles" style={{ marginTop: 14 }}>
            <Tile label="Open">{data.open.total}</Tile>
            <Tile label="Past their deadline">{data.open.late}</Tile>
          </dl>
          {data.open.total > 0 && (
            <div className="columns" style={{ marginTop: 28 }}>
              <CountTable title="By status" rows={rows(data.open.by_status, words, "None")} />
              <CountTable title="By type" rows={rows(data.open.by_type, lists.typeName, "None")} />
              <CountTable title="By age" rows={[["Up to a day", data.open.by_age["0_24h"]], ["1 to 7 days", data.open.by_age["1_7d"]], ["Over 7 days", data.open.by_age["7d_plus"]]]} />
              {data.open.by_branch.some((b) => b.code !== null) && <CountTable title="By branch" rows={rows(data.open.by_branch, lists.branchName, "No branch")} />}
              {data.open.by_team.some((t) => t.code !== null) && <CountTable title="By team" rows={rows(data.open.by_team, lists.teamName, "No team")} />}
            </div>
          )}
        </section>
      )}

      <section className="section" aria-label="In a period">
        <div style={{ maxWidth: 280 }}><Field id="period" label="Period" value={days} onChange={setDays} options={PERIODS} /></div>
        {loading && <p className="muted" role="status" style={{ marginTop: 16 }}>Counting…</p>}
        {data && (
          <>
            <dl className="tiles">
              <Tile label="Opened">{data.period.opened}</Tile>
              <Tile label="Resolved">{data.period.resolved}</Tile>
              <Tile label="Times reopened">{data.period.reopened}</Tile>
              <Tile label="Usual time to resolve">{hours(data.period.median_hours_to_resolve)}</Tile>
            </dl>
            <p className="muted small" style={{ marginTop: 12 }}>
              A case counts as resolved once, the first time. Half were resolved faster than the usual time, half slower.
              {data.period.resolved_not_known > 0 && ` ${data.period.resolved_not_known} more were resolved before TOVARYN kept that time, so they are in none of these figures.`}
            </p>
            <div className="columns" style={{ marginTop: 28 }}>
              {data.period.resolved_with_deadline > 0 && (
                <CountTable title={`Of ${data.period.resolved_with_deadline} resolved with a deadline`} rows={[
                  ["By the deadline at the time", data.period.resolved_on_time], ["By the first deadline", data.period.resolved_by_first_deadline]
                ]} />
              )}
              {data.complaints.total > 0 && (
                <>
                  <CountTable title="Complaints opened" rows={[...rows(data.complaints.by_category, (c) => lists.codeName("COMPLAINT_CATEGORY", c), "None"), ["All", data.complaints.total]]} />
                  <CountTable title="Told it arrived" rows={told(data.complaints.acknowledged)} />
                  <CountTable title="Given a final answer" rows={told(data.complaints.answered)} />
                </>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
