import { createContext } from "react";

import type { CaseWire } from "@/lib/api";

export interface OpenCases {
  loading: boolean;
  empty: boolean;
  /** Keep the list in step after the open case changes. */
  update: (_changed: CaseWire) => void;
  /** Take out a case this person can no longer see. */
  remove: (_caseId: string) => void;
}

export const CasesContext = createContext<OpenCases | null>(null);
