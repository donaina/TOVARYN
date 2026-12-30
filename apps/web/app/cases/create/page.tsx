"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { useStaff } from "@/components/hooks";
import { Alert, Field, Tile } from "@/components/ui";
import { useSubmit } from "@/components/use-submit";
import { createCase, type CaseCreateRequest } from "@/lib/api";
import { words } from "@/lib/format";

const choices = (codes: readonly string[]) => codes.map((c) => ({ value: c, label: words(c) }));
const TYPES = choices(["CUSTOMER_COMPLAINT", "ACCOUNT_QUERY", "FEE_DISPUTE", "CARD_ISSUE"]);
const PRIORITIES = choices(["LOW", "NORMAL", "HIGH"]);

function CaseForm({ tenantId }: { tenantId: string }) {
  const [caseType, setCaseType] = useState(TYPES[0].value);
  const [priority, setPriority] = useState("NORMAL");
  const [summary, setSummary] = useState("");
  const [customer, setCustomer] = useState(useSearchParams().get("customer") ?? "");
  const [dueAt, setDueAt] = useState("");
  const [requestId, setRequestId] = useState("");
  const { submit, busy, error, receipt } = useSubmit((body: CaseCreateRequest, key) => createCase(tenantId, body, key));

  if (receipt) {
    return (
      <div className="page narrow" role="status">
        <h1>Case opened</h1>
        <p style={{ marginTop: 10 }}>Nobody is assigned yet.</p>
        <dl className="tiles">
          <Tile label="What happened">{receipt.summary}</Tile>
          <Tile label="Type">{words(receipt.case_type)}</Tile>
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
      {error && <Alert>{error}</Alert>}
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          submit(summary.trim() ? null : "Say what happened first.", () => ({
            case_type: caseType,
            summary: summary.trim(),
            priority,
            ...(customer.trim() ? { customer_reference: customer.trim() } : {}),
            ...(dueAt ? { sla_due_at: new Date(dueAt).toISOString() } : {}),
            ...(requestId.trim() ? { request_id: requestId.trim() } : {})
          }));
        }}
      >
        <Field id="summary" label="What happened?" value={summary} onChange={setSummary} rows={3} disabled={busy}
          hint="One or two sentences. Made-up details only." />
        <div className="pair">
          <Field id="caseType" label="Type" value={caseType} onChange={setCaseType} options={TYPES} disabled={busy} />
          <Field id="priority" label="Priority" value={priority} onChange={setPriority} options={PRIORITIES} disabled={busy} />
        </div>
        <div className="pair">
          <Field id="customerReference" label="Customer number (optional)" value={customer} onChange={setCustomer} disabled={busy} />
          <Field id="slaDueAt" label="Deadline (optional)" type="datetime-local" value={dueAt} onChange={setDueAt} disabled={busy} />
        </div>
        <Field id="requestId" label="Linked request ID (optional)" value={requestId} onChange={setRequestId} disabled={busy}
          hint="If this case is about a request, copy its ID from the request’s reference numbers." />
        <div><button type="submit" className="btn primary" disabled={busy}>{busy ? "Opening…" : "Open case"}</button></div>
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
