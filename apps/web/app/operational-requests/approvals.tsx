"use client";

import { createContext, useContext } from "react";

import type { OperationalRequestQueueItem } from "@/lib/api";

export interface Approvals {
  items: OperationalRequestQueueItem[];
  loading: boolean;
  /** What this person decided or withdrew while the list was open. */
  decided: Record<string, "APPROVED" | "REJECTED" | "CANCELLED">;
  markDecided: (_id: string, _status: "APPROVED" | "REJECTED" | "CANCELLED") => void;
  /** The oldest request after this one that this person may still decide. */
  nextAfter: (_id: string | null) => string | null;
}

/** Null where a request is shown on its own, without the list beside it. */
export const ApprovalsContext = createContext<Approvals | null>(null);
export const useApprovals = () => useContext(ApprovalsContext);
