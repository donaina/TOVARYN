// Contract test for the governed OpenAPI artifact
// (docs/06-API/09-OpenAPI_Governance.md).
//
// The point of this file is to stop the contract and the code drifting apart.
// Issue #19 exists precisely because the B06 schema and the OpenAPI disagreed
// about a status vocabulary without anything catching it. Structural checks here
// are cheap and would have caught it.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { OUTCOME_STATUSES, REQUEST_WORKFLOW_STATUSES } from "../../apps/api/src/domain/request-workflow.ts";
import {
  AUDIT_ACTOR_TYPES,
  AUDIT_EVENT_TYPES,
  AUDIT_OUTCOMES,
  AUDIT_SCOPES
} from "../../apps/api/src/domain/audit.ts";
import {
  CASE_PRIORITIES,
  CASE_SLA_STATES,
  CASE_STATUSES
} from "../../apps/api/src/domain/case.ts";
import {
  ANNOTATION_PAGE_LIMIT_DEFAULT,
  ANNOTATION_PAGE_LIMIT_MAX,
  COMMENT_PURPOSES,
  COMMENT_VISIBILITIES
} from "../../apps/api/src/domain/case-annotations.ts";
import {
  NOTIFICATION_AUDIENCES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_DELIVERY_STATUSES,
  NOTIFICATION_OUTCOME_BASES,
  NOTIFICATION_PRIORITIES,
  NOTIFICATION_RECEIPT_STATUSES,
  NOTIFICATION_STATUSES
} from "../../apps/api/src/domain/notification.ts";
import { PERMISSIONS } from "../../apps/api/src/auth/model.ts";

const SPEC_PATH = fileURLToPath(
  new URL("../../schemas/openapi/mvp-read-and-status.openapi.json", import.meta.url)
);
const spec = JSON.parse(readFileSync(SPEC_PATH, "utf8"));

const HTTP_METHODS = ["get", "post", "put", "patch", "delete"];

function operations() {
  const list = [];
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const method of Object.keys(item)) {
      if (HTTP_METHODS.includes(method)) list.push({ path, method, op: item[method] });
    }
  }
  return list;
}

/** Collect every `$ref` string anywhere in the document. */
function collectRefs(node, found = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, found);
  } else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string") found.push(value);
      else collectRefs(value, found);
    }
  }
  return found;
}

function resolveRef(ref) {
  assert.ok(ref.startsWith("#/"), `only local refs are expected, got ${ref}`);
  let node = spec;
  for (const segment of ref.slice(2).split("/")) {
    node = node?.[segment];
    if (node === undefined) return undefined;
  }
  return node;
}

test("the specification is a valid document with the metadata governance §11 requires", () => {
  assert.match(spec.openapi, /^3\.1\./);
  assert.ok(spec.info.title);
  assert.ok(spec.info.version);
  assert.ok(spec.info.description);
  assert.ok(spec.tags?.length > 0);
});

test("every operation has a unique, stable operationId (governance §12)", () => {
  const ids = operations().map(({ op }) => op.operationId);
  assert.ok(ids.length > 0);
  for (const id of ids) assert.ok(typeof id === "string" && id.length > 0, "operationId missing");
  assert.equal(new Set(ids).size, ids.length, "operationIds must be unique");
});

test("every $ref resolves (governance §32)", () => {
  const refs = collectRefs(spec);
  assert.ok(refs.length > 0, "expected the document to use refs");
  for (const ref of refs) assert.ok(resolveRef(ref) !== undefined, `unresolved ref: ${ref}`);
});

test("every protected operation declares a security requirement (governance §24)", () => {
  for (const { path, method, op } of operations()) {
    assert.ok(op.responses && Object.keys(op.responses).length > 0, `${method} ${path} has no responses`);
    if (path.startsWith("/api/v1/")) {
      const effective = op.security ?? spec.security;
      assert.ok(Array.isArray(effective) && effective.length > 0, `${method} ${path} has no security`);
    }
  }
});

test("the request workflow status enum in the contract matches the code exactly", () => {
  // This is the drift guard. If the state machine gains or renames a status and
  // the contract is not updated, this fails.
  const contractEnum = spec.components.schemas.OperationalRequest.properties.status.enum;
  assert.deepEqual(contractEnum, [...REQUEST_WORKFLOW_STATUSES]);
});

test("the outcome status enum in the contract matches the code exactly", () => {
  const contractEnum = spec.components.schemas.OperationalRequest.properties.outcome_status.enum;
  assert.deepEqual(contractEnum, [...OUTCOME_STATUSES]);
});

test("the workflow status and the outcome status are separate fields", () => {
  // Approval must not be readable as execution. They must never share an enum.
  const request = spec.components.schemas.OperationalRequest.properties;
  assert.notDeepEqual(request.status.enum, request.outcome_status.enum);
  assert.ok(!request.status.enum.includes("SUCCEEDED"));
  assert.ok(!request.outcome_status.enum.includes("APPROVED"));
});

test("the initial status documented on the receipt is the state machine's initial state", () => {
  assert.equal(spec.components.schemas.PhoneChangeRequestReceipt.properties.status.const, "PENDING_APPROVAL");
  assert.equal(REQUEST_WORKFLOW_STATUSES[0], "PENDING_APPROVAL");
});

test("the withdrawal endpoint returns the CANCELLED status (reviewed decision Q2)", () => {
  const withdraw = spec.paths["/api/v1/phone-change-requests/{requestId}/withdraw"]?.post;
  assert.ok(withdraw, "withdraw operation is missing");
  assert.equal(withdraw.operationId, "withdrawPhoneChangeRequest");

  const receipt = resolveRef(withdraw.responses["200"].content["application/json"].schema.$ref);
  assert.equal(receipt.properties.status.const, "CANCELLED");
  assert.ok(REQUEST_WORKFLOW_STATUSES.includes(receipt.properties.status.const));
});

test("the assignment endpoint returns the PENDING_APPROVAL status", () => {
  const assign = spec.paths["/api/v1/phone-change-requests/{requestId}/assign"]?.post;
  assert.ok(assign, "assign operation is missing");
  assert.equal(assign.operationId, "assignPhoneChangeRequest");

  const receipt = resolveRef(assign.responses["200"].content["application/json"].schema.$ref);
  assert.equal(receipt.properties.status.const, "PENDING_APPROVAL");
  assert.ok(REQUEST_WORKFLOW_STATUSES.includes(receipt.properties.status.const));
});

test("the request creation endpoint returns the PENDING_APPROVAL status (ticket B04a.5)", () => {
  const create = spec.paths["/api/v1/customers/{customerId}/phone-change-requests"]?.post;
  assert.ok(create, "create operation is missing");
  assert.equal(create.operationId, "createPhoneChangeRequest");

  const receipt = resolveRef(create.responses["201"].content["application/json"].schema.$ref);
  assert.equal(receipt.properties.status.const, "PENDING_APPROVAL");
  assert.ok(REQUEST_WORKFLOW_STATUSES.includes(receipt.properties.status.const));
});

test("operations that create or change state require an Idempotency-Key (governance §27)", () => {
  for (const { path, method, op } of operations()) {
    if (method === "get") continue;
    // The file itself is the key: the same bytes replay, different bytes conflict.
    if (op.operationId === "putDocumentContent") continue;
    // A search changes nothing. It is a POST so that references stay out of addresses.
    if (op.operationId === "findCasesByReference") continue;
    // Opening a note changes nothing either, and a repeated opening must be recorded again.
    if (op.operationId === "openRestrictedNote") continue;
    const names = (op.parameters ?? []).map((p) => p.name);
    assert.ok(names.includes("Idempotency-Key"), `${method} ${path} does not require an Idempotency-Key`);
  }
});

test("no example carries a real-looking phone number or credential (governance §22)", () => {
  const text = JSON.stringify(spec);
  assert.ok(!/Bearer\s+eyJ/.test(text), "a real-looking bearer token appears in the contract");
  assert.ok(!/"\+?[0-9]{10,15}"/.test(text), "a raw phone-number-shaped literal appears in the contract");
});

test("the audit enums in the contract match the code exactly", () => {
  // Same drift guard as the workflow statuses: if the audit vocabulary changes,
  // a consumer must be told. The schema and the domain module cannot diverge
  // silently.
  const audit = spec.components.schemas.AuditEvent.properties;

  assert.deepEqual(audit.scope.enum, [...AUDIT_SCOPES]);
  assert.deepEqual(audit.event_type.enum, [...AUDIT_EVENT_TYPES]);
  assert.deepEqual(audit.outcome.enum, [...AUDIT_OUTCOMES]);
  assert.deepEqual(audit.actor.properties.type.enum, [...AUDIT_ACTOR_TYPES]);
});

test("the audit query is documented as bounded (API-QUERY-PRN-001, §44)", () => {
  const operation = spec.paths["/api/v1/tenants/{tenantId}/audit-events"]?.get;
  assert.ok(operation, "audit query operation is missing");
  assert.equal(operation.operationId, "listTenantAuditEvents");

  const parameter = (name) => operation.parameters.find((entry) => entry.name === name);
  assert.equal(parameter("limit").schema.default, 50);
  assert.equal(parameter("limit").schema.maximum, 200);
  assert.match(parameter("occurred_from").description, /Default/);
  assert.match(parameter("occurred_to").description, /90 days/);
  assert.match(operation.description, /itself audited/);
});

test("the audit page documents the effective query context it echoes (§54, §55)", () => {
  const page = spec.components.schemas.AuditEventPage.properties.page;

  assert.deepEqual(page.required, [
    "limit",
    "occurred_from",
    "occurred_to",
    "filters",
    "next_cursor",
    "has_more"
  ]);
  assert.equal(page.properties.limit.maximum, 200);
  assert.equal(page.properties.occurred_from.format, "date-time");
  assert.equal(page.properties.occurred_to.format, "date-time");
  assert.equal(page.properties.filters.additionalProperties.type, "string");
});

test("the case enums in the contract match the code exactly", () => {
  // The B25a drift guard. The lifecycle is a closed vocabulary; if the domain
  // gains, renames or removes a state and the contract is not updated, this fails
  // before a client can observe a state it cannot handle.
  assert.deepEqual(spec.components.schemas.CaseStatus.enum, [...CASE_STATUSES]);
  assert.deepEqual(spec.components.schemas.CasePriority.enum, [...CASE_PRIORITIES]);
  assert.deepEqual(spec.components.schemas.CaseSlaState.enum, [...CASE_SLA_STATES]);

  // PENDING_APPROVAL is deliberately absent until the Workflow module can enter
  // it contractually (BANKOS-CASE-220).
  assert.ok(!CASE_STATUSES.includes("PENDING_APPROVAL"));
});

test("the case endpoints are documented with the bounded list and versioned mutations", () => {
  const base = "/api/v1/tenants/{tenantId}/cases";
  const list = spec.paths[base]?.get;
  const create = spec.paths[base]?.post;
  assert.ok(list && create, "case list/create operations are missing");
  assert.equal(list.operationId, "listCases");
  assert.equal(create.operationId, "createCase");

  const limit = list.parameters.find((entry) => entry.name === "limit");
  assert.equal(limit.schema.default, 50);
  assert.equal(limit.schema.maximum, 200);

  // The effective filters are echoed, so an empty page is not read as "no cases".
  const page = spec.components.schemas.CasePage.properties.page;
  assert.deepEqual(page.required, ["limit", "next_cursor", "has_more", "filters"]);

  // A command carries the optimistic lock, and the response exposes it.
  assert.deepEqual(
    spec.components.schemas.CaseStatusTransition.required,
    ["status", "expected_version"]
  );
  assert.ok(spec.components.schemas.Case.required.includes("version"));

  // The command endpoints named by the internal API catalogue exist.
  for (const [suffix, operationId] of [
    ["assign", "assignCase"],
    ["status", "transitionCase"],
    ["close", "closeCase"],
    ["reopen", "reopenCase"]
  ]) {
    const op = spec.paths[`${base}/{caseId}/${suffix}`]?.post;
    assert.ok(op, `${suffix} operation is missing`);
    assert.equal(op.operationId, operationId);
  }
});

test("the annotation endpoints stay internal, bounded and reference-only (B25b)", () => {
  const base = "/api/v1/tenants/{tenantId}/cases/{caseId}";
  const comments = spec.paths[`${base}/comments`];
  const evidence = spec.paths[`${base}/evidence`];
  assert.ok(comments && evidence, "annotation endpoints are missing");

  assert.equal(comments.get.operationId, "listCaseComments");
  assert.equal(comments.post.operationId, "addCaseComment");
  assert.equal(evidence.get.operationId, "listCaseEvidence");
  assert.equal(evidence.post.operationId, "addCaseEvidence");

  // The visibility vocabulary is tied to the domain module, not copied by hand.
  assert.deepEqual(spec.components.schemas.CaseCommentVisibility.enum, [...COMMENT_VISIBILITIES]);
  assert.deepEqual(spec.components.schemas.CaseCommentPurpose.enum, [...COMMENT_PURPOSES]);
  assert.equal(
    spec.components.schemas.CaseComment.properties.visibility.$ref,
    "#/components/schemas/CaseCommentVisibility"
  );
  assert.match(
    spec.components.schemas.CaseCommentVisibility.description,
    /B27/
  );

  // Both additions are keyed operations, and both pages are bounded.
  for (const [path, operation] of [
    ["comments", comments.post],
    ["evidence", evidence.post]
  ]) {
    assert.ok(
      operation.parameters.some((parameter) => parameter.name === "Idempotency-Key"),
      `${path} does not require an Idempotency-Key`
    );
  }
  for (const operation of [comments.get, evidence.get]) {
    const limit = operation.parameters.find((parameter) => parameter.name === "limit");
    assert.equal(limit.schema.default, ANNOTATION_PAGE_LIMIT_DEFAULT);
    assert.equal(limit.schema.maximum, ANNOTATION_PAGE_LIMIT_MAX);
  }
  assert.deepEqual(
    spec.components.schemas.CaseCommentPage.properties.page.required,
    ["limit", "next_cursor", "has_more"]
  );
  assert.deepEqual(
    spec.components.schemas.CaseEvidencePage.properties.page.required,
    ["limit", "next_cursor", "has_more"]
  );

  // Evidence is a governed reference, never an uploaded document.
  const evidenceProperties = spec.components.schemas.CaseEvidence.properties;
  assert.deepEqual(Object.keys(evidenceProperties).sort(), [
    "added_at",
    "added_by_subject",
    "case_id",
    "document_id",
    "document_reference",
    "document_version_id",
    "id",
    "note",
    "tenant_id",
    "title"
  ]);
  assert.match(evidenceProperties.document_reference.description, /no document bytes/i);
  assert.equal(spec.components.schemas.CaseEvidenceCreate.additionalProperties, false);
  assert.deepEqual(spec.components.schemas.CaseEvidenceCreate.required, ["title"]);
  assert.deepEqual(spec.components.schemas.CaseEvidenceCreate.oneOf, [{ required: ["document_reference"] }, { required: ["document_version_id"] }]);

  // The closure rule is part of the published contract, not only the code.
  assert.match(comments.post.description, /CLOSED/);
  assert.match(evidence.post.description, /CLOSED/);
  assert.match(comments.post.description, /append-only/);
  assert.match(evidence.post.description, /append-only/);
});

test("the notification enums in the contract match the code exactly (B27a)", () => {
  assert.deepEqual(spec.components.schemas.NotificationChannel.enum, [...NOTIFICATION_CHANNELS]);
  assert.deepEqual(spec.components.schemas.NotificationAudience.enum, [...NOTIFICATION_AUDIENCES]);
  assert.deepEqual(spec.components.schemas.NotificationOutcomeBasis.enum, [...NOTIFICATION_OUTCOME_BASES]);
  assert.deepEqual(spec.components.schemas.NotificationStatus.enum, [...NOTIFICATION_STATUSES]);
  assert.deepEqual(spec.components.schemas.NotificationPriority.enum, [...NOTIFICATION_PRIORITIES]);
  assert.deepEqual(
    spec.components.schemas.NotificationDeliveryStatus.enum,
    [...NOTIFICATION_DELIVERY_STATUSES]
  );
  assert.deepEqual(
    spec.components.schemas.NotificationReceiptStatus.enum,
    [...NOTIFICATION_RECEIPT_STATUSES]
  );

  // Acceptance and delivery cannot collapse into one state.
  assert.ok(NOTIFICATION_STATUSES.includes("PROVIDER_ACCEPTED"));
  assert.ok(NOTIFICATION_STATUSES.includes("DELIVERED"));
});

test("the notification endpoints are keyed, tenant-scoped and do not return contact data", () => {
  const base = "/api/v1/tenants/{tenantId}/notifications";
  const create = spec.paths[base]?.post;
  const read = spec.paths[`${base}/{notificationId}`]?.get;
  assert.ok(create && read, "notification operations are missing");
  assert.equal(create.operationId, "createNotification");
  assert.equal(read.operationId, "getNotification");

  assert.ok(
    create.parameters.some((parameter) => parameter.name === "Idempotency-Key"),
    "createNotification does not require an Idempotency-Key"
  );
  assert.match(create.description, /example\.test/);
  assert.match(create.description, /PROVISIONAL/);
  assert.match(create.description, /asynchronously/);

  // The public response model has a masked recipient only.
  const notification = spec.components.schemas.Notification.properties;
  assert.ok(notification.recipient_masked);
  assert.equal("recipient_reference" in notification, false);
  assert.equal("variables" in notification, false);
  assert.equal("body" in notification, false);
  assert.equal("subject" in notification, false);

  // Delivery and receipt remain separate representations.
  assert.equal(notification.deliveries.items.$ref, "#/components/schemas/NotificationDelivery");
  assert.equal(
    notification.receipt.oneOf[0].$ref,
    "#/components/schemas/NotificationReceipt"
  );

  // The create body is closed and requires the exact-intent fields.
  const createSchema = spec.components.schemas.NotificationCreate;
  assert.equal(createSchema.additionalProperties, false);
  assert.deepEqual(createSchema.required, [
    "template_key",
    "channel",
    "audience",
    "outcome_basis",
    "recipient_reference",
    "variables",
    "business_reference_type",
    "business_reference_id"
  ]);
  assert.equal(createSchema.properties.variables.additionalProperties.type, "string");
  assert.equal(createSchema.properties.variables.maxProperties, 20);
});

test("B04a request operations declare a known capability, or explicit null for maker-only withdrawal", () => {
  const requestOperations = operations().filter(
    ({ path }) => path.includes("/operational-requests") || path.includes("/phone-change-requests")
  );
  assert.ok(requestOperations.length >= 5, "expected the request/approval operations");

  for (const { path, method, op } of requestOperations) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(op, "x-required-permission"),
      `${method} ${path} has no x-required-permission`
    );
    const permission = op["x-required-permission"];
    assert.ok(
      permission === null || PERMISSIONS.includes(permission),
      `${method} ${path} declares an unknown permission: ${permission}`
    );
  }

  assert.equal(
    spec.paths["/api/v1/operational-requests/{requestId}"].get["x-required-permission"],
    "request.view"
  );
  assert.equal(
    spec.paths["/api/v1/tenants/{tenantId}/operational-requests"].get["x-required-permission"],
    "request.view"
  );
  assert.equal(
    spec.paths["/api/v1/customers/{customerId}/phone-change-requests"].post["x-required-permission"],
    "request.create"
  );
  assert.equal(
    spec.paths["/api/v1/phone-change-requests/{requestId}/approve"].post["x-required-permission"],
    "workflow.approve"
  );
  assert.equal(
    spec.paths["/api/v1/phone-change-requests/{requestId}/reject"].post["x-required-permission"],
    "workflow.approve"
  );
  assert.equal(
    spec.paths["/api/v1/phone-change-requests/{requestId}/withdraw"].post["x-required-permission"],
    null
  );
  assert.equal(
    spec.paths["/api/v1/phone-change-requests/{requestId}/assign"].post["x-required-permission"],
    "request.assign"
  );
});

test("the operation status endpoint declares operation.view capability (ticket B04a / #71)", () => {
  const getOp = spec.paths["/api/v1/operations/{operationId}"]?.get;
  assert.ok(getOp, "GET /api/v1/operations/{operationId} is missing");
  assert.equal(getOp["x-required-permission"], "operation.view");
  assert.ok(PERMISSIONS.includes("operation.view"));
});

test("B04a approval, rejection, withdrawal and assignment carry the optimistic-lock version", () => {
  for (const name of [
    "PhoneChangeApproval",
    "PhoneChangeRejection",
    "PhoneChangeWithdrawal",
    "PhoneChangeAssignment"
  ]) {
    const schema = spec.components.schemas[name];
    assert.ok(schema.required.includes("expected_version"), `${name} does not require expected_version`);
    assert.equal(schema.properties.expected_version.type, "integer");
    assert.equal(schema.properties.expected_version.minimum, 0);
  }

  for (const name of [
    "PhoneChangeApprovalReceipt",
    "PhoneChangeRejectionReceipt",
    "PhoneChangeWithdrawalReceipt",
    "PhoneChangeAssignmentReceipt"
  ]) {
    const schema = spec.components.schemas[name];
    assert.ok(schema.required.includes("request_version"), `${name} does not return request_version`);
    assert.equal(schema.properties.request_version.minimum, 1);
  }
});

test("B04a rejection is synchronous and creates no operation", () => {
  const reject = spec.paths["/api/v1/phone-change-requests/{requestId}/reject"].post;
  assert.equal(reject.operationId, "rejectPhoneChangeRequest");
  assert.ok(reject.responses["200"], "rejection must return the recorded state, not an operation");
  assert.equal("202" in reject.responses, false);
  assert.ok(
    reject.parameters.some((parameter) => parameter.name === "Idempotency-Key"),
    "rejection does not require an Idempotency-Key"
  );

  const receipt = spec.components.schemas.PhoneChangeRejectionReceipt;
  assert.equal(receipt.properties.status.const, "REJECTED");
  assert.equal("operation_id" in receipt.properties, false);
  assert.equal("operation_id" in receipt.required, false);
});

test("B04a request queue is read-only, bounded and filter-compatible with the code", () => {
  const path = "/api/v1/tenants/{tenantId}/operational-requests";
  const list = spec.paths[path].get;
  assert.equal(list.operationId, "listOperationalRequests");
  assert.match(list.description, /Read-only/);
  assert.match(list.description, /does not execute/);

  const byName = Object.fromEntries(list.parameters.map((parameter) => [parameter.name, parameter]));
  assert.deepEqual(byName.status.schema.enum, [...REQUEST_WORKFLOW_STATUSES]);
  assert.equal(byName.limit.schema.minimum, 1);
  assert.equal(byName.limit.schema.maximum, 100);
  assert.equal(byName.limit.schema.default, 25);
  assert.equal(byName.cursor.schema.type, "string");

  const page = spec.components.schemas.OperationalRequestPage;
  assert.deepEqual(page.required, ["items"]);
  assert.equal(page.properties.items.items.$ref, "#/components/schemas/OperationalRequestQueueItem");
  assert.deepEqual(page.properties.next_cursor.type, ["string", "null"]);

  const item = spec.components.schemas.OperationalRequestQueueItem;
  assert.equal(item.allOf[0].$ref, "#/components/schemas/OperationalRequest");
  assert.deepEqual(item.allOf[1].required, ["request_type", "version", "maker"]);
  assert.deepEqual(byName.outcome_status.schema.enum, [...OUTCOME_STATUSES]);
  assert.match(byName.customer_reference.description, /customer\.read/);
  assert.match(item.allOf[1].properties.customer_reference.description, /customer\.read/);
  assert.equal(item.allOf[1].properties.version.minimum, 0);
});
