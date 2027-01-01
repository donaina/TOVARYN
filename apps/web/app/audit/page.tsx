"use client";

// The audit trail: who did what, and when. Looking at it is recorded too.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { useLoad, useStaff } from "@/components/hooks";
import { useColleagues } from "@/components/staff";
import { Alert, Field, Pair, errorText } from "@/components/ui";
import { listAuditEvents, type AuditEvent, type AuditPage, type AuditQuery } from "@/lib/api";
import { today, when, words } from "@/lib/format";

const DAYS_MAX = 90;
const DAY_MS = 86_400_000;

const ACTIONS: Record<string, string> = {
  "request.created": "Submitted a request",
  "request.approved": "Approved a request",
  "request.rejected": "Rejected a request",
  "request.assigned": "Assigned a request",
  "request.withdrawn": "Withdrew a request",
  "operation.execution.created": "Queued a change for the core banking system",
  "operation.execution.started": "Sent a change to the core banking system",
  "operation.execution.succeeded": "The core banking system confirmed a change",
  "operation.execution.failed": "A change could not be carried out",
  "operation.execution.unconfirmed": "A change was not confirmed",
  "operation.enquired": "Checked an unconfirmed change",
  "operation.resolved": "Settled an unconfirmed change",
  "case.created": "Opened a case",
  "case.assigned": "Assigned a case",
  "case.taken": "Took a case",
  "case.priority_changed": "Changed the priority of a case",
  "case.escalated": "Escalated a case",
  "case.deadline_moved": "Moved a case deadline",
  "case.task_added": "Added a task to a case",
  "case.task_done": "Finished a task on a case",
  "case.task_cancelled": "Cancelled a task on a case",
  "case.link_added": "Linked a record to a case",
  "case.link_removed": "Removed a linked record from a case",
  "case.acknowledgement_recorded": "Recorded telling a customer their complaint arrived",
  "case.final_answer_recorded": "Recorded the final answer to a complaint",
  "case.status_changed": "Moved a case",
  "case.resolved": "Resolved a case",
  "case.closed": "Closed a case",
  "case.reopened": "Reopened a case",
  "case.branch_moved": "Moved a case to another branch",
  "case.restricted_access": "Opened a restricted case, or tried to",
  "case.comment_added": "Commented on a case",
  "case.evidence_added": "Added evidence to a case",
  "document.created": "Added a document",
  "document.file_stored": "Uploaded a document's file",
  "document.version_added": "Started replacing a document's file",
  "document.scan_passed": "A file passed its virus check",
  "document.scan_refused": "A file could not be checked for viruses",
  "document.quarantined": "A file was locked because of a virus",
  "document.upload_abandoned": "An upload was never finished",
  "document.download": "Downloaded a document",
  "document.verified": "Verified a document",
  "document.rejected": "Rejected a document",
  "document.linked": "Linked a document to a record",
  "document.unlinked": "Removed a document's link",
  "notification.requested": "Asked for a notification",
  "audit.queried": "Looked at the audit trail"
};
const RESULTS = [
  { value: "", label: "Any result" },
  { value: "SUCCEEDED", label: "Done" },
  { value: "FAILED", label: "Failed" },
  { value: "DENIED", label: "Refused" },
  { value: "PARTIAL", label: "Partly done" }
];
const ABOUT: Record<string, { label: string; href?: string; needs?: string }> = {
  OPERATIONAL_REQUEST: { label: "Request", href: "/operational-requests/", needs: "request.view" },
  CASE: { label: "Case", href: "/cases/", needs: "case.view" },
  DOCUMENT: { label: "Document", href: "/documents/", needs: "document.view" },
  OPERATION: { label: "Change sent to the core banking system" },
  NOTIFICATION: { label: "Notification" },
  AUDIT_LOG: { label: "Audit trail" }
};

const localDay = (offset: number) => {
  const d = new Date(`${today()}T00:00:00`);
  d.setDate(d.getDate() + offset);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/** One recorded value in words. */
const shown = (value: unknown, nameOf: (_s: string) => string): string => {
  if (value === null || value === undefined || value === "") return "nothing";
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}T.*Z$/.test(value)) return when(value);
    return /^[A-Z][A-Z_]+$/.test(value) ? words(value) : nameOf(value);
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
};

function Details({ event, nameOf, can }: { event: AuditEvent; nameOf: (_s: string) => string; can: (_p: string) => boolean }) {
  const before = event.before_state ?? {};
  const after = event.after_state ?? {};
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
  const about = ABOUT[event.resource_type] ?? { label: words(event.resource_type) };
  return (
    <dl className="pairs">
      <Pair label={about.label}>
        {about.href && about.needs && can(about.needs)
          ? <Link href={`${about.href}${event.resource_id}`} className="mono">{event.resource_id}</Link>
          : <span className="mono">{event.resource_id}</span>}
      </Pair>
      {event.reason && <Pair label="Reason or note">{event.reason}</Pair>}
      {changed.map((k) => (
        <Pair key={k} label={words(k)}>{k in before ? `${shown(before[k], nameOf)} → ` : ""}{shown(after[k], nameOf)}</Pair>
      ))}
      {Object.entries(event.metadata ?? {}).filter(([k]) => k !== "action" && !changed.includes(k)).map(([k, v]) => (
        <Pair key={`m-${k}`} label={words(k)}>{shown(v, nameOf)}</Pair>
      ))}
      <Pair label="Correlation ID"><span className="mono">{event.correlation_id ?? "None"}</span></Pair>
      <Pair label="Event ID"><span className="mono">{event.id}</span></Pair>
    </dl>
  );
}

function Trail({ tenantId }: { tenantId: string }) {
  const { can } = useStaff();
  const colleagues = useColleagues();
  const params = useSearchParams();
  // A link from a request or a case asks for that record's history only.
  const type = params.get("type") ?? "";
  const id = params.get("id") ?? "";
  const about = type && id ? { resource_type: type, resource_id: id } : {};

  const [from, setFrom] = useState(() => localDay(-29));
  const [to, setTo] = useState(today);
  const [who, setWho] = useState("");
  const [action, setAction] = useState("");
  const [outcome, setOutcome] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

  const build = (): AuditQuery => ({
    ...about,
    occurred_from: new Date(`${from}T00:00:00`).toISOString(),
    // Up to the end of the last day chosen.
    occurred_to: new Date(new Date(`${to}T00:00:00`).getTime() + DAY_MS).toISOString(),
    ...(who ? { actor_id: who } : {}),
    ...(action ? { action } : {}),
    ...(outcome ? { outcome } : {})
  });
  // Searches run when asked, not while choosing: each one is itself recorded.
  const [query, setQuery] = useState<AuditQuery>(build);
  const key = JSON.stringify({ ...query, ...about });
  const { data, loading, error, setData } = useLoad<AuditPage>(
    can("audit.view") ? `${tenantId}/${key}` : null,
    () => listAuditEvents(tenantId, { ...query, ...about }),
    "The audit trail could not be loaded."
  );

  if (!can("audit.view")) return <p className="muted" style={{ marginTop: 16 }}>Your role does not include the audit trail.</p>;

  const search = () => {
    const days = (new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / DAY_MS;
    if (!from || !to || Number.isNaN(days)) return setProblem("Choose both dates.");
    if (days < 0) return setProblem("The first date must be before the last date.");
    if (days >= DAYS_MAX - 1) return setProblem(`Choose at most ${DAYS_MAX - 1} days at a time.`);
    setProblem(null);
    setMore({ busy: false, error: null });
    setQuery(build());
  };
  const loadMore = () => {
    if (!data?.page.next_cursor) return;
    setMore({ busy: true, error: null });
    listAuditEvents(tenantId, { ...query, ...about, cursor: data.page.next_cursor }).then(
      (page) => {
        setData((d) => ({ ...page, data: [...(d?.data ?? []), ...page.data] }));
        setMore({ busy: false, error: null });
      },
      (err) => setMore({ busy: false, error: errorText(err, "More entries could not be loaded.") })
    );
  };
  const actor = (e: AuditEvent) => (e.actor.type === "USER" ? colleagues.nameOf(e.actor.id) : "TOVARYN");

  return (
    <>
      {type && id && (
        <p style={{ marginTop: 14 }}>
          Only entries about one {(ABOUT[type]?.label ?? words(type)).toLowerCase()}. <Link href="/audit">See everything</Link>
        </p>
      )}
      <form className="filters" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <Field id="from" label="From" type="date" value={from} onChange={setFrom} />
        <Field id="to" label="To" type="date" value={to} onChange={setTo} />
        <Field id="who" label="Who" value={who} onChange={setWho}
          options={[{ value: "", label: "Anyone" }, ...(colleagues.list ?? []).map((s) => ({ value: s.subject, label: s.display_name }))]} />
        <Field id="action" label="What" value={action} onChange={setAction}
          options={[{ value: "", label: "Anything" }, ...Object.entries(ACTIONS).map(([value, label]) => ({ value, label }))]} />
        <Field id="outcome" label="Result" value={outcome} onChange={setOutcome} options={RESULTS} />
        <button type="submit" className="btn primary" disabled={loading}>{loading ? "Searching…" : "Search"}</button>
      </form>
      {problem && <Alert>{problem}</Alert>}
      {error && <Alert>{error}</Alert>}
      {data?.data.length === 0 && <p className="section muted">Nothing was recorded for this search.</p>}
      {data && data.data.length > 0 && (
        <ol className="trail">
          {data.data.map((e) => (
            <li key={e.id}>
              <details>
                <summary>
                  <span className="trail-when">{when(e.occurred_at)}</span>
                  <strong>{ACTIONS[e.action] ?? words(e.action)}</strong>
                  <span className="trail-who">{actor(e)}</span>
                  {e.outcome !== "SUCCEEDED" && <span className="late">{RESULTS.find((r) => r.value === e.outcome)?.label ?? words(e.outcome)}</span>}
                </summary>
                <Details event={e} nameOf={colleagues.nameOf} can={can} />
              </details>
            </li>
          ))}
        </ol>
      )}
      {data?.page.next_cursor && (
        <button type="button" className="btn" style={{ marginTop: 20 }} onClick={loadMore} disabled={more.busy}>{more.busy ? "Loading…" : "Load more"}</button>
      )}
      {more.error && <Alert>{more.error}</Alert>}
    </>
  );
}

export default function AuditTrailPage() {
  const { tenantId } = useStaff();
  if (tenantId === null) return null;
  return (
    <div className="page">
      <h1>Audit trail</h1>
      <p className="muted" style={{ marginTop: 6 }}>Everything recorded in your institution, newest first. Each search here is recorded too.</p>
      <Suspense fallback={null}><Trail tenantId={tenantId} /></Suspense>
    </div>
  );
}
