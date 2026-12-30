"use client";

// Changes the core banking system never confirmed. They may have worked, so
// nobody should send them again before checking.

import Link from "next/link";

import { useAuth } from "@/components/auth-provider";
import { useCustomerNames } from "@/components/customer-names";
import { useLoad } from "@/components/hooks";
import { useCountsRevision } from "@/components/nav";
import { requestName } from "@/components/ui";
import { listOperationalRequests, requestTypeLabel, type OperationalRequestPage } from "@/lib/api";
import { when } from "@/lib/format";

export function useUnconfirmed(tenantId: string | null) {
  const { can } = useAuth();
  const revision = useCountsRevision();
  const { data } = useLoad<OperationalRequestPage>(
    can("request.view") && tenantId !== null ? `${tenantId}/${revision}` : null,
    () => listOperationalRequests(tenantId as string, { outcome_status: "UNKNOWN", limit: 25 }),
    ""
  );
  const items = data?.items ?? [];
  const names = useCustomerNames(items.map((i) => i.customer_reference));
  const count = `${items.length}${data?.next_cursor ? "+" : ""}`;
  return {
    items,
    title: items.length === 1 && !data?.next_cursor ? "One change is not confirmed" : `${count} changes are not confirmed`,
    links: items.map((i) => (
      <Link key={i.id} href={`/operational-requests/${i.id}`} className="back">
        {requestName(i, names)}, {requestTypeLabel(i.request_type).toLowerCase()}, {when(i.updated_at)}
      </Link>
    ))
  };
}
