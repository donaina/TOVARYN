"use client";

// Cases beside the open one.

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { useLoad, useStaff } from "@/components/hooks";
import { countsChanged } from "@/components/nav";
import { Alert, Field, errorText } from "@/components/ui";
import { listCases, type CasePage, type CaseWire } from "@/lib/api";
import { when, words } from "@/lib/format";
import { CasesContext } from "./cases";

const STATUSES = ["NEW", "ASSIGNED", "IN_PROGRESS", "PENDING_EXTERNAL_INPUT", "RESOLVED", "CLOSED"];
const CHOICES = [{ value: "", label: "All cases" }, ...STATUSES.map((s) => ({ value: s, label: words(s) }))];

function deadline(item: CaseWire): { text: string; late: boolean } {
  if (!item.sla_due_at || item.status === "RESOLVED" || item.status === "CLOSED") {
    return { text: `Opened ${when(item.opened_at)}`, late: false };
  }
  // It moves by the time waited, so the present one would mislead.
  if (item.sla_state === "PAUSED") return { text: "Deadline paused", late: false };
  const late = item.sla_state === "BREACHED";
  return { text: `${late ? "Was due" : "Due"} ${when(item.sla_due_at)}`, late };
}

export default function CasesLayout({ children }: { children: ReactNode }) {
  const { tenantId, can } = useStaff();
  const open = useParams().caseId as string | undefined;
  const [status, setStatus] = useState("");
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

  const query = { status: status || undefined };
  const { data, loading, error, setData } = useLoad<CasePage>(
    tenantId === null ? null : `${tenantId}/${status}`,
    () => listCases(tenantId as string, query),
    "The cases could not be loaded."
  );
  const items = data?.items ?? [];

  const update = useCallback((changed: CaseWire) => {
    setData((d) => (d === null ? d : { ...d, items: d.items.map((c) => (c.id === changed.id ? changed : c)) }));
    countsChanged();
  }, [setData]);

  const empty = data !== null && items.length === 0;
  const context = useMemo(() => ({ loading, empty, update }), [loading, empty, update]);
  if (tenantId === null) return null;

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
    <CasesContext.Provider value={context}>
      <div className="split" data-open={open !== undefined}>
        <section className="split-list" aria-label="Cases">
          <div className="list-head">
            <h1>Cases</h1>
            <p className="muted small">Only cases you can see.</p>
            {can("case.create") && <Link href="/cases/create" className="btn primary" style={{ width: "100%", margin: "16px 0" }}>Open a case</Link>}
            <Field id="status" label="Show" value={status} onChange={setStatus} options={CHOICES} />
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
                        {words(item.status)}{item.priority === "HIGH" ? ", high priority" : ""}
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
