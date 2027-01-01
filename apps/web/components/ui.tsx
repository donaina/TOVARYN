"use client";

// Shared pieces of the staff web app's look (issue #173).

import type { ReactNode } from "react";

import type { OperationalRequestQueueItem } from "@/lib/api";
import { requestTypeLabel } from "@/lib/api";
import { words } from "@/lib/format";

export function Alert({ children }: { children: ReactNode }) {
  return <div role="alert" className="alert">{children}</div>;
}

export function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

export function Tile({ label, isNew = false, children }: { label: string; isNew?: boolean; children: ReactNode }) {
  return (
    <div className={isNew ? "new" : undefined}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * Two people sign every request: the first half is the person who submitted it,
 * the second half is the person who approved it.
 */
export function Sign({ status, size = 22 }: { status: string; size?: number }) {
  const state = status === "APPROVED" ? "approved" : status === "PENDING_APPROVAL" ? "waiting" : "stopped";
  return (
    <svg className="sign" data-state={state} aria-hidden="true" width={size} height={size} viewBox="0 0 20 20">
      <path className="first" d="M1 3.2V19H16.8Z" />
      <path className="second" d="M3.2 1H19V16.8Z" />
    </svg>
  );
}

/** Where a request stands, counting what the core banking system said. */
export function requestState(status: string, outcome: string): string {
  if (status !== "APPROVED") return words(status);
  switch (outcome) {
    case "SUCCEEDED": return "Approved and done";
    case "FAILED": return "Approved, but it failed";
    case "UNKNOWN": return "Approved, not confirmed";
    default: return "Approved, being carried out";
  }
}

/** The best name for a request: the customer, or failing that what it is. */
export function requestName(item: OperationalRequestQueueItem, names: Record<string, string>): string {
  if (item.applicant_name) return item.applicant_name;
  if (item.customer_reference) return names[item.customer_reference] ?? `Customer ${item.customer_reference}`;
  return requestTypeLabel(item.request_type);
}

/** A short list of counts under a heading. */
export function CountTable({ title, rows }: { title: string; rows: [string, number | string][] }) {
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

interface FieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (_value: string) => void;
  hint?: ReactNode;
  disabled?: boolean;
  type?: string;
  rows?: number;
  placeholder?: string;
  options?: readonly { value: string; label: string }[];
  children?: ReactNode;
}

/** One labelled field: a choice when given options, several lines when given rows. */
export function Field({ id, label, value, onChange, hint, options, rows, type = "text", children, ...rest }: FieldProps) {
  const common = {
    id,
    value,
    "aria-describedby": hint ? `${id}-hint` : undefined,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    ...rest
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {options ? (
        <select {...common}>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : rows ? (
        <textarea {...common} rows={rows} />
      ) : (
        <input {...common} type={type} />
      )}
      {hint && <p id={`${id}-hint`} className="hint">{hint}</p>}
      {children}
    </div>
  );
}

export const isSignedOut = (err: unknown): boolean => (err as { status?: number }).status === 401;

export function errorText(err: unknown, fallback: string): string {
  // "The request contains invalid fields" helps nobody; the API also says which and why.
  // The details of any other refusal are for whoever runs the server.
  const { status, details } = (err ?? {}) as { status?: number; details?: { message: string }[] };
  const why = status === 400 && details?.map((d) => d.message).join(" ");
  return why || (err instanceof Error ? err.message : fallback);
}
