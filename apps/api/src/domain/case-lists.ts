import type { Principal } from "../auth/model.js";
import type { CodeList } from "./case-closing.js";

export interface CaseTypeChoice {
  code: string;
  label: string;
  kind: "STANDARD" | "COMPLAINT";
  restricted: boolean;
  /** Hours until the deadline, or null when the type has no deadline policy. */
  due_hours: number | null;
}

export interface CodeChoice {
  code: string;
  label: string;
}

export interface BranchChoice {
  code: string;
  label: string;
  /** True when the caller can work in it. Others are listed only as places to move a case to. */
  mine: boolean;
}

export interface TeamChoice {
  id: string;
  label: string;
  /** True when the caller is in it now. */
  mine: boolean;
}

export interface CaseListStore {
  /** Active types only. Empty means the institution keeps no list. */
  caseTypes(_tenantId: string): Promise<CaseTypeChoice[]>;
  /** Active codes for complaints, in the institution's order. */
  codes(_tenantId: string): Promise<Record<CodeList, CodeChoice[]>>;
  branches(_principal: Principal, _tenantId: string): Promise<BranchChoice[]>;
  teams(_principal: Principal, _tenantId: string): Promise<TeamChoice[]>;
}
