"use client";

import Link from "next/link";
import { useState } from "react";

import { ForCustomer } from "@/components/customer-form";
import { ReasonField } from "@/components/reason-field";
import { Submitted } from "@/components/submitted";
import { Alert, Field, Tile } from "@/components/ui";
import { useSubmit } from "@/components/use-submit";
import { createPhoneChangeRequest, maskPhone, type CustomerDetail, type PhoneChangeRequestCreate } from "@/lib/api";
import { masked } from "@/lib/format";

function PhoneChangeForm({ customer }: { customer: CustomerDetail }) {
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const { submit, busy, error, receipt } = useSubmit((body: PhoneChangeRequestCreate, key) =>
    createPhoneChangeRequest(customer.id, body, key)
  );
  const home = `/customers/${encodeURIComponent(customer.id)}`;

  if (receipt) {
    return (
      <Submitted requestId={receipt.request_id} title="Phone change submitted" back={{ href: home, label: `Back to ${customer.display_name}` }}>
        <Tile label="Customer">{customer.display_name}</Tile>
        <Tile label="Current phone number">{customer.phone_masked === null ? "None recorded" : masked(customer.phone_masked)}</Tile>
        <Tile label="New phone number" isNew>{masked(maskPhone(phone))}</Tile>
        <Tile label="Evidence">{evidence}</Tile>
      </Submitted>
    );
  }

  return (
    <div className="page narrow">
      <Link href={home} className="back">Back to {customer.display_name}</Link>
      <h1>Change {customer.display_name}’s phone number</h1>
      <p className="muted" style={{ marginTop: 10 }}>
        {customer.phone_masked === null ? "No phone number is recorded now." : `The current number is ${masked(customer.phone_masked)}.`}
      </p>
      {error && <Alert>{error}</Alert>}
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          submit(
            !phone.trim() || !reason.trim() || !evidence.trim() ? "Fill in all three fields." : null,
            () => ({ new_phone: phone.trim(), reason_code: reason.trim(), evidence_reference: evidence.trim() })
          );
        }}
      >
        <Field id="new_phone" label="New phone number" type="tel" value={phone} onChange={setPhone} disabled={busy}
          hint="Include the country code. Only the last digits are shown after you submit." />
        <ReasonField requestType="PHONE_CHANGE" example="customer_request" value={reason} onChange={setReason} disabled={busy} />
        <Field id="evidence_reference" label="Evidence reference" value={evidence} onChange={setEvidence} disabled={busy}
          hint="The reference of the document you checked, not the document itself." />
        <div><button type="submit" className="btn primary" disabled={busy}>{busy ? "Submitting…" : "Submit for approval"}</button></div>
      </form>
    </div>
  );
}

export default function CreatePhoneChangePage() {
  return <ForCustomer>{(customer) => <PhoneChangeForm customer={customer} />}</ForCustomer>;
}
