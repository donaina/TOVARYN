"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactNode } from "react";

import { useLoad, useStaff } from "@/components/hooks";
import { Alert } from "@/components/ui";
import { readCustomer, type CustomerDetail } from "@/lib/api";

/** Loads the customer a form is about, and says so when that fails. */
export function ForCustomer({ children }: { children: (_customer: CustomerDetail) => ReactNode }) {
  const { tenantId } = useStaff();
  const customerId = useParams().customerId as string;
  const { data, loading, error, status } = useLoad<CustomerDetail>(
    tenantId === null ? null : customerId,
    () => readCustomer(customerId),
    "This customer could not be loaded."
  );
  if (tenantId === null) return null;
  if (data !== null) return children(data);
  return (
    <div className="page narrow">
      <Link href="/customers" className="back">Back to search</Link>
      {loading && <p className="muted">Loading customer…</p>}
      {status === 404 && <><h1>Customer not found</h1><p className="muted">There is no customer with number {customerId}.</p></>}
      {error && status !== 404 && <Alert>{error}</Alert>}
    </div>
  );
}
