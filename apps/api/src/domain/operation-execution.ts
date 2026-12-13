// Approval→execution rules (issue #126).
//
// Pure module: no database, no adapter, no clock. It decides three things the
// persistence layer and the worker must agree on:
//
// 1. What an approved request executes. The validated command captured at
//    creation is stored as `operational_request.command_payload`; the worker
//    re-validates it here before calling the adapter, because a stored row is
//    untrusted input to a write.
// 2. Which operation type a request type maps to.
// 3. How an adapter outcome becomes an operation status. The rule is the one in
//    AGENTS.md: a timeout or ambiguous result after a write is UNKNOWN until an
//    operator resolves it. Only a definite rejection by the core banking system
//    is FAILED. Nothing here ever schedules a retry.
//
// The adapter cannot say whether a transport or server error happened before
// or after its write was sent (its expected-state read uses the same error
// type), so those errors are classified UNKNOWN. That is deliberately
// conservative: an operator enquiry costs minutes; a blind replay can create a
// duplicate client or savings application.

export const EXECUTABLE_REQUEST_TYPES = [
  "PHONE_CHANGE",
  "ONBOARDING_CLIENT",
  "SAVINGS_APPLICATION"
] as const;

export type ExecutableRequestType = (typeof EXECUTABLE_REQUEST_TYPES)[number];

export const OPERATION_TYPE: Record<ExecutableRequestType, string> = {
  PHONE_CHANGE: "cba.client.change_phone",
  ONBOARDING_CLIENT: "cba.client.create",
  SAVINGS_APPLICATION: "cba.savings_application.create"
};

export interface PhoneChangeCommand {
  kind: "PHONE_CHANGE";
  clientId: string;
  mobileNo: string;
}

export interface OnboardingClientCommand {
  kind: "ONBOARDING_CLIENT";
  firstname: string;
  lastname: string;
  active: boolean;
  officeId: number;
  legalFormId: number;
  dateFormat: string;
  activationDate: string;
  locale: string;
}

export interface SavingsApplicationCommand {
  kind: "SAVINGS_APPLICATION";
  clientId: number;
  productId: number;
  dateFormat: string;
  locale: string;
  submittedOnDate: string;
}

export type ExecutionCommand =
  | PhoneChangeCommand
  | OnboardingClientCommand
  | SavingsApplicationCommand;

export function isExecutableRequestType(value: string): value is ExecutableRequestType {
  return (EXECUTABLE_REQUEST_TYPES as readonly string[]).includes(value);
}

/**
 * The JSON stored in `operational_request.command_payload`. Keys are snake_case
 * to match the rest of the stored and wire vocabulary. The phone-change client
 * id is not repeated here: it is the request's `customer_reference`.
 */
export function phoneChangePayload(newPhone: string): Record<string, unknown> {
  return { mobile_no: newPhone };
}

export function onboardingClientPayload(input: Omit<OnboardingClientCommand, "kind">): Record<string, unknown> {
  return {
    firstname: input.firstname,
    lastname: input.lastname,
    active: input.active,
    office_id: input.officeId,
    legal_form_id: input.legalFormId,
    date_format: input.dateFormat,
    activation_date: input.activationDate,
    locale: input.locale
  };
}

export function savingsApplicationPayload(
  input: Omit<SavingsApplicationCommand, "kind">
): Record<string, unknown> {
  return {
    client_id: input.clientId,
    product_id: input.productId,
    date_format: input.dateFormat,
    locale: input.locale,
    submitted_on_date: input.submittedOnDate
  };
}

export type ParseCommandResult =
  | { ok: true; command: ExecutionCommand }
  | { ok: false; failureType: "missing_command" | "invalid_command" | "unsupported_request_type" };

function str(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function positiveInt(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/**
 * Rebuild the executable command from a stored request. Returns a neutral
 * failure code instead of throwing so the worker can record FAILED with
 * evidence; a request that cannot be executed was never sent anywhere, so it is
 * a definite failure, not UNKNOWN.
 */
export function parseStoredCommand(
  requestType: string,
  customerReference: string | null,
  payload: unknown
): ParseCommandResult {
  if (!isExecutableRequestType(requestType)) {
    return { ok: false, failureType: "unsupported_request_type" };
  }
  if (payload === null || payload === undefined) {
    return { ok: false, failureType: "missing_command" };
  }
  if (typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, failureType: "invalid_command" };
  }
  const p = payload as Record<string, unknown>;

  switch (requestType) {
    case "PHONE_CHANGE": {
      const mobileNo = str(p, "mobile_no");
      if (mobileNo === null || customerReference === null || customerReference.trim() === "") {
        return { ok: false, failureType: "invalid_command" };
      }
      return { ok: true, command: { kind: "PHONE_CHANGE", clientId: customerReference, mobileNo } };
    }
    case "ONBOARDING_CLIENT": {
      const firstname = str(p, "firstname");
      const lastname = str(p, "lastname");
      const officeId = positiveInt(p, "office_id");
      const legalFormId = positiveInt(p, "legal_form_id");
      const dateFormat = str(p, "date_format");
      const activationDate = str(p, "activation_date");
      const locale = str(p, "locale");
      const active = p.active;
      if (
        firstname === null ||
        lastname === null ||
        officeId === null ||
        legalFormId === null ||
        dateFormat === null ||
        activationDate === null ||
        locale === null ||
        typeof active !== "boolean"
      ) {
        return { ok: false, failureType: "invalid_command" };
      }
      return {
        ok: true,
        command: {
          kind: "ONBOARDING_CLIENT",
          firstname,
          lastname,
          active,
          officeId,
          legalFormId,
          dateFormat,
          activationDate,
          locale
        }
      };
    }
    case "SAVINGS_APPLICATION": {
      const clientId = positiveInt(p, "client_id");
      const productId = positiveInt(p, "product_id");
      const dateFormat = str(p, "date_format");
      const locale = str(p, "locale");
      const submittedOnDate = str(p, "submitted_on_date");
      if (
        clientId === null ||
        productId === null ||
        dateFormat === null ||
        locale === null ||
        submittedOnDate === null
      ) {
        return { ok: false, failureType: "invalid_command" };
      }
      return {
        ok: true,
        command: { kind: "SAVINGS_APPLICATION", clientId, productId, dateFormat, locale, submittedOnDate }
      };
    }
  }
}

/** Final status the worker records for one execution attempt. */
export type ExecutionStatus = "SUCCEEDED" | "FAILED" | "UNKNOWN";

export interface ExecutionClassification {
  status: ExecutionStatus;
  /** Neutral failure code; null on success. */
  failureType: string | null;
}

/**
 * Error types that mean the core banking system definitely refused the call.
 * Anything else — transport, server, rate limit, unrecognised — may have
 * happened after the write was sent.
 */
const DEFINITE_REJECTIONS = new Set([
  "validation",
  "authentication",
  "authorization",
  "not_found",
  "conflict"
]);

const ERROR_TYPE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

export function classifyAdapterError(error: unknown): ExecutionClassification {
  const raw = (error as { type?: unknown } | null)?.type;
  const type = typeof raw === "string" && ERROR_TYPE_PATTERN.test(raw) ? raw : "unknown";
  if (DEFINITE_REJECTIONS.has(type)) {
    return { status: "FAILED", failureType: type };
  }
  return { status: "UNKNOWN", failureType: type };
}

/**
 * An adapter result. PENDING is not final (the CBA accepted but has not
 * confirmed), so it is UNKNOWN for TOVARYN: an operator must confirm it.
 */
export function classifyAdapterStatus(
  status: "PENDING" | "SUCCEEDED" | "FAILED" | "UNKNOWN"
): ExecutionClassification {
  switch (status) {
    case "SUCCEEDED":
      return { status: "SUCCEEDED", failureType: null };
    case "FAILED":
      return { status: "FAILED", failureType: "rejected" };
    case "PENDING":
      return { status: "UNKNOWN", failureType: "pending_confirmation" };
    case "UNKNOWN":
      return { status: "UNKNOWN", failureType: "unconfirmed" };
  }
}

// ── Execution-time authorization re-check (issue #153) ─────────────────────
//
// The API authorizes the maker and checker from their tokens when they act.
// The worker holds no token, so before it calls the CBA it re-checks what the
// database recorded at approval. Any failure means nothing is sent: the
// operation is FAILED, never retried.
//
// Not re-checked here: the checker's current identity-provider roles and branch
// scope. That needs the identity provider to be queried; until then, disabling
// a staff user (`staff_user.status = 'DISABLED'`) stops their pending work.

export interface ExecutionAuthorizationFacts {
  requestType: string;
  operationType: string;
  makerStaffId: string | null;
  makerSubject: string | null;
  makerStatus: string | null;
  checkerStaffId: string | null;
  checkerSubject: string | null;
  checkerStatus: string | null;
  decidedAt: string | null;
  /** A `request.approved` audit event by the checker for this request. */
  approvalAudited: boolean;
  /** An `operation.execution.created` audit event by the checker for this operation. */
  operationAudited: boolean;
}

export type ExecutionAuthorizationFailure =
  | "authorization_operation_type_mismatch"
  | "authorization_approval_missing"
  | "authorization_self_approval"
  | "authorization_actor_inactive"
  | "authorization_evidence_missing";

export type ExecutionAuthorizationResult =
  | { ok: true }
  | { ok: false; failureType: ExecutionAuthorizationFailure };

export function evaluateExecutionAuthorization(
  facts: ExecutionAuthorizationFacts
): ExecutionAuthorizationResult {
  const expected = (OPERATION_TYPE as Record<string, string | undefined>)[facts.requestType];
  if (expected === undefined || expected !== facts.operationType) {
    return { ok: false, failureType: "authorization_operation_type_mismatch" };
  }
  if (facts.checkerStaffId === null || facts.checkerSubject === null || facts.decidedAt === null) {
    return { ok: false, failureType: "authorization_approval_missing" };
  }
  if (
    facts.makerStaffId === null ||
    facts.makerSubject === null ||
    facts.makerStaffId === facts.checkerStaffId ||
    facts.makerSubject === facts.checkerSubject
  ) {
    return { ok: false, failureType: "authorization_self_approval" };
  }
  if (facts.makerStatus !== "ACTIVE" || facts.checkerStatus !== "ACTIVE") {
    return { ok: false, failureType: "authorization_actor_inactive" };
  }
  if (!facts.approvalAudited || !facts.operationAudited) {
    return { ok: false, failureType: "authorization_evidence_missing" };
  }
  return { ok: true };
}
