// Retention configuration and legal-hold rules (ticket B12.2a).
//
// Pure tests only. The database-backed store and status query live in
// tests/db/retention-store.test.mjs.

import test from "node:test";
import assert from "node:assert/strict";

import {
  AUDIT_RETENTION_CATEGORY,
  holdCovers,
  retentionCutoff,
  RetentionValidationError,
  validateRetentionHoldInput,
  validateRetentionPolicyInput
} from "../../apps/api/src/domain/retention.ts";
import {
  formatRetentionStatus,
  parseRetentionStatusCommand,
  RetentionStatusUsageError
} from "../../apps/api/src/worker/retention-status.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";

function policy(overrides = {}) {
  return {
    dataCategory: AUDIT_RETENTION_CATEGORY,
    activeRetentionDays: 30,
    archiveRetentionDays: 90,
    enabled: false,
    ...overrides
  };
}

function hold(overrides = {}) {
  return {
    dataCategory: AUDIT_RETENTION_CATEGORY,
    reason: "Synthetic investigation hold",
    authority: "Synthetic compliance authority",
    createdBy: "user:compliance",
    ...overrides
  };
}

function issueFields(fn) {
  try {
    fn();
    assert.fail("expected RetentionValidationError");
  } catch (error) {
    assert.ok(error instanceof RetentionValidationError);
    return error.issues.map((issue) => issue.field);
  }
}

test("accepts a complete policy with archive >= active", () => {
  assert.deepEqual(validateRetentionPolicyInput(policy()), policy());
});

test("does not invent or default a missing duration", () => {
  assert.deepEqual(issueFields(() => validateRetentionPolicyInput(policy({ activeRetentionDays: 0 }))), [
    "activeRetentionDays"
  ]);
  assert.deepEqual(issueFields(() => validateRetentionPolicyInput(policy({ archiveRetentionDays: 0 }))), [
    "archiveRetentionDays"
  ]);
  assert.deepEqual(
    issueFields(() => validateRetentionPolicyInput(policy({ activeRetentionDays: 90, archiveRetentionDays: 30 }))),
    ["archiveRetentionDays"]
  );
});

test("rejects non-integer durations and a malformed category", () => {
  assert.deepEqual(
    issueFields(() => validateRetentionPolicyInput(policy({ activeRetentionDays: 1.5 }))),
    ["activeRetentionDays"]
  );
  assert.deepEqual(
    issueFields(() => validateRetentionPolicyInput(policy({ dataCategory: "Audit/Event" }))),
    ["dataCategory"]
  );
  assert.deepEqual(issueFields(() => validateRetentionPolicyInput(policy({ enabled: "false" }))), [
    "enabled"
  ]);
});

test("hold resource fields must be supplied together", () => {
  assert.deepEqual(
    issueFields(() => validateRetentionHoldInput(hold({ resourceType: "OPERATIONAL_REQUEST" }))),
    ["resourceType/resourceId"]
  );
  assert.deepEqual(
    issueFields(() => validateRetentionHoldInput(hold({ resourceId: "REQ-1" }))),
    ["resourceType/resourceId"]
  );
});

test("hold date range is half-open and ordered", () => {
  assert.deepEqual(
    issueFields(() =>
      validateRetentionHoldInput(
        hold({
          scopeFrom: "2026-10-02T00:00:00.000Z",
          scopeTo: "2026-10-01T00:00:00.000Z"
        })
      )
    ),
    ["scopeTo"]
  );
  assert.deepEqual(
    issueFields(() =>
      validateRetentionHoldInput(
        hold({
          scopeFrom: "2026-10-01T00:00:00.000Z",
          scopeTo: "2026-10-01T00:00:00.000Z"
        })
      )
    ),
    ["scopeTo"]
  );
});

test("hold rejects blank reason, authority and creator", () => {
  const fields = issueFields(() => validateRetentionHoldInput(hold({ reason: " ", authority: "", createdBy: "" })));
  assert.deepEqual(fields, ["reason", "authority", "createdBy"]);
});

test("hold effect covers resource and time bounds without leaking past the half-open end", () => {
  const scoped = hold({
    resourceType: "OPERATIONAL_REQUEST",
    resourceId: "REQ-1",
    scopeFrom: "2026-10-01T00:00:00.000Z",
    scopeTo: "2026-10-02T00:00:00.000Z"
  });
  assert.equal(
    holdCovers(scoped, {
      resourceType: "OPERATIONAL_REQUEST",
      resourceId: "REQ-1",
      recordedAt: "2026-10-01T12:00:00.000Z"
    }),
    true
  );
  assert.equal(
    holdCovers(scoped, {
      resourceType: "OPERATIONAL_REQUEST",
      resourceId: "REQ-2",
      recordedAt: "2026-10-01T12:00:00.000Z"
    }),
    false
  );
  assert.equal(
    holdCovers(scoped, {
      resourceType: "OPERATIONAL_REQUEST",
      resourceId: "REQ-1",
      recordedAt: "2026-10-02T00:00:00.000Z"
    }),
    false
  );
});

test("cutoff is computed from the supplied archive duration, not a default", () => {
  assert.equal(
    retentionCutoff({ archiveRetentionDays: 30 }, "2026-10-31T00:00:00.000Z"),
    "2026-10-01T00:00:00.000Z"
  );
  assert.throws(() => retentionCutoff({ archiveRetentionDays: 30 }, "not-a-time"), RangeError);
});

test("status output names the ingestion clock and never implies deletion", () => {
  const output = formatRetentionStatus({
    tenantId: TENANT,
    dataCategory: AUDIT_RETENTION_CATEGORY,
    asOf: "2026-10-31T00:00:00.000Z",
    supported: true,
    configured: true,
    enabled: false,
    policyVersion: 1,
    archiveCutoff: "2026-10-01T00:00:00.000Z",
    dueCount: 2,
    heldCount: 1,
    eligibleCount: 1,
    activeHoldCount: 1
  });
  assert.match(output, /Archive cutoff \(recorded_at\): 2026-10-01T00:00:00\.000Z/);
  assert.match(output, /Deletion: not implemented in B12\.2a/);
});

test("status command requires an explicit tenant and defaults only the category", () => {
  const command = parseRetentionStatusCommand(["--tenant", TENANT], { DATABASE_URL: "postgres://x/y" });
  assert.equal(command.tenantId, TENANT);
  assert.equal(command.dataCategory, AUDIT_RETENTION_CATEGORY);
  assert.equal(command.json, false);
  assert.throws(
    () => parseRetentionStatusCommand([], { DATABASE_URL: "postgres://x/y" }),
    RetentionStatusUsageError
  );
  assert.throws(
    () => parseRetentionStatusCommand(["--tenant", "not-a-uuid"], { DATABASE_URL: "postgres://x/y" }),
    RetentionStatusUsageError
  );
  assert.throws(
    () =>
      parseRetentionStatusCommand(["--tenant", TENANT, "--as-of", "2026-10-23"], {
        DATABASE_URL: "postgres://x/y"
      }),
    RetentionStatusUsageError
  );
});

test("status command never invents a DATABASE_URL", () => {
  assert.throws(
    () => parseRetentionStatusCommand(["--tenant", TENANT], {}),
    RetentionStatusUsageError
  );
});
