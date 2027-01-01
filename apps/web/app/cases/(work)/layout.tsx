"use client";

// Cases beside the open one.

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";

import { choose, useCaseLists, type CaseLists } from "@/components/case-lists";
import { PRIORITIES } from "@/components/case-moves";
import { useLoad, useStaff } from "@/components/hooks";
import { countsChanged } from "@/components/nav";
import { Alert, Field, errorText } from "@/components/ui";
import { listCases, type CaseFilters, type CasePage, type CaseWire } from "@/lib/api";
import { findCasesByReference, type ReferenceType } from "@/lib/cases";
import { when, words } from "@/lib/format";
import { CasesContext } from "./cases";

const STATUSES = ["NEW", "ASSIGNED", "IN_PROGRESS", "PENDING_EXTERNAL_INPUT", "RESOLVED", "CLOSED"];
const FINISHED = ["RESOLVED", "CLOSED"];
const option = (value: string, label: string) => ({ value, label });

interface Shown {
  view: string;
  status: string;
  order: string;
  type: string;
  priority: string;
  branch: string;
  team: string;
}
type Search = { linked_type: ReferenceType; reference: string };

const EVERYTHING: Shown = { view: "", status: "", order: "newest", type: "", priority: "", branch: "", team: "" };
const VIEWS = ["mine", "teams", "nobody", "late"];

/** Only open cases have a deadline still to come. */
const byDeadline = (shown: Shown) => shown.view === "late" || shown.order === "deadline";

function filtersFor(shown: Shown, subject: string | null): CaseFilters {
  return {
    status: byDeadline(shown) && FINISHED.includes(shown.status) ? undefined : shown.status,
    order: byDeadline(shown) ? "deadline" : undefined,
    case_type: shown.type,
    priority: shown.priority,
    branch_code: shown.branch,
    team_id: shown.view === "teams" ? "mine" : shown.team,
    ...(shown.view === "mine" && subject !== null ? { assignee_subject: subject } : {}),
    ...(shown.view === "nobody" ? { unassigned: "true" } : {}),
    ...(shown.view === "late" ? { late: "true" } : {})
  };
}

function Filters({ shown, lists, onChange }: { shown: Shown; lists: CaseLists; onChange: (_shown: Shown) => void }) {
  const set = (name: keyof Shown) => (value: string) => onChange({ ...shown, [name]: value });
  const teams = lists.teams.map((t) => ({ code: t.id, label: t.label }));
  const statuses = STATUSES.filter((s) => !byDeadline(shown) || !FINISHED.includes(s));
  return (
    <>
      <Field id="view" label="Show" value={shown.view} onChange={set("view")} options={[
        option("", "All cases"), option("mine", "Mine"),
        ...(lists.teams.some((t) => t.mine) || shown.view === "teams" ? [option("teams", "My teams’")] : []),
        option("nobody", "With nobody yet"), option("late", "Past their deadline")
      ]} />
      <details>
        <summary>More filters</summary>
        <div className="stack">
          <Field id="status" label="Status" value={statuses.includes(shown.status) ? shown.status : ""} onChange={set("status")}
            options={[option("", "Any status"), ...statuses.map((s) => option(s, words(s)))]} />
          {shown.view !== "late" && (
            <Field id="order" label="Order" value={shown.order} onChange={set("order")} options={[option("newest", "Newest first"), option("deadline", "Deadline first, open cases only")]} />
          )}
          {lists.types.length > 0 && <Field id="type" label="Type" value={shown.type} onChange={set("type")} options={choose("Any type", lists.types)} />}
          <Field id="priority_filter" label="Priority" value={shown.priority} onChange={set("priority")} options={[option("", "Any priority"), ...PRIORITIES]} />
          {lists.branches.length > 1 && <Field id="branch_filter" label="Branch" value={shown.branch} onChange={set("branch")} options={choose("Any of my branches", lists.branches)} />}
          {teams.length > 0 && shown.view !== "teams" && <Field id="team_filter" label="Team" value={shown.team} onChange={set("team")} options={choose("Any team", teams)} />}
        </div>
      </details>
    </>
  );
}

function Finder({ onFind }: { onFind: (_search: Search) => void }) {
  const [kind, setKind] = useState<ReferenceType>("ACCOUNT");
  const [reference, setReference] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (reference.trim()) onFind({ linked_type: kind, reference: reference.trim() });
  };
  return (
    <details>
      <summary>Find by number</summary>
      <form className="stack" onSubmit={submit}>
        <Field id="find_kind" label="What is it?" value={kind} onChange={(v) => setKind(v as ReferenceType)} options={[option("ACCOUNT", "Account number"), option("TRANSACTION", "Transaction number")]} />
        <Field id="find_reference" label="The whole number" value={reference} onChange={setReference} hint="Finds cases it was added to, exactly as typed there." />
        <button type="submit" className="btn">Find cases</button>
      </form>
    </details>
  );
}

function deadline(item: CaseWire): { text: string; late: boolean } {
  if (!item.sla_due_at || item.status === "RESOLVED" || item.status === "CLOSED") {
    return { text: `Opened ${when(item.opened_at)}`, late: false };
  }
  // It moves by the time waited, so the present one would mislead.
  if (item.sla_state === "PAUSED") return { text: "Deadline paused", late: false };
  const late = item.sla_state === "BREACHED";
  return { text: `${late ? "Was due" : "Due"} ${when(item.sla_due_at)}`, late };
}

function CasesBeside({ children }: { children: ReactNode }) {
  const { tenantId, subject, can } = useStaff();
  const lists = useCaseLists();
  const open = useParams().caseId as string | undefined;
  const asked = useSearchParams().get("view") ?? "";
  const [shown, setShown] = useState<Shown>({ ...EVERYTHING, view: VIEWS.includes(asked) ? asked : "" });
  const [search, setSearch] = useState<Search | null>(null);
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

  const query = filtersFor(shown, subject);
  const read = (cursor?: string) =>
    search !== null ? findCasesByReference(tenantId as string, search, cursor) : listCases(tenantId as string, { ...query, cursor });
  const key = `${tenantId}/${JSON.stringify(search ?? query)}`;
  const { data, loading, error, setData } = useLoad<CasePage>(
    tenantId === null ? null : key,
    () => read(),
    "The cases could not be loaded."
  );
  const items = data?.items ?? [];
  const latest = useRef(key);
  latest.current = key;

  const update = useCallback((changed: CaseWire) => {
    setData((d) => (d === null ? d : { ...d, items: d.items.map((c) => (c.id === changed.id ? changed : c)) }));
    countsChanged();
  }, [setData]);

  const remove = useCallback((caseId: string) => {
    setData((d) => (d === null ? d : { ...d, items: d.items.filter((c) => c.id !== caseId) }));
    countsChanged();
  }, [setData]);

  const empty = data !== null && items.length === 0;
  const context = useMemo(() => ({ loading, empty, update, remove }), [loading, empty, update, remove]);
  if (tenantId === null) return null;

  const loadMore = () => {
    if (!data?.next_cursor) return;
    setMore({ busy: true, error: null });
    read(data.next_cursor).then(
      (page) => {
        setMore({ busy: false, error: null });
        // The filter may have changed while this page was on its way.
        if (latest.current !== key) return;
        setData((d) => ({ ...page, items: [...(d?.items ?? []), ...page.items] }));
      },
      (err) => setMore({ busy: false, error: errorText(err, "More cases could not be loaded.") })
    );
  };

  return (
    <CasesContext.Provider value={context}>
      <div className="split" data-open={open !== undefined}>
        <section className="split-list" aria-label="Cases">
          <div className="list-head">
            <h1>Cases</h1>
            <p className="muted small">Only cases you can see.</p>
            {can("case.create") && <Link href="/cases/create" className="btn primary" style={{ width: "100%", margin: "16px 0" }}>Open a case</Link>}
            {lists.error && <Alert>{lists.error}</Alert>}
            {search === null ? (
              <>
                <Filters shown={shown} lists={lists} onChange={setShown} />
                <Finder onFind={setSearch} />
              </>
            ) : (
              <>
                <p>Cases with {search.linked_type === "ACCOUNT" ? "account" : "transaction"} <strong className="mono wrap-any">{search.reference}</strong></p>
                <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => setSearch(null)}>Back to the list</button>
              </>
            )}
            <Link href="/cases/summary" className="back">Case summary</Link>
          </div>
          {loading && <p className="list-foot muted">Loading cases…</p>}
          {error && <div className="list-foot"><Alert>{error}</Alert></div>}
          {empty && <p className="list-foot muted">No cases here.</p>}
          {items.length > 0 && (
            <ul className="list-items">
              {items.map((item) => {
                const due = deadline(item);
                return (
                  <li key={item.id}>
                    <Link href={`/cases/${item.id}`} aria-current={item.id === open ? "true" : undefined}>
                      <span>
                        <strong>{item.summary ?? words(item.case_type)}</strong>
                        {words(item.status)}{item.priority === "HIGH" ? ", high priority" : ""}{item.assignee_subject === null && !FINISHED.includes(item.status) ? ", nobody yet" : ""}
                        <small className={due.late ? "late" : undefined}>{due.text}</small>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {data?.has_more && data.next_cursor && (
            <div className="list-foot">
              <button type="button" className="btn" onClick={loadMore} disabled={more.busy}>{more.busy ? "Loading…" : "Load more"}</button>
              {more.error && <Alert>{more.error}</Alert>}
            </div>
          )}
        </section>
        <div className="split-item">{children}</div>
      </div>
    </CasesContext.Provider>
  );
}

export default function CasesLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}><CasesBeside>{children}</CasesBeside></Suspense>;
}
