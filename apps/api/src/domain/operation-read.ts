// Domain types for the operation status route (GET /api/v1/operations/{operationId}).

export type OperationStatus =
  | "PENDING"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED"
  | "UNKNOWN";

export const OPERATION_STATUSES: readonly OperationStatus[] = [
  "PENDING",
  "RUNNING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
  "UNKNOWN"
] as const;

export function isOperationStatus(value: unknown): value is OperationStatus {
  return typeof value === "string" && (OPERATION_STATUSES as readonly string[]).includes(value);
}

export interface OperationDetail {
  id: string;
  tenantId: string;
  requestId: string;
  operationType: string;
  status: OperationStatus;
  externalReference: string | null;
  attemptCount: number;
  createdAt: string;
  updatedAt: string;
  /** Who asked for and who approved the change. Neither may settle it. */
  makerSubject: string;
  initiatedBySubject: string | null;
  /** What a colleague recorded, when the core banking system did not say. */
  resolution: { at: string; by: string | null; note: string | null; evidenceReference: string | null } | null;
  /** Checks that settled nothing, oldest first. */
  enquiries: { at: string; by: string; note: string | null; evidenceReference: string | null }[];
}

export interface OperationReadStore {
  get(_tenantId: string, _operationId: string): Promise<OperationDetail | null>;
}
