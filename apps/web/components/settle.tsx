"use client";

// Settling a change the core banking system never confirmed (issue #181).
//
// Staff look in the core banking system and record what they found. Nothing on
// this screen sends the change again.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useAttempt, useLoad, useStaff } from "@/components/hooks";
import { countsChanged } from "@/components/nav";
import type { Colleagues } from "@/components/staff";
import { Alert, Field, errorText, isSignedOut } from "@/components/ui";
import { enquireOperation, getOperation, resolveOperation, type Operation, type OperationalRequestDetail } from "@/lib/api";
import { masked, when } from "@/lib/format";

/** Where to look, and what would show that the change happened. */
function Look({ request }: { request: OperationalRequestDetail }) {
  const { command, customer_reference: customer } = request;
  const record = customer ? <Link href={`/customers/${encodeURIComponent(customer)}`}>Open the customer’s record</Link> : null;
  if (command && "new_phone_masked" in command) {
    return <p>Look up the customer in the core banking system. It worked if their phone number is now {masked(command.new_phone_masked)}. {record}</p>;
  }
  if (command && "firstname" in command) {
    return <p>Look for {command.firstname} {command.lastname} in the core banking system. It worked if they are there once, created after {when(request.created_at)}. <Link href="/customers">Search customers</Link></p>;
  }
  if (command && "product_id" in command) {
    return <p>Look at the customer’s accounts. It worked if there is a new application for product {command.product_id}. {record}</p>;
  }
  return <p>Look in the core banking system for this change.</p>;
}

const RESULTS = [
  { value: "", label: "Choose what you found" },
  { value: "SUCCEEDED", label: "The change is there: it worked" },
  { value: "FAILED", label: "The change is not there: it did not happen" },
  { value: "UNCLEAR", label: "I still cannot tell" }
];

export function Settle({ request, colleagues, onSettled }: {
  request: OperationalRequestDetail;
  colleagues: Colleagues;
  onSettled: () => void;
}) {
  const { tenantId, subject, can } = useStaff();
  const router = useRouter();
  const attempt = useAttempt();
  const id = request.operation_id;
  const { data: operation, error, setData } = useLoad<Operation>(
    tenantId !== null && id && can("operation.view") ? id : null,
    () => getOperation(id as string),
    "The earlier checks could not be loaded."
  );
  const [result, setResult] = useState("");
  const [evidence, setEvidence] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (!id || !can("operation.view")) return null;
  if (error) return <Alert>{error}</Alert>;
  if (operation === null) return <p className="muted">Loading earlier checks…</p>;

  // The people who asked for and approved the change do not get to say it worked.
  const involved = subject === operation.maker_subject || subject === operation.initiated_by_subject;
  const settles = can("operation.resolve") && !involved;
  const checks = can("operation.enquire");
  const options = RESULTS.filter((r) => r.value === "" || (r.value === "UNCLEAR" ? checks : settles));

  const send = () => {
    const evidence_reference = evidence.trim();
    const text = note.trim();
    if (!result) return setProblem("Choose what you found first.");
    if (!evidence_reference) return setProblem("Say where the proof is, for example a screenshot’s document reference.");
    if (result !== "UNCLEAR" && !text) return setProblem("Describe what you saw.");
    setProblem(null);
    setBusy(true);
    const key = attempt.keyFor([id, result, evidence_reference, text]);
    const sent: Promise<unknown> = result === "UNCLEAR"
      ? enquireOperation(id, { evidence_reference, ...(text ? { note: text } : {}) }, key)
      : resolveOperation(id, { resolution: result as "SUCCEEDED" | "FAILED", evidence_reference, note: text }, key);
    sent.then(
      async () => {
        attempt.done();
        if (result === "UNCLEAR") await getOperation(id).then(setData, () => {});
        else {
          countsChanged();
          onSettled();
        }
        setResult("");
        setEvidence("");
        setNote("");
        setBusy(false);
      },
      (err) => {
        setBusy(false);
        if (isSignedOut(err)) return router.push("/login");
        setProblem(errorText(err, "This was not saved. Try again."));
        // Someone may have settled it already; show where it stands.
        if ((err as { status?: number }).status === 409) onSettled();
      }
    );
  };

  return (
    <section className="section" aria-label="Check this change">
      <h2>Check this change</h2>
      <div style={{ margin: "8px 0 12px" }}><Look request={request} /></div>
      {operation.enquiries.map((e, i) => (
        <div key={i} className="entry">
          <div className="muted small">{colleagues.nameOf(e.by)} checked {when(e.at)} and could not tell. Evidence: {e.evidence_reference ?? "none"}</div>
          {e.note && <p className="pre">{e.note}</p>}
        </div>
      ))}
      {involved && can("operation.resolve") && (
        <p className="muted" style={{ marginTop: 14 }}>
          You {subject === operation.maker_subject ? "submitted" : "approved"} this change, so someone else must say whether it worked. You can still record a check.
        </p>
      )}
      {options.length > 1 && (
        <div className="stack">
          {problem && <Alert>{problem}</Alert>}
          <Field id="result" label="What did you find?" value={result} onChange={setResult} options={options} disabled={busy}
            hint={result === "FAILED" ? "After this, a new request can be submitted if the change is still needed." : undefined} />
          <Field id="settle_evidence" label="Evidence reference" value={evidence} onChange={setEvidence} disabled={busy}
            hint="Where the proof is kept, not the proof itself." />
          <Field id="settle_note" label={result === "UNCLEAR" ? "Note (optional)" : "What you saw"} value={note} onChange={setNote} rows={2} disabled={busy}
            hint="Leave out customer details. This is kept in the audit record." />
          <button type="button" className="btn primary" disabled={busy} onClick={send}>{busy ? "Saving…" : "Record what I found"}</button>
        </div>
      )}
    </section>
  );
}

/** Who said what happened, when it was a colleague and not the core banking system. */
export function SettledBy({ request, colleagues }: { request: OperationalRequestDetail; colleagues: Colleagues }) {
  const { can } = useStaff();
  const id = request.operation_id;
  const { data } = useLoad<Operation>(id && can("operation.view") ? id : null, () => getOperation(id as string), "");
  const r = data?.resolution;
  if (!r) return null;
  return <p style={{ marginTop: 6 }}>{colleagues.nameOf(r.by)}, {when(r.at)}: {r.note} Evidence: {r.evidence_reference}</p>;
}
