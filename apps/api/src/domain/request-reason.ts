// An institution's own reasons for each type of request (issue #185).

import type { ExecutableRequestType } from "./operation-execution.js";

export interface RequestReason {
  code: string;
  label: string;
  /** False once retired: still names older requests, but cannot be chosen. */
  active: boolean;
}

export interface RequestReasonStore {
  /** In the institution's order. Empty when it keeps no list. */
  list(_tenantId: string, _requestType: ExecutableRequestType): Promise<RequestReason[]>;
}

export const UNKNOWN_REASON_MESSAGE = "Choose a reason from your institution's list.";
