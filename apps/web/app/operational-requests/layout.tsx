"use client";

// Waiting requests beside the open one. The list stays put while staff move
// from one request to the next.

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { useCustomerNames } from "@/components/customer-names";
import { useLoad, useStaff } from "@/components/hooks";
import { countsChanged } from "@/components/nav";
import { Alert, Sign, errorText, requestName } from "@/components/ui";
import { useUnconfirmed } from "@/components/unconfirmed";
import { listOperationalRequests, requestTypeLabel, type OperationalRequestPage } from "@/lib/api";
import { when, words } from "@/lib/format";
import { ApprovalsContext, type Approvals } from "./approvals";

const WAITING = { status: "PENDING_APPROVAL" };

export default function ApprovalsLayout({ children }: { children: ReactNode }) {
  const { tenantId, subject, can } = useStaff();
  const open = useParams().requestId as string | undefined;

  const { data, loading, error, setData } = useLoad<OperationalRequestPage>(
    can("request.view") ? tenantId : null,
    () => listOperationalRequests(tenantId as string, WAITING),
    "The waiting requests could not be loaded."
  );
  const items = useMemo(() => data?.items ?? [], [data]);
  const names = useCustomerNames(items.map((i) => i.customer_reference));
  const unconfirmed = useUnconfirmed(tenantId);

  const [decided, setDecided] = useState<Approvals["decided"]>({});
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

  const markDecided = useCallback<Approvals["markDecided"]>((id, status) => {
    setDecided((d) => ({ ...d, [id]: status }));
    countsChanged();
  }, []);

  const nextAfter = useCallback<Approvals["nextAfter"]>(
    (id) => {
      const at = items.findIndex((i) => i.id === id);
      const later = [...items.slice(at + 1), ...items.slice(0, Math.max(at, 0))];
      return later.find((i) => decided[i.id] === undefined && i.maker.subject !== subject)?.id ?? null;
    },
    [items, decided, subject]
  );

  const loadMore = () => {
    if (tenantId === null || !data?.next_cursor) return;
    setMore({ busy: true, error: null });
    listOperationalRequests(tenantId, { ...WAITING, cursor: data.next_cursor }).then(
      (page) => {
        setData((d) => ({ items: [...(d?.items ?? []), ...page.items], next_cursor: page.next_cursor }));
        setMore({ busy: false, error: null });
      },
      (err) => setMore({ busy: false, error: errorText(err, "More requests could not be loaded.") })
    );
  };

  const context = useMemo(
    () => ({ items, loading, decided, markDecided, nextAfter }),
    [items, loading, decided, markDecided, nextAfter]
  );
  if (tenantId === null) return null;

  const left = items.filter((i) => decided[i.id] === undefined).length;

  return (
    <ApprovalsContext.Provider value={context}>
      <div className="split" data-open={open !== undefined}>
        <section className="split-list" aria-label="Waiting requests">
          <h1>{loading ? "Approvals" : left === 0 ? "Nothing is waiting" : `${left}${data?.next_cursor ? "+" : ""} waiting`}</h1>
          {loading && <p className="list-foot muted">Loading requests…</p>}
          {error && <div className="list-foot"><Alert>{error}</Alert></div>}
          {items.length > 0 && (
            <ul className="list-items">
              {items.map((item) => (
                <li key={item.id}>
                  <Link href={`/operational-requests/${item.id}`} aria-current={item.id === open ? "true" : undefined}>
                    <Sign status={decided[item.id] ?? item.status} />
                    <span>
                      <strong>{requestName(item, names)}</strong>
                      {requestTypeLabel(item.request_type)}
                      <small>
                        {decided[item.id] !== undefined
                          ? words(decided[item.id])
                          : item.maker.subject === subject
                            ? "You submitted this"
                            : item.sla_due_at
                              ? `Decide by ${when(item.sla_due_at)}`
                              : when(item.created_at)}
                      </small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {data?.next_cursor && (
            <div className="list-foot">
              <button type="button" className="btn" onClick={loadMore} disabled={more.busy}>
                {more.busy ? "Loading…" : "Load more"}
              </button>
              {more.error && <Alert>{more.error}</Alert>}
            </div>
          )}
          {unconfirmed.items.length > 0 && (
            <div className="list-foot">
              <h2>{unconfirmed.title}</h2>
              <p>The core banking system did not answer. The change may have worked.</p>
              {unconfirmed.links}
            </div>
          )}
        </section>
        <div className="split-item">{children}</div>
      </div>
    </ApprovalsContext.Provider>
  );
}
