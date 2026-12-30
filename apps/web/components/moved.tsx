"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";

/** Accounts and requests now live on the customer's own page; old links lead there. */
export function MovedToCustomer({ section }: { section: "accounts" | "requests" }) {
  const router = useRouter();
  const customerId = useParams().customerId as string;
  useEffect(() => {
    router.replace(`/customers/${encodeURIComponent(customerId)}#${section}`);
  }, [router, customerId, section]);
  return null;
}
