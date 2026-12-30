"use client";

import Link from "next/link";
import { useState } from "react";

import { ForCustomer } from "@/components/customer-form";
import { useLoad } from "@/components/hooks";
import { ReasonField } from "@/components/reason-field";
import { Submitted } from "@/components/submitted";
import { Alert, Field, Tile } from "@/components/ui";
import { useSubmit } from "@/components/use-submit";
import {
  checkSavingsProductEligibility,
  createSavingsApplication,
  listSavingsProducts,
  type CustomerDetail,
  type SavingsApplicationCreate,
  type SavingsProduct,
  type SavingsProductEligibility,
} from "@/lib/api";
import { day, today } from "@/lib/format";

function SavingsForm({ customer }: { customer: CustomerDetail }) {
  const [productId, setProductId] = useState("");
  const [date, setDate] = useState(today);
  const [evidence, setEvidence] = useState("");
  const [reason, setReason] = useState("");

  const products = useLoad<SavingsProduct[]>("products", listSavingsProducts, "The savings products could not be loaded.");
  // The core banking system decides who may apply for what.
  const check = useLoad<SavingsProductEligibility>(
    productId || null,
    () => checkSavingsProductEligibility(Number(productId), customer.id),
    "The eligibility check did not work."
  );
  const { submit, busy, error, receipt } = useSubmit((body: SavingsApplicationCreate, key) => createSavingsApplication(body, key));

  const home = `/customers/${encodeURIComponent(customer.id)}`;
  const product = products.data?.find((p) => String(p.id) === productId);

  if (receipt) {
    return (
      <Submitted requestId={receipt.request_id} title="Savings application submitted" back={{ href: home, label: `Back to ${customer.display_name}` }}>
        <Tile label="Customer">{customer.display_name}</Tile>
        <Tile label="Savings product" isNew>{product ? product.name : productId}</Tile>
        <Tile label="Application date">{day(date)}</Tile>
        <Tile label="Evidence">{evidence}</Tile>
      </Submitted>
    );
  }

  const problem = (): string | null => {
    if (!productId) return "Choose a savings product.";
    if (check.data?.eligible !== true) return check.data?.reason ?? check.error ?? "Wait for the eligibility check to finish.";
    if (!date) return "Choose the application date.";
    if (!evidence.trim() || !reason.trim()) return "Fill in the evidence reference and the reason code.";
    return null;
  };

  return (
    <div className="page narrow">
      <Link href={home} className="back">Back to {customer.display_name}</Link>
      <h1>Apply for savings for {customer.display_name}</h1>
      <p className="muted" style={{ marginTop: 10 }}>
        Once approved, the application goes to the core banking system. The account still needs its own approval and activation there.
      </p>
      {error && <Alert>{error}</Alert>}
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          submit(problem(), () => ({
            clientId: Number(customer.id),
            productId: Number(productId),
            // A date field always gives yyyy-MM-dd, so that is the format declared.
            dateFormat: "yyyy-MM-dd",
            locale: "en",
            submittedOnDate: date,
            evidence_reference: evidence.trim(),
            reason_code: reason.trim()
          }));
        }}
      >
        <Field
          id="productId"
          label="Savings product"
          value={productId}
          onChange={setProductId}
          disabled={busy || !products.data?.length}
          options={[
            { value: "", label: products.loading ? "Loading products…" : products.data?.length ? "Choose a product" : "No products available" },
            ...(products.data ?? []).map((p) => ({ value: String(p.id), label: `${p.name} (${p.currency})` }))
          ]}
        >
          {products.error && <p role="alert" className="hint bad">{products.error}</p>}
          {productId && (
            <p role="status" className={check.error || check.data?.eligible === false ? "hint bad" : "hint"}>
              {check.loading ? "Checking whether this customer may apply…"
                : check.data ? `${check.data.eligible ? "This customer may apply." : "This customer may not apply."} ${check.data.reason}`
                : check.error}
            </p>
          )}
        </Field>
        <Field id="submittedOnDate" label="Application date" type="date" value={date} onChange={setDate} disabled={busy} />
        <ReasonField requestType="SAVINGS_APPLICATION" example="new_savings_account" value={reason} onChange={setReason} disabled={busy} />
        <Field id="evidence_reference" label="Evidence reference" value={evidence} onChange={setEvidence} disabled={busy}
          hint="The reference of the document you checked, not the document itself." />
        <div>
          <button type="submit" className="btn primary" disabled={busy || (productId !== "" && check.data?.eligible !== true)}>
            {busy ? "Submitting…" : "Submit for approval"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function CreateSavingsApplicationPage() {
  return <ForCustomer>{(customer) => <SavingsForm customer={customer} />}</ForCustomer>;
}
