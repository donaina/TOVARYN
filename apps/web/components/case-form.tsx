"use client";

// The pieces every section of a case shares: one form, and one list with more to load.

import { useCallback, useRef, useState, type FormEvent, type ReactNode } from "react";

import { useLoad, useStaff } from "@/components/hooks";
import { Alert, errorText } from "@/components/ui";
import { listCasePart, type CasePartPage, type CaseParts } from "@/lib/cases";

/** What a form sends. Resolves to what went wrong, or null once it is saved. */
export type Send = () => Promise<string | null>;

/** Text being typed into one form. */
export function useFields<T extends Record<string, string>>(empty: T) {
  const start = useRef(empty);
  const [values, setValues] = useState(empty);
  const set = (name: keyof T) => (value: string) => setValues((v) => ({ ...v, [name]: value }));
  const clear = useCallback(() => setValues(start.current), []);
  return { values, set, clear };
}

/**
 * One form, folded under `title` when it has one. What is wrong is said beside it,
 * and what was typed stays until it is saved.
 */
export function CaseForm({ title, button, primary = false, busy, problem, send, onSaved, children }: {
  title?: string;
  button: string;
  primary?: boolean;
  busy: boolean;
  /** What is wrong with the form, or null to send it. */
  problem?: () => string | null;
  send: Send;
  onSaved?: () => void;
  children?: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const fold = useRef<HTMLDetailsElement>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const wrong = problem?.() ?? null;
    setError(wrong);
    if (wrong !== null) return;
    void send().then((failed) => {
      setError(failed);
      if (failed !== null) return;
      onSaved?.();
      if (fold.current) {
        fold.current.open = false;
        // The button just pressed is now hidden, so the keyboard needs somewhere to be.
        fold.current.querySelector("summary")?.focus();
      }
    });
  };

  const form = (
    <form className="stack" onSubmit={submit} noValidate>
      {children}
      {error && <Alert>{error}</Alert>}
      <button type="submit" className={primary ? "btn primary" : "btn"} disabled={busy}>{button}</button>
    </form>
  );
  return title === undefined ? form : <details ref={fold}><summary>{title}</summary>{form}</details>;
}

/** One list that belongs to a case. Null waits. */
export function useCasePart<K extends keyof CaseParts>(part: K, caseId: string | null, revision = 0) {
  type Entry = CaseParts[K];
  const { tenantId } = useStaff();
  const { data, loading, error, setData } = useLoad<CasePartPage<Entry>>(
    tenantId === null || caseId === null ? null : `${tenantId}/${caseId}/${part}/${revision}`,
    () => listCasePart(tenantId as string, caseId as string, part),
    "This part of the case could not be loaded."
  );
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const cursor = data?.next_cursor ?? null;

  return {
    items: data?.items ?? [],
    loading,
    error: error ?? more.error,
    /** Null when everything is shown. */
    loadMore: cursor === null || tenantId === null || caseId === null ? null : () => {
      setMore({ busy: true, error: null });
      listCasePart(tenantId, caseId, part, cursor).then(
        (next) => {
          setData((d) => ({ ...next, items: [...(d?.items ?? []), ...next.items] }));
          setMore({ busy: false, error: null });
        },
        (err) => setMore({ busy: false, error: errorText(err, "The rest could not be loaded.") })
      );
    },
    loadingMore: more.busy,
    /** Show a new or changed entry. With more still to load, a new one comes in its place later. */
    put: (entry: Entry) => setData((d) => {
      if (d === null) return d;
      if (d.items.some((i) => i.id === entry.id)) return { ...d, items: d.items.map((i) => (i.id === entry.id ? entry : i)) };
      return d.next_cursor === null ? { ...d, items: [...d.items, entry] } : d;
    }),
    /** Read it again without emptying it meanwhile. */
    refresh: () => {
      if (tenantId !== null && caseId !== null) listCasePart(tenantId, caseId, part).then(setData, () => {});
    },
    drop: (id: string) => setData((d) => (d === null ? d : { ...d, items: d.items.filter((i) => i.id !== id) }))
  };
}

/** Below a list: nothing yet, what went wrong, or the rest of it. */
export function ListFoot({ of, none, more }: {
  of: { items: readonly unknown[]; loading: boolean; error: string | null; loadMore: (() => void) | null; loadingMore: boolean };
  none: string;
  more: string;
}) {
  return (
    <>
      {of.loading && <p className="muted" style={{ marginTop: 10 }}>Loading…</p>}
      {!of.loading && !of.error && of.items.length === 0 && <p className="muted" style={{ marginTop: 10 }}>{none}</p>}
      {of.error && <Alert>{of.error}</Alert>}
      {of.loadMore && (
        <button type="button" className="btn" style={{ marginTop: 14 }} disabled={of.loadingMore} onClick={of.loadMore}>
          {of.loadingMore ? "Loading…" : more}
        </button>
      )}
    </>
  );
}
