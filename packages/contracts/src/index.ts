export type InstitutionId = string;
export type CorrelationId = string;
export type OperationStatus = "PENDING" | "APPROVED" | "REJECTED" | "EXECUTING" | "SUCCEEDED" | "FAILED" | "UNKNOWN";
export interface DependencyHealth { status: "unconfigured" | "up" | "down"; checkedAt?: string }
