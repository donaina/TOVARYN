"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { choose, useCaseLists } from "@/components/case-lists";
import { useStaff } from "@/components/hooks";
import { Alert, Field, Tile } from "@/components/ui";
import { useSubmit } from "@/components/use-submit";
import { createCase, isWholeCase, type CaseCreateRequest } from "@/lib/api";
import { when, words } from "@/lib/format";

const choices = (codes: readonly string[]) => codes.map((c) => ({ value: c, label: words(c) }));
/** Offered while the institution keeps no list of its own. */
const TYPES = choices(["CUSTOMER_COMPLAINT", "ACCOUNT_QUERY", "FEE_DISPUTE", "CARD_ISSUE"]);
const PRIORITIES = choices(["LOW", "NORMAL", "HIGH"]);

function CaseForm({ tenantId }: { tenantId: string }) {
  const [caseType, setCaseType] = useState("");
  const [branch, setBranch] = useState("");
  const lists = useCaseLists();
  const types = lists.types.length > 0 ? lists.types.map((t) => ({ value: t.code, label: t.label })) : TYPES;
  const type = caseType || (types[0]?.value ?? "");
  const chosen = lists.types.find((t) => t.code === type);
  const complaint = chosen?.kind === "COMPLAINT";
  const restricted = chosen?.restricted === true;
  const dueHours = chosen?.due_hours ?? null;
  const mustChooseBranch = lists.branches.length > 1;
  const [priority, setPriority] = useState("NORMAL");
  const [summary, setSummary] = useState("");
  const [customer, setCustomer] = useState(useSearchParams().get("customer") ?? "");
  const [dueAt, setDueAt] = useState("");
  const [requestId, setRequestId] = useState("");
  const [category, setCategory] = useState("");
  const [channel, setChannel] = useState("");
  const [receivedAt, setReceivedAt] = useState("");
  const [statement, setStatement] = useState("");
  const { submit, busy, error, receipt } = useSubmit((body: CaseCreateRequest, key) => createCase(tenantId, body, key));

  if (receipt && !isWholeCase(receipt)) {
    return (
      <div className="page narrow" role="status">
        <h1>Case opened</h1>
        <p style={{ marginTop: 10 }}>This is a restricted case, so you cannot open it again. Keep its number if you may need to refer to it.</p>
        <dl className="tiles">
          <Tile label="Case number"><span className="mono">{receipt.id}</span></Tile>
          {receipt.case_type && <Tile label="Type">{lists.typeName(receipt.case_type)}</Tile>}
          {receipt.opened_at && <Tile label="Opened">{when(receipt.opened_at)}</Tile>}
        </dl>
        <div className="row" style={{ marginTop: 24 }}><Link href="/cases" className="btn primary">All cases</Link></div>
      </div>
    );
  }

  if (receipt) {
    return (
      <div className="page narrow" role="status">
        <h1>Case opened</h1>
        <p style={{ marginTop: 10 }}>Nobody is assigned yet.</p>
        <dl className="tiles">
          <Tile label="What happened">{receipt.summary}</Tile>
          <Tile label="Type">{lists.typeName(receipt.case_type)}</Tile>
          <Tile label="Priority">{words(receipt.priority)}</Tile>
        </dl>
        <div className="row" style={{ marginTop: 24 }}>
          <Link href={`/cases/${receipt.id}`} className="btn primary">Go to the case</Link>
          <Link href="/cases" className="btn">All cases</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page narrow">
      <Link href="/cases" className="back">Back to cases</Link>
      <h1>Open a case</h1>
      {(error ?? lists.error) && <Alert>{error ?? lists.error}</Alert>}
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          const problem = !summary.trim() ? "Say what happened first."
            : !type ? "Your institution has no type of case that can be opened here yet."
            : mustChooseBranch && !branch ? "Choose the branch this case belongs to."
            : !complaint ? null
            : !category ? "Choose what the complaint is about."
            : !channel ? "Choose how the complaint arrived."
            : !receivedAt ? "Say when the complaint arrived."
            : statement.trim() ? null : "Write what the customer said.";
          submit(problem, () => ({
            case_type: type,
            ...(mustChooseBranch ? { branch_code: branch } : {}),
            summary: summary.trim(),
            priority,
            ...(customer.trim() ? { customer_reference: customer.trim() } : {}),
            ...(dueAt && dueHours === null ? { sla_due_at: new Date(dueAt).toISOString() } : {}),
            ...(requestId.trim() ? { request_id: requestId.trim() } : {}),
            ...(complaint ? { complaint: { category, channel, received_at: new Date(receivedAt).toISOString(), statement: statement.trim() } } : {})
          }));
        }}
      >
        <Field id="summary" label="What happened?" value={summary} onChange={setSummary} rows={3} disabled={busy}
          hint="One or two sentences. Made-up details only." />
        <div className="pair">
          <Field id="caseType" label="Type" value={type} onChange={setCaseType} options={types} disabled={busy || lists.loading}
            hint={restricted ? "Restricted. Only managers, compliance officers and the person or team it is given to will see it. You will not, unless you are one of them." : undefined} />
          <Field id="priority" label="Priority" value={priority} onChange={setPriority} options={PRIORITIES} disabled={busy} />
        </div>
        {complaint && (
          <>
            <div className="pair">
              <Field id="category" label="What is the complaint about?" value={category} onChange={setCategory} options={choose("Choose one", lists.codes.COMPLAINT_CATEGORY)} disabled={busy} />
              <Field id="channel" label="How did it arrive?" value={channel} onChange={setChannel} options={choose("Choose one", lists.codes.CHANNEL)} disabled={busy} />
            </div>
            <Field id="receivedAt" label="When did it arrive?" type="datetime-local" value={receivedAt} onChange={setReceivedAt} disabled={busy}
              hint="Deadlines count from this moment, not from now." />
            <Field id="statement" label="What did the customer say?" value={statement} onChange={setStatement} rows={5} disabled={busy}
              hint="In the customer’s own words. This can never be changed. Leave out card numbers and passwords." />
          </>
        )}
        {mustChooseBranch && (
          <Field id="branch" label="Branch" value={branch} onChange={setBranch} disabled={busy}
            options={[{ value: "", label: "Choose a branch" }, ...lists.branches.map((b) => ({ value: b.code, label: b.label }))]} />
        )}
        <div className="pair">
          <Field id="customerReference" label="Customer number (optional)" value={customer} onChange={setCustomer} disabled={busy} />
          {dueHours === null
            ? <Field id="slaDueAt" label="Deadline (optional)" type="datetime-local" value={dueAt} onChange={setDueAt} disabled={busy} />
            : <p className="muted small">The deadline for this type is set for you: {dueHours} {dueHours === 1 ? "hour" : "hours"} after {complaint ? "the complaint arrived" : "opening"}.</p>}
        </div>
        <Field id="requestId" label="Linked request ID (optional)" value={requestId} onChange={setRequestId} disabled={busy}
          hint="If this case is about a request, copy its ID from the request’s reference numbers." />
        <div><button type="submit" className="btn primary" disabled={busy || lists.loading}>{busy ? "Opening…" : "Open case"}</button></div>
      </form>
    </div>
  );
}

export default function OpenCasePage() {
  const { tenantId } = useStaff();
  if (tenantId === null) return null;
  return (
    <Suspense fallback={null}>
      <CaseForm tenantId={tenantId} />
    </Suspense>
  );
}
