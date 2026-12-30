"use client";

import { useState } from "react";

import { useStaff } from "@/components/hooks";
import { Submitted } from "@/components/submitted";
import { Alert, Field, Tile } from "@/components/ui";
import { useSubmit } from "@/components/use-submit";
import { createOnboardingClient, type ClientOnboardingCreate } from "@/lib/api";
import { day, today } from "@/lib/format";

const isId = (text: string) => /^[1-9]\d{0,9}$/.test(text.trim());

export default function NewCustomerPage() {
  const { tenantId } = useStaff();
  const [firstname, setFirstname] = useState("");
  const [lastname, setLastname] = useState("");
  const [active, setActive] = useState("true");
  const [date, setDate] = useState(today);
  const [officeId, setOfficeId] = useState("");
  const [legalFormId, setLegalFormId] = useState("");
  const [evidence, setEvidence] = useState("");
  const [reason, setReason] = useState("");
  const { submit, busy, error, receipt } = useSubmit((body: ClientOnboardingCreate, key) => createOnboardingClient(body, key));

  if (tenantId === null) return null;

  if (receipt) {
    return (
      <Submitted requestId={receipt.request_id} title="New customer submitted" back={{ href: "/dashboard", label: "Back to home" }}>
        <Tile label="New customer" isNew>{firstname} {lastname}</Tile>
        <Tile label="Active from">{active === "true" ? day(date) : "Not active yet"}</Tile>
        <Tile label="Office">{officeId}</Tile>
        <Tile label="Evidence">{evidence}</Tile>
      </Submitted>
    );
  }

  const problem = (): string | null => {
    if (!firstname.trim() || !lastname.trim()) return "Fill in the first and last name.";
    if (!isId(officeId)) return "The office number must be a whole number, such as 1.";
    if (!isId(legalFormId)) return "The legal form number must be a whole number, such as 1.";
    if (!date) return "Choose the date the customer becomes active.";
    if (!evidence.trim() || !reason.trim()) return "Fill in the evidence reference and the reason code.";
    return null;
  };

  return (
    <div className="page narrow">
      <h1>New customer</h1>
      <p className="muted" style={{ marginTop: 10 }}>Use made-up details only. This environment is not approved for real people’s data.</p>
      {error && <Alert>{error}</Alert>}
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          submit(problem(), () => ({
            firstname: firstname.trim(),
            lastname: lastname.trim(),
            active: active === "true",
            officeId: Number(officeId),
            legalFormId: Number(legalFormId),
            // A date field always gives yyyy-MM-dd, so that is the format declared.
            dateFormat: "yyyy-MM-dd",
            activationDate: date,
            locale: "en",
            evidence_reference: evidence.trim(),
            reason_code: reason.trim()
          }));
        }}
      >
        <div className="pair">
          <Field id="firstname" label="First name" value={firstname} onChange={setFirstname} disabled={busy} />
          <Field id="lastname" label="Last name" value={lastname} onChange={setLastname} disabled={busy} />
        </div>
        <div className="pair">
          <Field id="active" label="Active straight away?" value={active} onChange={setActive} disabled={busy}
            options={[{ value: "true", label: "Yes" }, { value: "false", label: "No" }]} />
          <Field id="activationDate" label="Active from" type="date" value={date} onChange={setDate} disabled={busy} />
        </div>
        <div className="pair">
          <Field id="officeId" label="Office number" value={officeId} onChange={setOfficeId} disabled={busy}
            hint="The branch’s number in the core banking system." />
          <Field id="legalFormId" label="Legal form number" value={legalFormId} onChange={setLegalFormId} disabled={busy}
            hint="As set up in the core banking system." />
        </div>
        <div className="pair">
          <Field id="reason_code" label="Reason code" value={reason} onChange={setReason} disabled={busy}
            hint="From your institution’s list, for example new_customer_onboarding." />
          <Field id="evidence_reference" label="Evidence reference" value={evidence} onChange={setEvidence} disabled={busy}
            hint="The reference of the document you checked, not the document itself." />
        </div>
        <div><button type="submit" className="btn primary" disabled={busy}>{busy ? "Submitting…" : "Submit for approval"}</button></div>
      </form>
    </div>
  );
}
