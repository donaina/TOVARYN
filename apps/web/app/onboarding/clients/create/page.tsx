"use client";

import { useState } from "react";

import { useLoad, useStaff } from "@/components/hooks";
import { ReasonField } from "@/components/reason-field";
import { Submitted } from "@/components/submitted";
import { Alert, Field, Tile } from "@/components/ui";
import { useSubmit } from "@/components/use-submit";
import { createOnboardingClient, listLegalForms, listOffices, type ClientOnboardingCreate, type ReferenceItem } from "@/lib/api";
import { day, today } from "@/lib/format";

/** A list from the core banking system. The only entry there is needs no choosing. */
function useChoice(load: () => Promise<ReferenceItem[]>, one: string, many: string) {
  const { tenantId } = useStaff();
  const [chosen, setChosen] = useState("");
  const { data, loading, error } = useLoad(tenantId, load, `The ${many} could not be loaded, so this form cannot be sent. Try again later.`);
  const value = chosen || (data?.length === 1 ? String(data[0].id) : "");
  return {
    value,
    name: data?.find((o) => String(o.id) === value)?.name ?? value,
    field: {
      value,
      onChange: setChosen,
      options: [
        ...(data?.length === 1 ? [] : [{ value: "", label: loading ? "Loading…" : data?.length ? `Choose ${one}` : `No ${many} available` }]),
        ...(data ?? []).map((o) => ({ value: String(o.id), label: o.name }))
      ],
      children: error ? <p role="alert" className="hint bad">{error}</p> : null
    }
  };
}

export default function NewCustomerPage() {
  const { tenantId } = useStaff();
  const [firstname, setFirstname] = useState("");
  const [lastname, setLastname] = useState("");
  const [active, setActive] = useState("true");
  const [date, setDate] = useState(today);
  const office = useChoice(listOffices, "an office", "offices");
  const legalForm = useChoice(listLegalForms, "a legal form", "legal forms");
  const [evidence, setEvidence] = useState("");
  const [reason, setReason] = useState("");
  const { submit, busy, error, receipt } = useSubmit((body: ClientOnboardingCreate, key) => createOnboardingClient(body, key));

  if (tenantId === null) return null;

  if (receipt) {
    return (
      <Submitted requestId={receipt.request_id} title="New customer submitted" back={{ href: "/dashboard", label: "Back to home" }}>
        <Tile label="New customer" isNew>{firstname} {lastname}</Tile>
        <Tile label="Active from">{active === "true" ? day(date) : "Not active yet"}</Tile>
        <Tile label="Office">{office.name}</Tile>
        <Tile label="Legal form">{legalForm.name}</Tile>
        <Tile label="Evidence">{evidence}</Tile>
      </Submitted>
    );
  }

  const problem = (): string | null => {
    if (!firstname.trim() || !lastname.trim()) return "Fill in the first and last name.";
    if (!office.value) return "Choose the customer’s office.";
    if (!legalForm.value) return "Choose the legal form.";
    if (!date) return "Choose the date the customer becomes active.";
    if (!evidence.trim() || !reason.trim()) return "Fill in the reason and the evidence reference.";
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
            officeId: Number(office.value),
            legalFormId: Number(legalForm.value),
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
          <Field id="officeId" label="Office" disabled={busy} {...office.field} />
          <Field id="legalFormId" label="Legal form" disabled={busy} {...legalForm.field} />
        </div>
        <div className="pair">
          <ReasonField requestType="ONBOARDING_CLIENT" example="new_customer_onboarding" value={reason} onChange={setReason} disabled={busy} />
          <Field id="evidence_reference" label="Evidence reference" value={evidence} onChange={setEvidence} disabled={busy}
            hint="The reference of the document you checked, not the document itself." />
        </div>
        <div><button type="submit" className="btn primary" disabled={busy}>{busy ? "Submitting…" : "Submit for approval"}</button></div>
      </form>
    </div>
  );
}
