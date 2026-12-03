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
}

export interface OperationReadStore {
  get(_tenantId: string, _operationId: string): Promise<OperationDetail | null>;
}
