// API client for the staff web app (ticket B11).
//
// Calls the TOVARYN API through this app's same-origin proxy (/web/api/...,
// issue #137). The proxy attaches the session's bearer token server-side; the
// browser never sees it. Error responses use the standard TOVARYN error
// envelope: { error: { code, category, message, correlation_id, details } }.

export const API_BASE = "/web";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly category: string;
  readonly correlationId: string | null;
  readonly details: { field?: string; code: string; message: string }[];

  constructor(
    status: number,
    code: string,
    category: string,
    message: string,
    correlationId: string | null,
    details: { field?: string; code: string; message: string }[] = []
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.category = category;
    this.correlationId = correlationId;
    this.details = details;
  }
}

/** Read the standard error envelope. Anything else keeps status-based words. */
export function apiErrorFrom(status: number, text: string): ApiError {
  let error: {
    code?: string;
    category?: string;
    message?: string;
    correlation_id?: string | null;
    details?: { field?: string; code: string; message: string }[];
  } = {};
  try {
    error = (JSON.parse(text) as { error?: typeof error }).error ?? {};
  } catch {
    // Not JSON.
  }
  return new ApiError(
    status, error.code ?? "UNKNOWN", error.category ?? "unknown", error.message ?? `Request failed with status ${status}`,
    error.correlation_id ?? null, error.details ?? []
  );
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: HeadersInit = {
    ...(init.headers ?? {}),
  };

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: "same-origin" });

  if (!res.ok) throw apiErrorFrom(res.status, await res.text().catch(() => ""));

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Generate a client-side Idempotency-Key (8–255 chars) scoped to one command. */
export function generateIdempotencyKey(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `pc-${hex}`;
}

// ============================================================================
// The signed-in person and their colleagues (issue #179)
// ============================================================================

export interface Me {
  subject: string;
  tenant_id: string | null;
  display_name: string | null;
  permissions: string[];
}

export interface StaffMember {
  subject: string;
  display_name: string;
}

export async function getMe(): Promise<Me> {
  return request<Me>("/api/v1/me");
}

export async function listStaff(tenantId: string): Promise<StaffMember[]> {
  const body = await request<{ items: StaffMember[] }>(`/api/v1/tenants/${encodeURIComponent(tenantId)}/staff`);
  return body.items;
}

export interface CustomerSummary {
  id: string;
  display_name: string;
  identifiers?: { type: string; masked_value: string }[];
  source: { system: string; as_of: string; stale?: boolean };
}

export interface CustomerSearchResponse {
  items: CustomerSummary[];
  next_cursor: string | null;
}

export interface CustomerDetail extends CustomerSummary {
  status?: string;
  /** The current phone number, masked. Null when none is recorded. */
  phone_masked: string | null;
  operational_context?: string[];
}

export interface AccountSummary {
  id: string;
  customer_id: string;
  masked_account_number: string;
  product_name?: string;
  currency?: string;
  status?: string;
  source: { system: string; as_of: string };
}

export async function searchCustomers(
  q: string,
  { limit = 20, cursor }: { limit?: number; cursor?: string } = {}
): Promise<CustomerSearchResponse> {
  const params = new URLSearchParams({ q, limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  return request<CustomerSearchResponse>(`/api/v1/customers?${params}`);
}

export async function readCustomer(customerId: string): Promise<CustomerDetail> {
  return request<CustomerDetail>(`/api/v1/customers/${encodeURIComponent(customerId)}`);
}

export async function listCustomerAccounts(customerId: string): Promise<AccountSummary[]> {
  // The API wraps the list ({ items }); returning the wrapper made the
  // accounts page render nothing (issue #140).
  const page = await request<{ items: AccountSummary[] }>(`/api/v1/customers/${encodeURIComponent(customerId)}/accounts`);
  return page.items;
}

// ============================================================================
// Savings product catalogue (issue #141)
// ============================================================================

export interface SavingsProduct {
  id: number;
  name: string;
  shortName: string;
  currency: string;
  isActive: boolean;
  activationPolicy: "immediate" | "approval_required";
  interestRate?: number;
  source: { system: string; as_of: string; stale?: boolean };
}

export interface SavingsProductEligibility {
  productId: number;
  clientId: number;
  eligible: boolean;
  reason: string;
}

/** Most products a picker loads; the API pages at 100. */
export const SAVINGS_PRODUCT_PICKER_MAX = 500;

/** Every active product, following the API's cursor up to the picker bound. */
export async function listSavingsProducts(): Promise<SavingsProduct[]> {
  const products: SavingsProduct[] = [];
  let cursor: string | null = null;
  do {
    const params = new URLSearchParams({ limit: "100" });
    if (cursor) params.set("cursor", cursor);
    const page: { items: SavingsProduct[]; next_cursor: string | null } = await request(
      `/api/v1/savings-products?${params}`
    );
    products.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor && products.length < SAVINGS_PRODUCT_PICKER_MAX);
  return products.filter((p) => p.isActive);
}

export async function checkSavingsProductEligibility(
  productId: number,
  clientId: string
): Promise<SavingsProductEligibility> {
  const params = new URLSearchParams({ clientId });
  return request<SavingsProductEligibility>(
    `/api/v1/savings-products/${encodeURIComponent(String(productId))}/eligibility?${params}`
  );
}

// ============================================================================
// Phone-change request client (ticket B16)
// ============================================================================

export interface PhoneChangeRequestCreate {
  new_phone: string;
  reason_code: string;
  evidence_reference: string;
}

export interface PhoneChangeRequestReceipt {
  request_id: string;
  status: "PENDING_APPROVAL";
  created_at: string;
  correlation_id?: string;
}

export interface PhoneChangeApproval {
  expected_version: number;
  decision_note: string;
}

export interface PhoneChangeApprovalReceipt {
  request_id: string;
  operation_id: string;
  status: "PENDING";
  request_version: number;
  correlation_id?: string;
}

export interface PhoneChangeRejection {
  expected_version: number;
  decision_note: string;
}

export interface PhoneChangeRejectionReceipt {
  request_id: string;
  status: "REJECTED";
  request_version: number;
  correlation_id?: string;
}

/** Mask a phone number for safe display (ticket B16: mask phone). */
export function maskPhone(phone: string): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length <= 4) return digits;
  return `*****${digits.slice(-4)}`;
}

export async function createPhoneChangeRequest(
  customerId: string,
  body: PhoneChangeRequestCreate,
  idempotencyKey: string
): Promise<PhoneChangeRequestReceipt> {
  return request<PhoneChangeRequestReceipt>(
    `/api/v1/customers/${encodeURIComponent(customerId)}/phone-change-requests`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(body),
    }
  );
}

export async function approvePhoneChangeRequest(
  requestId: string,
  body: PhoneChangeApproval,
  idempotencyKey: string
): Promise<PhoneChangeApprovalReceipt> {
  return request<PhoneChangeApprovalReceipt>(
    `/api/v1/phone-change-requests/${encodeURIComponent(requestId)}/approve`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(body),
    }
  );
}

export async function rejectPhoneChangeRequest(
  requestId: string,
  body: PhoneChangeRejection,
  idempotencyKey: string
): Promise<PhoneChangeRejectionReceipt> {
  return request<PhoneChangeRejectionReceipt>(
    `/api/v1/phone-change-requests/${encodeURIComponent(requestId)}/reject`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(body),
    }
  );
}

// ============================================================================
// Operational request queue & detail (ticket B16)
// ============================================================================

export interface OperationalRequestQueueItem {
  id: string;
  status: string;
  outcome_status: string;
  created_at: string;
  updated_at: string;
  request_type: string;
  version: number;
  assignee_subject: string | null;
  sla_due_at: string | null;
  maker: { subject: string; display_name: string };
  /** Absent when the caller may not see this request's customer. */
  customer_reference?: string | null;
  /** The name on a new-customer request. Absent under the same rule. */
  applicant_name?: string | null;
}

export interface OperationalRequestPage {
  items: OperationalRequestQueueItem[];
  next_cursor: string | null;
}

export interface OperationalRequest {
  id: string;
  status: string;
  outcome_status: string;
  correlation_id?: string;
  external_reference?: string;
  operation_id?: string;
  created_at: string;
  updated_at: string;
  resolved_at?: string;
  evidence_reference?: string;
}

/** What approval would execute. Fields depend on the request type. */
export type RequestCommandSummary =
  | { new_phone_masked: string }
  | {
      firstname: string;
      lastname: string;
      active: boolean;
      activation_date: string;
      office_id: number;
      legal_form_id: number;
    }
  | { product_id: number; submitted_on_date: string };

export interface OperationalRequestDetail extends OperationalRequest {
  request_type: string;
  version: number;
  maker: { subject: string; display_name: string };
  /** Why the maker asked. Null when it was never recorded. */
  reason_code: string | null;
  assignee_subject: string | null;
  /** True when a colleague recorded the outcome because the core banking system never confirmed it. */
  settled_by_staff: boolean;
  /** Absent when the caller may not read customers. */
  customer_reference?: string | null;
  /** Absent when the caller may not read customers; null when nothing can be executed. */
  command?: RequestCommandSummary | null;
}

export interface ListOperationalRequestsQuery {
  status?: string;
  request_type?: string;
  assignee_subject?: string;
  outcome_status?: string;
  customer_reference?: string;
  limit?: number;
  cursor?: string;
}

export async function listOperationalRequests(
  tenantId: string,
  query: ListOperationalRequestsQuery = {}
): Promise<OperationalRequestPage> {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.request_type) params.set("request_type", query.request_type);
  if (query.outcome_status) params.set("outcome_status", query.outcome_status);
  if (query.customer_reference) params.set("customer_reference", query.customer_reference);
  if (query.assignee_subject) params.set("assignee_subject", query.assignee_subject);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.cursor) params.set("cursor", query.cursor);
  return request<OperationalRequestPage>(
    `/api/v1/tenants/${encodeURIComponent(tenantId)}/operational-requests?${params}`
  );
}

export async function getOperationalRequest(requestId: string): Promise<OperationalRequestDetail> {
  return request<OperationalRequestDetail>(`/api/v1/operational-requests/${encodeURIComponent(requestId)}`);
}

// ============================================================================
// Operation status (ticket B16)
// ============================================================================

export interface Operation {
  id: string;
  status: string;
  created_at: string;
  updated_at: string;
  request_id: string;
  external_reference?: string;
  /** Who asked for and who approved the change. Neither may settle it. */
  maker_subject: string;
  initiated_by_subject: string | null;
  resolution: { at: string; by: string; note: string; evidence_reference: string } | null;
  enquiries: { at: string; by: string; note: string | null; evidence_reference: string | null }[];
}

async function settle(operationId: string, action: "enquire" | "resolve", body: object, idempotencyKey: string): Promise<void> {
  await request(`/api/v1/operations/${encodeURIComponent(operationId)}/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(body)
  });
}

/** Record a check that settled nothing. */
export const enquireOperation = (id: string, body: { evidence_reference: string; note?: string }, key: string) =>
  settle(id, "enquire", body, key);

/** Record whether an unconfirmed change happened. Nothing is sent again. */
export const resolveOperation = (
  id: string,
  body: { resolution: "SUCCEEDED" | "FAILED"; evidence_reference: string; note: string },
  key: string
) => settle(id, "resolve", body, key);

export async function getOperation(operationId: string): Promise<Operation> {
  return request<Operation>(`/api/v1/operations/${encodeURIComponent(operationId)}`);
}

// ============================================================================
// Savings application request client (ticket B23)
// ============================================================================

export interface SavingsApplicationCreate {
  clientId: number;
  productId: number;
  dateFormat: string;
  locale: string;
  submittedOnDate: string;
  evidence_reference: string;
  reason_code: string;
}

export interface SavingsApplicationReceipt {
  request_id: string;
  status: "PENDING_APPROVAL";
  created_at: string;
  correlation_id?: string;
}

export interface SavingsApplicationApproval {
  expected_version: number;
  decision_note: string;
}

export interface SavingsApplicationApprovalReceipt {
  request_id: string;
  operation_id: string;
  status: "PENDING";
  request_version: number;
  correlation_id?: string;
}

export interface SavingsApplicationRejection {
  expected_version: number;
  decision_note: string;
}

export interface SavingsApplicationRejectionReceipt {
  request_id: string;
  status: "REJECTED";
  request_version: number;
  correlation_id?: string;
}

export async function createSavingsApplication(
  body: SavingsApplicationCreate,
  idempotencyKey: string
): Promise<SavingsApplicationReceipt> {
  return request<SavingsApplicationReceipt>(
    "/api/v1/savings-applications",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(body),
    }
  );
}

export async function approveSavingsApplication(
  requestId: string,
  body: SavingsApplicationApproval,
  idempotencyKey: string
): Promise<SavingsApplicationApprovalReceipt> {
  return request<SavingsApplicationApprovalReceipt>(
    `/api/v1/savings-applications/${encodeURIComponent(requestId)}/approve`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(body),
    }
  );
}

export async function rejectSavingsApplication(
  requestId: string,
  body: SavingsApplicationRejection,
  idempotencyKey: string
): Promise<SavingsApplicationRejectionReceipt> {
  return request<SavingsApplicationRejectionReceipt>(
    `/api/v1/savings-applications/${encodeURIComponent(requestId)}/reject`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(body),
    }
  );
}

// ============================================================================
// Case management client (ticket B26)
// ============================================================================

export interface CaseWire {
  id: string;
  tenant_id: string;
  case_type: string;
  status: string;
  priority: string;
  summary: string | null;
  assignee_subject: string | null;
  customer_reference: string | null;
  resolution_note: string | null;
  linked_request_ids: string[];
  version: number;
  opened_at: string;
  updated_at: string;
  sla_due_at: string | null;
  /** Differs from `sla_due_at` once the deadline has moved. */
  first_due_at: string | null;
  paused_at: string | null;
  sla_state: string | null;
  completed_late: boolean | null;
  age_ms: number;
  resolved_at: string | null;
  closed_at: string | null;
  restricted: boolean;
  /** Null for a case opened before the institution had branches. */
  branch_code: string | null;
  team_id: string | null;
  escalated_at: string | null;
}

/** Sent instead of the case after a change to one this person cannot see. */
export interface CaseReceipt {
  id: string;
  case_type?: string;
  opened_at?: string;
}

export const isWholeCase = (value: CaseWire | CaseReceipt): value is CaseWire => "status" in value;

export interface CasePage {
  items: CaseWire[];
  next_cursor: string | null;
  has_more: boolean;
  filters: Record<string, string>;
}

export interface CaseCreateRequest {
  case_type: string;
  summary: string;
  priority?: string;
  customer_reference?: string | null;
  sla_due_at?: string | null;
  request_id?: string | null;
  branch_code?: string;
}

export interface DashboardCounts {
  tenant_id: string;
  computed_at: string;
  cases: {
    total: number;
    by_status: Record<string, number>;
    by_sla_state: Record<string, number>;
    by_age_bucket: Record<string, number>;
  };
  operational_requests: {
    total: number;
    by_status: Record<string, number>;
  };
}

export async function listCases(
  tenantId: string,
  query: { status?: string; case_type?: string; assignee_subject?: string; customer_reference?: string; limit?: number; cursor?: string } = {}
): Promise<CasePage> {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.case_type) params.set("case_type", query.case_type);
  if (query.assignee_subject) params.set("assignee_subject", query.assignee_subject);
  if (query.customer_reference) params.set("customer_reference", query.customer_reference);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.cursor) params.set("cursor", query.cursor);
  // Cases use the { data, page } envelope, unlike the request queue's { items }.
  const body = await request<{
    data: CaseWire[];
    page: { next_cursor: string | null; has_more: boolean; filters: Record<string, string> };
  }>(`/api/v1/tenants/${encodeURIComponent(tenantId)}/cases?${params}`);
  return {
    items: body.data,
    next_cursor: body.page.next_cursor,
    has_more: body.page.has_more,
    filters: body.page.filters
  };
}

export async function getCase(caseId: string, tenantId: string): Promise<CaseWire> {
  return request<CaseWire>(`/api/v1/tenants/${encodeURIComponent(tenantId)}/cases/${encodeURIComponent(caseId)}`);
}

export async function createCase(
  tenantId: string,
  body: CaseCreateRequest,
  idempotencyKey: string
): Promise<CaseWire | CaseReceipt> {
  return request<CaseWire | CaseReceipt>(
    `/api/v1/tenants/${encodeURIComponent(tenantId)}/cases`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey
      },
      body: JSON.stringify(body)
    }
  );
}

export interface CaseCommentWire {
  id: string;
  /** Other than COMMENT, it is the reason given for a change, such as ESCALATED. */
  purpose: string;
  body: string;
  author_subject: string;
  created_at: string;
}

export interface CaseEvidenceWire {
  id: string;
  /** Both null when the evidence is kept outside TOVARYN. */
  document_id: string | null;
  document_version_id: string | null;
  document_reference: string;
  title: string;
  note: string | null;
  added_by_subject: string;
  added_at: string;
}

export interface CaseActionBodies {
  assign: { assignee_subject: string; expected_version: number };
  status: { status: string; expected_version: number; note?: string; reason?: string };
  close: { expected_version: number };
  reopen: { reason: string; expected_version: number };
  comments: { body: string };
  evidence: ({ document_reference: string } | { document_version_id: string }) & { title: string; note?: string };
}

interface CaseActionResults {
  assign: CaseWire | CaseReceipt;
  status: CaseWire | CaseReceipt;
  close: CaseWire | CaseReceipt;
  reopen: CaseWire | CaseReceipt;
  comments: CaseCommentWire;
  evidence: CaseEvidenceWire;
}

function casePath(tenantId: string, caseId: string, part: string): string {
  return `/api/v1/tenants/${encodeURIComponent(tenantId)}/cases/${encodeURIComponent(caseId)}/${part}`;
}

export async function sendCaseAction<A extends keyof CaseActionBodies>(
  tenantId: string,
  caseId: string,
  action: A,
  body: CaseActionBodies[A],
  idempotencyKey: string
): Promise<CaseActionResults[A]> {
  return request<CaseActionResults[A]>(casePath(tenantId, caseId, action), {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(body)
  });
}

/** Oldest first. */
export async function listCaseEntries<K extends "comments" | "evidence">(
  tenantId: string,
  caseId: string,
  kind: K,
  cursor: string | null = null
): Promise<{ items: CaseActionResults[K][]; next_cursor: string | null }> {
  const params = new URLSearchParams({ limit: "50" });
  if (cursor !== null) params.set("cursor", cursor);
  const body = await request<{ data: CaseActionResults[K][]; page: { next_cursor: string | null } }>(
    `${casePath(tenantId, caseId, kind)}?${params}`
  );
  return { items: body.data, next_cursor: body.page.next_cursor };
}

export async function getDashboardCounts(
  tenantId: string,
  query: { limit?: number; cursor?: string } = {}
): Promise<DashboardCounts> {
  const params = new URLSearchParams();
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.cursor) params.set("cursor", query.cursor);
  return request<DashboardCounts>(
    `/api/v1/tenants/${encodeURIComponent(tenantId)}/dashboard/counts?${params}`
  );
}

// ============================================================================
// Audit trail (issue #181)
// ============================================================================

export interface AuditEvent {
  id: string;
  action: string;
  outcome: string;
  actor: { type: string; id: string; effective_id: string | null };
  resource_type: string;
  resource_id: string;
  correlation_id: string | null;
  reason: string | null;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  occurred_at: string;
}

export interface AuditPage {
  data: AuditEvent[];
  page: { next_cursor: string | null; has_more: boolean; occurred_from: string; occurred_to: string };
}

export interface AuditQuery {
  occurred_from?: string;
  occurred_to?: string;
  actor_id?: string;
  action?: string;
  outcome?: string;
  resource_type?: string;
  resource_id?: string;
  cursor?: string;
}

export async function listAuditEvents(tenantId: string, query: AuditQuery = {}): Promise<AuditPage> {
  const params = new URLSearchParams(query as Record<string, string>);
  return request<AuditPage>(`/api/v1/tenants/${encodeURIComponent(tenantId)}/audit-events?${params}`);
}

// ============================================================================
// Lists the forms choose from (issue #185)
// ============================================================================

export interface ReferenceItem {
  id: number;
  name: string;
}

const items = async <T>(path: string): Promise<T[]> => (await request<{ items: T[] }>(path)).items;

export const listOffices = () => items<ReferenceItem>("/api/v1/offices");
export const listLegalForms = () => items<ReferenceItem>("/api/v1/legal-forms");

export interface RequestReason {
  code: string;
  label: string;
  /** False once retired: it names older requests but cannot be chosen. */
  active: boolean;
}

export interface CaseTypeChoice {
  code: string;
  label: string;
  kind: "STANDARD" | "COMPLAINT";
  restricted: boolean;
  /** Null when the type sets no deadline, so one may be typed. */
  due_hours: number | null;
}

export interface BranchChoice {
  code: string;
  label: string;
  /** False for a branch a case can only be moved to. */
  mine: boolean;
}

export interface TeamChoice {
  id: string;
  label: string;
  /** True when this person is in it. */
  mine: boolean;
}

export const listCaseTypes = (tenantId: string) =>
  items<CaseTypeChoice>(`/api/v1/tenants/${encodeURIComponent(tenantId)}/case-types`);

export const listBranches = (tenantId: string) =>
  items<BranchChoice>(`/api/v1/tenants/${encodeURIComponent(tenantId)}/branches`);

export const listTeams = (tenantId: string) =>
  items<TeamChoice>(`/api/v1/tenants/${encodeURIComponent(tenantId)}/teams`);

export const listRequestReasons = (tenantId: string, requestType: string) =>
  items<RequestReason>(`/api/v1/tenants/${encodeURIComponent(tenantId)}/request-reasons?request_type=${encodeURIComponent(requestType)}`);

// ============================================================================
// Notifications (issue #183)
// ============================================================================

export interface NotificationWire {
  id: string;
  audience: string;
  recipient_masked: string;
  template_key: string;
  template_version: number;
  status: string;
  business_reference: { type: string; id: string };
  expires_at: string | null;
  attempt_count: number;
  correlation_id: string;
  created_by_subject: string;
  created_at: string;
  deliveries: { attempt: number; status: string; error_code: string | null; error_message: string | null; created_at: string }[];
  receipt: { status: string; received_at: string } | null;
}

export interface NotificationPage {
  data: NotificationWire[];
  page: { limit: number; next_cursor: string | null; has_more: boolean };
}

export async function listNotifications(
  tenantId: string,
  query: { status?: string; cursor?: string } = {}
): Promise<NotificationPage> {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.cursor) params.set("cursor", query.cursor);
  return request<NotificationPage>(`/api/v1/tenants/${encodeURIComponent(tenantId)}/notifications?${params}`);
}

// ============================================================================
// Onboarding client request client (ticket B20)
// ============================================================================

export interface ClientOnboardingCreate {
  firstname: string;
  lastname: string;
  active: boolean;
  officeId: number;
  legalFormId: number;
  dateFormat: string;
  activationDate: string;
  locale: string;
  evidence_reference: string;
  reason_code: string;
}

export interface ClientOnboardingReceipt {
  request_id: string;
  status: "PENDING_APPROVAL";
  created_at: string;
  correlation_id?: string;
}

export interface OnboardingApproval {
  expected_version: number;
  decision_note: string;
}

export interface OnboardingApprovalReceipt {
  request_id: string;
  operation_id: string;
  status: "PENDING";
  request_version: number;
  correlation_id?: string;
}

export interface OnboardingRejection {
  expected_version: number;
  decision_note: string;
}

export interface OnboardingRejectionReceipt {
  request_id: string;
  status: "REJECTED";
  request_version: number;
  correlation_id?: string;
}

export async function createOnboardingClient(
  body: ClientOnboardingCreate,
  idempotencyKey: string
): Promise<ClientOnboardingReceipt> {
  return request<ClientOnboardingReceipt>(
    "/api/v1/onboarding/clients",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(body),
    }
  );
}

export async function approveOnboardingClient(
  requestId: string,
  body: OnboardingApproval,
  idempotencyKey: string
): Promise<OnboardingApprovalReceipt> {
  return request<OnboardingApprovalReceipt>(
    `/api/v1/onboarding/clients/${encodeURIComponent(requestId)}/approve`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(body),
    }
  );
}

export async function rejectOnboardingClient(
  requestId: string,
  body: OnboardingRejection,
  idempotencyKey: string
): Promise<OnboardingRejectionReceipt> {
  return request<OnboardingRejectionReceipt>(
    `/api/v1/onboarding/clients/${encodeURIComponent(requestId)}/reject`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(body),
    }
  );
}

// ============================================================================
// Decisions by request type
// ============================================================================

export interface DecisionReceipt {
  request_id: string;
  status: string;
  operation_id?: string;
}

/** Each type has its own routes; the API refuses a request sent to another type's. */
export const REQUEST_TYPES: Record<
  string,
  {
    label: string;
    /** Where this type's own assign and withdraw routes live. */
    path: string;
    approve: (_id: string, _body: { expected_version: number; decision_note: string }, _key: string) => Promise<DecisionReceipt>;
    reject: (_id: string, _body: { expected_version: number; decision_note: string }, _key: string) => Promise<DecisionReceipt>;
  }
> = {
  PHONE_CHANGE: { label: "Phone number change", path: "phone-change-requests", approve: approvePhoneChangeRequest, reject: rejectPhoneChangeRequest },
  ONBOARDING_CLIENT: { label: "New customer", path: "onboarding/clients", approve: approveOnboardingClient, reject: rejectOnboardingClient },
  SAVINGS_APPLICATION: { label: "Savings application", path: "savings-applications", approve: approveSavingsApplication, reject: rejectSavingsApplication }
};

export interface RequestMoves {
  assign: { expected_version: number; assignee_subject: string };
  withdraw: { expected_version: number; reason?: string };
}

/** Assign or withdraw on the request's own type of route. */
export async function moveRequest<A extends keyof RequestMoves>(
  type: string,
  requestId: string,
  action: A,
  body: RequestMoves[A],
  idempotencyKey: string
): Promise<{ request_id: string; status: string; request_version: number }> {
  return request(`/api/v1/${REQUEST_TYPES[type].path}/${encodeURIComponent(requestId)}/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(body)
  });
}

export function requestTypeLabel(type: string): string {
  return REQUEST_TYPES[type]?.label ?? type;
}
