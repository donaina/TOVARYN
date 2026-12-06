import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_ONBOARDING_POLICY,
  OnboardingPolicyValidationError,
  validateOnboardingCreateRequest,
  validateOnboardingPolicyConfig,
} from "../../apps/api/src/domain/onboarding-policy.js";

// ── Default policy ─────────────────────────────────────────────────────────

test("default policy carries the J2 minimum fields and unverified consent/KYC", () => {
  assert.deepEqual(DEFAULT_ONBOARDING_POLICY.minimumFields, [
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
  ]);
  assert.equal(DEFAULT_ONBOARDING_POLICY.officeRequired, true);
  assert.deepEqual(DEFAULT_ONBOARDING_POLICY.duplicateScreeningKeys, ["firstname", "lastname", "officeId"]);
  assert.equal(DEFAULT_ONBOARDING_POLICY.evidenceReferenceRequired, true);
  assert.equal(DEFAULT_ONBOARDING_POLICY.consentKyc.present, true);
  assert.equal(DEFAULT_ONBOARDING_POLICY.consentKyc.verified, false);
});

// ── Config validation ──────────────────────────────────────────────────────

test("valid config input normalizes to the policy shape", () => {
  const config = validateOnboardingPolicyConfig({
    minimumFields: ["firstname", "lastname", "officeId"],
    officeRequired: true,
    duplicateScreeningKeys: ["firstname", "officeId"],
    evidenceReferenceRequired: true,
    consentKyc: { present: true, verified: false },
  });

  assert.deepEqual(config.minimumFields, ["firstname", "lastname", "officeId"]);
  assert.equal(config.officeRequired, true);
  assert.deepEqual(config.duplicateScreeningKeys, ["firstname", "officeId"]);
  assert.equal(config.evidenceReferenceRequired, true);
  assert.equal(config.consentKyc.present, true);
  assert.equal(config.consentKyc.verified, false);
});

test("omitted fields fall back to defaults", () => {
  const config = validateOnboardingPolicyConfig({});
  assert.deepEqual(config.minimumFields, DEFAULT_ONBOARDING_POLICY.minimumFields);
  assert.equal(config.officeRequired, DEFAULT_ONBOARDING_POLICY.officeRequired);
  assert.equal(config.consentKyc.verified, false);
});

test("empty minimumFields is rejected (no invented default)", () => {
  assert.throws(
    () => validateOnboardingPolicyConfig({ minimumFields: [] }),
    (error) => error instanceof OnboardingPolicyValidationError
  );
});

test("non-string entries in minimumFields are rejected", () => {
  assert.throws(
    () => validateOnboardingPolicyConfig({ minimumFields: ["firstname", 7] }),
    (error) => error instanceof OnboardingPolicyValidationError
  );
});

test("consentKyc.verified must be false (unverified placeholder)", () => {
  assert.throws(
    () => validateOnboardingPolicyConfig({ consentKyc: { present: true, verified: true } }),
    (error) => error instanceof OnboardingPolicyValidationError
  );
});

test("config output always marks consent/KYC unverified even if omitted", () => {
  const config = validateOnboardingPolicyConfig({ consentKyc: { present: true } });
  assert.equal(config.consentKyc.verified, false);
});

test("validation error carries per-field issues", () => {
  try {
    validateOnboardingPolicyConfig({ minimumFields: [] });
    assert.fail("expected OnboardingPolicyValidationError");
  } catch (error) {
    assert.equal(error.name, "OnboardingPolicyValidationError");
    assert.ok(Array.isArray(error.issues));
    assert.ok(error.issues.some((issue) => issue.field === "minimumFields"));
  }
});

// ── Create-request validation ──────────────────────────────────────────────

test("valid create request against default policy reports no issues", () => {
  const body = {
    firstname: "Ada",
    lastname: "Lovelace",
    active: true,
    officeId: 1,
    legalFormId: 2,
    dateFormat: "dd MM yyyy",
    activationDate: "2026-01-01",
    locale: "en",
    evidence_reference: "ev-123",
    reason_code: "new-client",
  };

  const issues = validateOnboardingCreateRequest(body, DEFAULT_ONBOARDING_POLICY);
  assert.equal(issues.length, 1, "only the consent/KYC unverified placeholder is reported");
  assert.equal(issues[0].field, "consent_kyc");
  assert.equal(issues[0].code, "unverified");
});

test("unknown field is rejected", () => {
  const body = {
    firstname: "Ada",
    lastname: "Lovelace",
    active: true,
    officeId: 1,
    legalFormId: 2,
    dateFormat: "dd MM yyyy",
    activationDate: "2026-01-01",
    locale: "en",
    evidence_reference: "ev-123",
    reason_code: "new-client",
    extra_field: "nope",
  };

  const issues = validateOnboardingCreateRequest(body, DEFAULT_ONBOARDING_POLICY);
  assert.ok(issues.some((issue) => issue.field === "extra_field" && issue.code === "unknown_field"));
});

test("missing minimum fields are reported", () => {
  const issues = validateOnboardingCreateRequest({}, DEFAULT_ONBOARDING_POLICY);
  const missing = issues.filter((issue) => issue.code === "required").map((issue) => issue.field);
  assert.ok(missing.includes("firstname"));
  assert.ok(missing.includes("officeId"));
  assert.ok(missing.includes("evidence_reference"));
  assert.ok(missing.includes("reason_code"));
});

test("officeId must be a positive integer", () => {
  const base = {
    firstname: "Ada",
    lastname: "Lovelace",
    active: true,
    legalFormId: 2,
    dateFormat: "dd MM yyyy",
    activationDate: "2026-01-01",
    locale: "en",
    evidence_reference: "ev-123",
    reason_code: "new-client",
  };

  assert.ok(
    validateOnboardingCreateRequest({ ...base, officeId: 0 }, DEFAULT_ONBOARDING_POLICY).some(
      (issue) => issue.field === "officeId"
    )
  );
  assert.ok(
    validateOnboardingCreateRequest({ ...base, officeId: -1 }, DEFAULT_ONBOARDING_POLICY).some(
      (issue) => issue.field === "officeId"
    )
  );
  assert.ok(
    validateOnboardingCreateRequest({ ...base, officeId: 1.5 }, DEFAULT_ONBOARDING_POLICY).some(
      (issue) => issue.field === "officeId"
    )
  );
  assert.ok(
    validateOnboardingCreateRequest({ ...base, officeId: "1" }, DEFAULT_ONBOARDING_POLICY).some(
      (issue) => issue.field === "officeId"
    )
  );

  const valid = validateOnboardingCreateRequest({ ...base, officeId: 1 }, DEFAULT_ONBOARDING_POLICY);
  assert.equal(valid.filter((issue) => issue.field === "officeId").length, 0);
});

test("missing evidence_reference is reported when required", () => {
  const body = {
    firstname: "Ada",
    lastname: "Lovelace",
    active: true,
    officeId: 1,
    legalFormId: 2,
    dateFormat: "dd MM yyyy",
    activationDate: "2026-01-01",
    locale: "en",
    reason_code: "new-client",
  };

  const issues = validateOnboardingCreateRequest(body, DEFAULT_ONBOARDING_POLICY);
  assert.ok(issues.some((issue) => issue.field === "evidence_reference" && issue.code === "required"));
});

test("non-object body is rejected", () => {
  assert.ok(validateOnboardingCreateRequest(null, DEFAULT_ONBOARDING_POLICY).some((issue) => issue.field === "body"));
  assert.ok(validateOnboardingCreateRequest("nope", DEFAULT_ONBOARDING_POLICY).some((issue) => issue.field === "body"));
  assert.ok(validateOnboardingCreateRequest([1, 2], DEFAULT_ONBOARDING_POLICY).some((issue) => issue.field === "body"));
});

test("evidence_reference blank is rejected", () => {
  const base = {
    firstname: "Ada",
    lastname: "Lovelace",
    active: true,
    officeId: 1,
    legalFormId: 2,
    dateFormat: "dd MM yyyy",
    activationDate: "2026-01-01",
    locale: "en",
    evidence_reference: "   ",
    reason_code: "new-client",
  };

  const issues = validateOnboardingCreateRequest(base, DEFAULT_ONBOARDING_POLICY);
  assert.ok(issues.some((issue) => issue.field === "evidence_reference"));
});
