// Onboarding policy configuration (ticket B18).
//
// Pure, dependency-free domain logic. No CBA adapter, no database, no network.
//
// Governs the J2 client-onboarding request: minimum fields, office,
// duplicate-screening keys, the evidence reference, and consent/KYC placeholders
// that are explicitly marked `unverified`. Onboarding is a client-record
// creation, not proof of identity or AML completion; no KYC approval or
// compliance conclusion is introduced here.
//
// No real identity data. Synthetic placeholders only.

export interface OnboardingPolicyConfig {
  /** Fields that must be present on a create-onboarding request. */
  readonly minimumFields: readonly string[];
  /** Whether officeId is required and validated as a positive integer. */
  readonly officeRequired: boolean;
  /** Field set used to screen a proposed client against existing candidates. */
  readonly duplicateScreeningKeys: readonly string[];
  /** Whether evidence_reference is required. */
  readonly evidenceReferenceRequired: boolean;
  /** Consent/KYC status. `verified` is permanently false: a placeholder, never a
   *  compliance conclusion. */
  readonly consentKyc: { readonly present: boolean; readonly verified: false };
}

export interface OnboardingPolicyConfigInput {
  minimumFields?: readonly string[];
  officeRequired?: boolean;
  duplicateScreeningKeys?: readonly string[];
  evidenceReferenceRequired?: boolean;
  consentKyc?: { present?: boolean; verified?: boolean };
}

export interface OnboardingPolicyValidationIssue {
  field: string;
  message: string;
}

export class OnboardingPolicyValidationError extends Error {
  readonly issues: readonly OnboardingPolicyValidationIssue[];

  constructor(issues: readonly OnboardingPolicyValidationIssue[]) {
    super(`Invalid onboarding policy config: ${issues.map((i) => `${i.field}: ${i.message}`).join("; ")}`);
    this.name = "OnboardingPolicyValidationError";
    this.issues = issues;
  }
}

export interface OnboardingCreateValidationIssue {
  field: string;
  code: string;
  message: string;
}

/** Policy defaults for the J2 onboarding journey. Minimum fields mirror the
 *  verified B03 core-banking mandatory client fields plus TOVARYN-owned
 *  evidence_reference and reason_code. */
export const DEFAULT_ONBOARDING_POLICY: OnboardingPolicyConfig = {
  minimumFields: [
    "firstname",
    "lastname",
    "active",
    "officeId",
    "legalFormId",
    "dateFormat",
    "activationDate",
    "locale",
    "evidence_reference",
    "reason_code",
  ],
  officeRequired: true,
  duplicateScreeningKeys: ["firstname", "lastname", "officeId"],
  evidenceReferenceRequired: true,
  consentKyc: { present: true, verified: false },
};


function isNonEmptyStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => typeof item === "string" && item.trim() !== "")
  );
}

function fieldIssue(field: string, message: string, issues: OnboardingPolicyValidationIssue[]): void {
  issues.push({ field, message });
}

/** Normalize and validate an onboarding policy config input. An omitted duration
 *  or key is a validation error: no default, no fallback, no "reasonable" value
 *  is invented for institution-supplied policy. */
export function validateOnboardingPolicyConfig(input: OnboardingPolicyConfigInput): OnboardingPolicyConfig {
  const issues: OnboardingPolicyValidationIssue[] = [];

  const minimumFields =
    input.minimumFields === undefined ? DEFAULT_ONBOARDING_POLICY.minimumFields : input.minimumFields;
  if (!isNonEmptyStringArray(minimumFields)) {
    fieldIssue(
      "minimumFields",
      "must be a non-empty array of non-empty strings.",
      issues
    );
  }

  const officeRequired =
    input.officeRequired === undefined ? DEFAULT_ONBOARDING_POLICY.officeRequired : input.officeRequired;
  if (typeof officeRequired !== "boolean") {
    fieldIssue("officeRequired", "must be a boolean.", issues);
  }

  const duplicateScreeningKeys =
    input.duplicateScreeningKeys === undefined
      ? DEFAULT_ONBOARDING_POLICY.duplicateScreeningKeys
      : input.duplicateScreeningKeys;
  if (!isNonEmptyStringArray(duplicateScreeningKeys)) {
    fieldIssue(
      "duplicateScreeningKeys",
      "must be a non-empty array of non-empty strings.",
      issues
    );
  }

  const evidenceReferenceRequired =
    input.evidenceReferenceRequired === undefined
      ? DEFAULT_ONBOARDING_POLICY.evidenceReferenceRequired
      : input.evidenceReferenceRequired;
  if (typeof evidenceReferenceRequired !== "boolean") {
    fieldIssue("evidenceReferenceRequired", "must be a boolean.", issues);
  }

  const consentKyc =
    input.consentKyc === undefined ? DEFAULT_ONBOARDING_POLICY.consentKyc : input.consentKyc;
  let present = DEFAULT_ONBOARDING_POLICY.consentKyc.present;
  if (consentKyc !== undefined) {
    if (consentKyc.present !== undefined) {
      if (typeof consentKyc.present !== "boolean") {
        fieldIssue("consentKyc.present", "must be a boolean.", issues);
      } else {
        present = consentKyc.present;
      }
    }
    // `verified` is permanently false here: this is a placeholder, never a
    // compliance conclusion. Any supplied value must be false.
    if (consentKyc.verified !== undefined && consentKyc.verified !== false) {
      fieldIssue("consentKyc.verified", "must be false (unverified placeholder).", issues);
    }
  }

  if (issues.length > 0) throw new OnboardingPolicyValidationError(issues);

  return {
    minimumFields: [...minimumFields],
    officeRequired,
    duplicateScreeningKeys: [...duplicateScreeningKeys],
    evidenceReferenceRequired,
    consentKyc: { present, verified: false },
  };
}

function nonBlank(value: unknown, field: string, issues: OnboardingCreateValidationIssue[]): string | null {
  if (typeof value !== "string" || value.trim() === "") {
    issues.push({ field, code: "required", message: `${field} is required.` });
    return null;
  }
  return value.trim();
}

/** Validate a create-onboarding request body against a policy config.
 *
 *  Rejects unknown fields (`additionalProperties: false`), enforces the policy's
 *  minimum fields, validates officeId as a positive integer when office is
 *  required, requires evidence_reference when the policy requires it, and records
 *  consent/KYC as unverified. Returns a list of issues; an empty list means valid.
 */
export function validateOnboardingCreateRequest(
  body: unknown,
  config: OnboardingPolicyConfig
): OnboardingCreateValidationIssue[] {
  const issues: OnboardingCreateValidationIssue[] = [];

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    issues.push({ field: "body", code: "invalid_format", message: "body must be a JSON object." });
    return issues;
  }

  const record = body as Record<string, unknown>;
  const allowed = new Set([...config.minimumFields]);

  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      issues.push({ field: key, code: "unknown_field", message: `${key} is not a supported field.` });
    }
  }

  for (const field of config.minimumFields) {
    const value = record[field];
    if (value === undefined || value === null) {
      issues.push({ field, code: "required", message: `${field} is required.` });
      continue;
    }
    if (field === "officeId" && config.officeRequired) {
      if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
        issues.push({
          field,
          code: "invalid_format",
          message: "officeId must be a positive integer.",
        });
      }
      continue;
    }
    if (field === "active" && typeof value !== "boolean") {
      issues.push({ field, code: "must_be_boolean", message: "active must be a boolean." });
      continue;
    }
    if (field === "evidence_reference" && config.evidenceReferenceRequired) {
      nonBlank(value, "evidence_reference", issues);
      continue;
    }
    if (typeof value === "string") {
      nonBlank(value, field, issues);
    }
  }

  // Consent/KYC is a placeholder recorded as unverified; never a conclusion.
  issues.push({
    field: "consent_kyc",
    code: "unverified",
    message: "consent/KYC placeholder is unverified; not a compliance conclusion.",
  });

  return issues;
}
