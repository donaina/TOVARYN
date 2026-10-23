// Retention configuration and legal-hold rules (ticket B12.2a).
//
// Grounded in docs/07-Database/09-Data_Retention_and_Archival.md §3-§8,
// §20-§23, §57-§58 and §65, and docs/07-Database/11-Audit_Data_Model.md §57.7.
//
// Two rules dominate this module:
//
//   §65  no duration is invented. There is no default, no fallback and no
//        "reasonable" value. A policy exists only because an institution supplied
//        every duration, and an omitted duration is a validation error.
//   §22  a hold overrides ordinary deletion. The matching rule is pure so the
//        deletion slice can reuse it rather than reinterpreting the hold scope in
//        SQL alone.
//
// The vocabulary is open but shape-checked. `audit_event` is the one category the
// current status query knows how to count; it is a data category, not a duration.

export const AUDIT_RETENTION_CATEGORY = "audit_event";

// A technical Date/interval bound, not a policy recommendation. Institutional
// durations are expected to be far below it; the bound only stops a malformed
// value from overflowing the cutoff calculation.
export const RETENTION_MAX_DAYS = 3_650_000;

const CATEGORY = /^[a-z][a-z0-9_.-]{0,63}$/;
const RESOURCE_TYPE = /^[A-Z][A-Z0-9_]{1,63}$/;
const SAFE_ID = /^[A-Za-z0-9_.:-]{1,200}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

export interface RetentionPolicyInput {
  dataCategory: string;
  /** Days in the primary operational store before archival is due. */
  activeRetentionDays: number;
  /** Total days before ordinary deletion is due. Must be >= active. */
  archiveRetentionDays: number;
  /** A policy may be configured but disabled; both are explicit. */
  enabled: boolean;
}

export interface RetentionPolicy extends RetentionPolicyInput {
  id: string;
  tenantId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface RetentionPolicyVersion extends RetentionPolicyInput {
  policyId: string;
  tenantId: string;
  version: number;
  effectiveFrom: string;
  createdAt: string;
  createdBy: string;
}

export interface RetentionHoldInput {
  dataCategory: string;
  /** Both resource fields must be present or both absent. */
  resourceType?: string | null;
  resourceId?: string | null;
  /** Optional record-time bounds; the range is half-open [from, to). */
  scopeFrom?: string | null;
  scopeTo?: string | null;
  reason: string;
  authority: string;
  effectiveFrom?: string;
  createdBy: string;
}

export interface RetentionHold extends Required<Omit<RetentionHoldInput, "effectiveFrom">> {
  id: string;
  tenantId: string;
  effectiveFrom: string;
  releasedAt: string | null;
  releasedBy: string | null;
  releaseReason: string | null;
  createdAt: string;
}

export interface RetentionStatus {
  tenantId: string;
  dataCategory: string;
  asOf: string;
  supported: boolean;
  configured: boolean;
  enabled: boolean;
  policyVersion: number | null;
  archiveCutoff: string | null;
  dueCount: number;
  heldCount: number;
  eligibleCount: number;
  activeHoldCount: number;
}

export interface RetentionValidationIssue {
  field: string;
  message: string;
}

export class RetentionValidationError extends Error {
  readonly issues: readonly RetentionValidationIssue[];

  constructor(issues: readonly RetentionValidationIssue[]) {
    super(`Invalid retention input: ${issues.map((issue) => `${issue.field}: ${issue.message}`).join("; ")}`);
    this.name = "RetentionValidationError";
    this.issues = issues;
  }
}

function nonBlank(value: unknown, field: string, max: number, issues: RetentionValidationIssue[]): string {
  if (typeof value !== "string" || value.trim() === "") {
    issues.push({ field, message: "must be a non-empty string." });
    return "";
  }
  const normalized = value.trim();
  if (normalized.length > max) {
    issues.push({ field, message: `must be at most ${max} characters.` });
  }
  return normalized;
}

function optionalTimestamp(
  value: unknown,
  field: string,
  issues: RetentionValidationIssue[]
): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !ISO_UTC.test(value) || Number.isNaN(Date.parse(value))) {
    issues.push({ field, message: "must be an ISO-8601 UTC timestamp." });
    return null;
  }
  return new Date(value).toISOString();
}

export function isRetentionCategory(value: string): boolean {
  return CATEGORY.test(value);
}

export function isRetentionTimestamp(value: string): boolean {
  return ISO_UTC.test(value) && !Number.isNaN(Date.parse(value));
}

export function validateRetentionPolicyInput(input: RetentionPolicyInput): RetentionPolicyInput {
  const issues: RetentionValidationIssue[] = [];
  const dataCategory = nonBlank(input.dataCategory, "dataCategory", 64, issues);
  if (dataCategory !== "" && !CATEGORY.test(dataCategory)) {
    issues.push({
      field: "dataCategory",
      message: "must start with a lowercase letter and contain only lowercase letters, digits, '_', '.' or '-'."
    });
  }

  const active = input.activeRetentionDays;
  const archive = input.archiveRetentionDays;
  if (!Number.isSafeInteger(active) || active < 1 || active > RETENTION_MAX_DAYS) {
    issues.push({
      field: "activeRetentionDays",
      message: `must be an integer between 1 and ${RETENTION_MAX_DAYS}.`
    });
  }
  const archiveValid =
    Number.isSafeInteger(archive) && archive >= 1 && archive <= RETENTION_MAX_DAYS;
  if (!archiveValid) {
    issues.push({
      field: "archiveRetentionDays",
      message: `must be an integer between 1 and ${RETENTION_MAX_DAYS}.`
    });
  } else if (
    Number.isSafeInteger(active) &&
    active >= 1 &&
    active <= RETENTION_MAX_DAYS &&
    archive < active
  ) {
    issues.push({
      field: "archiveRetentionDays",
      message: "must be greater than or equal to activeRetentionDays."
    });
  }
  if (typeof input.enabled !== "boolean") {
    issues.push({ field: "enabled", message: "must be a boolean." });
  }

  if (issues.length > 0) throw new RetentionValidationError(issues);
  return {
    dataCategory,
    activeRetentionDays: active,
    archiveRetentionDays: archive,
    enabled: input.enabled
  };
}

export function validateRetentionHoldInput(input: RetentionHoldInput): RetentionHoldInput {
  const issues: RetentionValidationIssue[] = [];
  const dataCategory = nonBlank(input.dataCategory, "dataCategory", 64, issues);
  if (dataCategory !== "" && !CATEGORY.test(dataCategory)) {
    issues.push({
      field: "dataCategory",
      message: "must start with a lowercase letter and contain only lowercase letters, digits, '_', '.' or '-'."
    });
  }

  const reason = nonBlank(input.reason, "reason", 1000, issues);
  const authority = nonBlank(input.authority, "authority", 200, issues);
  const createdBy = nonBlank(input.createdBy, "createdBy", 200, issues);

  const resourceType = input.resourceType ?? null;
  const resourceId = input.resourceId ?? null;
  if ((resourceType === null) !== (resourceId === null)) {
    issues.push({
      field: "resourceType/resourceId",
      message: "must both be present or both be absent."
    });
  }
  if (resourceType !== null) {
    if (!RESOURCE_TYPE.test(resourceType)) {
      issues.push({
        field: "resourceType",
        message: "must be uppercase letters, digits or '_' and 2-64 characters."
      });
    }
  }
  if (resourceId !== null) {
    const id = nonBlank(resourceId, "resourceId", 200, issues);
    if (id !== "" && !SAFE_ID.test(id)) {
      issues.push({
        field: "resourceId",
        message: "must contain only letters, digits, '_', '.', ':' or '-'."
      });
    }
  }

  const scopeFrom = optionalTimestamp(input.scopeFrom, "scopeFrom", issues);
  const scopeTo = optionalTimestamp(input.scopeTo, "scopeTo", issues);
  if (scopeFrom !== null && scopeTo !== null && scopeTo <= scopeFrom) {
    issues.push({ field: "scopeTo", message: "must be after scopeFrom." });
  }

  const effectiveFrom =
    optionalTimestamp(input.effectiveFrom, "effectiveFrom", issues) ?? new Date().toISOString();

  if (issues.length > 0) throw new RetentionValidationError(issues);
  return {
    dataCategory,
    resourceType,
    resourceId,
    scopeFrom,
    scopeTo,
    reason,
    authority,
    effectiveFrom,
    createdBy
  };
}

/**
 * The half-open record-time window a hold covers. A hold with no bounds covers
 * every record in its category.
 */
export function holdCovers(
  hold: Pick<RetentionHold, "resourceType" | "resourceId" | "scopeFrom" | "scopeTo">,
  event: { resourceType: string; resourceId: string; recordedAt: string }
): boolean {
  if (hold.resourceType !== null && hold.resourceType !== event.resourceType) return false;
  if (hold.resourceId !== null && hold.resourceId !== event.resourceId) return false;
  if (hold.scopeFrom !== null && event.recordedAt < hold.scopeFrom) return false;
  if (hold.scopeTo !== null && event.recordedAt >= hold.scopeTo) return false;
  return true;
}

/**
 * The ordinary-deletion cutoff: records with `recordedAt < cutoff` are due.
 * Nothing is deleted here; the status query and the future job share the rule.
 */
export function retentionCutoff(
  policy: Pick<RetentionPolicy, "archiveRetentionDays">,
  asOf: string
): string {
  if (!isRetentionTimestamp(asOf)) {
    throw new RangeError("asOf must be an ISO-8601 UTC timestamp.");
  }
  const millis = Date.parse(asOf) - policy.archiveRetentionDays * 24 * 60 * 60 * 1000;
  return new Date(millis).toISOString();
}
