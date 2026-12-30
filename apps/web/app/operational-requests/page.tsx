"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { useApprovals } from "./approvals";

/** With room for both, the oldest request opens by itself. Phones show the list. */
export default function ApprovalsPage() {
  const approvals = useApprovals();
  const router = useRouter();
  const first = approvals?.nextAfter(null) ?? null;

  useEffect(() => {
    if (first === null || !window.matchMedia?.("(min-width: 761px)").matches) return;
    router.replace(`/operational-requests/${first}`);
  }, [first, router]);

  if (approvals === null || approvals.loading) return null;
  return (
    <p className="muted">
      {approvals.items.length === 0
        ? "Nothing is waiting for a decision. New requests appear here when someone submits one."
        : "Choose a request to see what it changes."}
    </p>
  );
}
