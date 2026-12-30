"use client";

// Colleagues by name (issue #179). The API keeps their IDs.

import { useMemo, useState } from "react";

import { useAuth } from "@/components/auth-provider";
import { useLoad } from "@/components/hooks";
import { Alert, Field } from "@/components/ui";
import { listStaff, type StaffMember } from "@/lib/api";

export interface Colleagues {
  /** Null until known, or when the list may not be read. */
  list: StaffMember[] | null;
  loading: boolean;
  error: string | null;
  /** "You", a colleague's name, or the ID when there is no name for it. */
  nameOf: (_subject: string) => string;
}

export function useColleagues(): Colleagues {
  const { tenantId, subject, can } = useAuth();
  const { data, loading, error } = useLoad<StaffMember[]>(
    tenantId !== null && can("staff.view") ? tenantId : null,
    () => listStaff(tenantId as string),
    "The staff list could not be loaded."
  );
  return useMemo(() => {
    const names = new Map((data ?? []).map((s) => [s.subject, s.display_name]));
    return { list: data, loading, error, nameOf: (s) => (s === subject ? "You" : (names.get(s) ?? s)) };
  }, [data, loading, error, subject]);
}

/** Choose a colleague and assign. `except` cannot be chosen. */
export function AssignTo({ colleagues, except, busy, onAssign }: {
  colleagues: Colleagues;
  except: readonly (string | null)[];
  busy: boolean;
  onAssign: (_subject: string) => void;
}) {
  const [chosen, setChosen] = useState("");
  if (colleagues.list === null && !colleagues.loading && !colleagues.error) {
    return <p className="muted" style={{ marginTop: 10 }}>You do not have access to the staff list, so you cannot choose a colleague.</p>;
  }
  if (colleagues.error) return <Alert>{colleagues.error}</Alert>;
  const options = (colleagues.list ?? []).filter((s) => !except.includes(s.subject));
  if (colleagues.list !== null && options.length === 0) return <p className="muted" style={{ marginTop: 10 }}>There is nobody else to assign this to.</p>;
  return (
    <div className="stack">
      <Field
        id="assignee"
        label="Colleague"
        value={chosen}
        onChange={setChosen}
        disabled={busy || colleagues.list === null}
        options={[{ value: "", label: colleagues.list === null ? "Loading…" : "Choose a colleague" }, ...options.map((s) => ({ value: s.subject, label: colleagues.nameOf(s.subject) === "You" ? `${s.display_name} (you)` : s.display_name }))]}
      />
      <button type="button" className="btn" disabled={busy || !chosen} onClick={() => onAssign(chosen)}>Assign</button>
    </div>
  );
}
