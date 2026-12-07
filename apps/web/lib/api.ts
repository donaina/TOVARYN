// API client for the staff web app (ticket B11).
//
// Calls the TOVARYN API at the configured base URL. All customer endpoints
// require a Bearer token; the token comes from dev auth (see lib/auth.ts) and
// is sent on every request. Error responses use the standard TOVARYN error
// envelope: { error: { code, category, message, correlation_id, details } }.

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://127.0.0.1:4311";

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

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem("tovaryn_dev_token");
  } catch {
    return null;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: HeadersInit = {
    ...(init.headers ?? {}),
  };
  if (token) {
    (headers as Record<string, string>)["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });

  if (!res.ok) {
    let code = "UNKNOWN";
    let category = "unknown";
    let message = `Request failed with status ${res.status}`;
    let correlationId: string | null = null;
    let details: { field?: string; code: string; message: string }[] = [];
    try {
      const body = (await res.json()) as {
        error?: {
          code?: string;
          category?: string;
          message?: string;
          correlation_id?: string | null;
          details?: { field?: string; code: string; message: string }[];
        };
      };
      code = body.error?.code ?? code;
      category = body.error?.category ?? category;
      message = body.error?.message ?? message;
      correlationId = body.error?.correlation_id ?? null;
      details = body.error?.details ?? [];
    } catch {
      // Non-JSON error body; use status-based defaults.
    }
    throw new ApiError(res.status, code, category, message, correlationId, details);
  }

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
  return request<AccountSummary[]>(`/api/v1/customers/${encodeURIComponent(customerId)}/accounts`);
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

export interface ListOperationalRequestsQuery {
  status?: string;
  request_type?: string;
  assignee_subject?: string;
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
  if (query.assignee_subject) params.set("assignee_subject", query.assignee_subject);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.cursor) params.set("cursor", query.cursor);
  return request<OperationalRequestPage>(
    `/api/v1/tenants/${encodeURIComponent(tenantId)}/operational-requests?${params}`
  );
}

export async function getOperationalRequest(requestId: string): Promise<OperationalRequest> {
  return request<OperationalRequest>(`/api/v1/operational-requests/${encodeURIComponent(requestId)}`);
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
}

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

export interface SavingsApplicationAssignment {
  expected_version: number;
  assignee_subject: string;
}

export interface SavingsApplicationAssignmentReceipt {
  request_id: string;
  status: "PENDING_APPROVAL";
  request_version: number;
  assignee_subject: string;
  correlation_id?: string;
}

export interface SavingsApplicationWithdrawal {
  expected_version: number;
  reason?: string;
}

export interface SavingsApplicationWithdrawalReceipt {
  request_id: string;
  status: "CANCELLED";
  request_version: number;
  correlation_id?: string;
}

export async function createSavingsApplication(
  customerId: string,
  body: SavingsApplicationCreate,
  idempotencyKey: string
): Promise<SavingsApplicationReceipt> {
  return request<SavingsApplicationReceipt>(
    `/api/v1/customers/${encodeURIComponent(customerId)}/savings-applications`,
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

export async function assignSavingsApplication(
  requestId: string,
  body: SavingsApplicationAssignment,
  idempotencyKey: string
): Promise<SavingsApplicationAssignmentReceipt> {
  return request<SavingsApplicationAssignmentReceipt>(
    `/api/v1/savings-applications/${encodeURIComponent(requestId)}/assign`,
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

export async function withdrawSavingsApplication(
  requestId: string,
  body: SavingsApplicationWithdrawal,
  idempotencyKey: string
): Promise<SavingsApplicationWithdrawalReceipt> {
  return request<SavingsApplicationWithdrawalReceipt>(
    `/api/v1/savings-applications/${encodeURIComponent(requestId)}/withdraw`,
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
  sla_state: string | null;
  age_ms: number;
  resolved_at: string | null;
  closed_at: string | null;
}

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
  query: { status?: string; case_type?: string; assignee_subject?: string; limit?: number; cursor?: string } = {}
): Promise<CasePage> {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.case_type) params.set("case_type", query.case_type);
  if (query.assignee_subject) params.set("assignee_subject", query.assignee_subject);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.cursor) params.set("cursor", query.cursor);
  return request<CasePage>(
    `/api/v1/tenants/${encodeURIComponent(tenantId)}/cases?${params}`
  );
}

export async function getCase(caseId: string, tenantId: string): Promise<CaseWire> {
  return request<CaseWire>(`/api/v1/tenants/${encodeURIComponent(tenantId)}/cases/${encodeURIComponent(caseId)}`);
}

export async function createCase(
  tenantId: string,
  body: CaseCreateRequest,
  idempotencyKey: string
): Promise<CaseWire> {
  return request<CaseWire>(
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

export interface OnboardingAssignment {
  expected_version: number;
  assignee_subject: string;
}

export interface OnboardingAssignmentReceipt {
  request_id: string;
  status: "PENDING_APPROVAL";
  request_version: number;
  assignee_subject: string;
  correlation_id?: string;
}

export interface OnboardingWithdrawal {
  expected_version: number;
  reason?: string;
}

export interface OnboardingWithdrawalReceipt {
  request_id: string;
  status: "CANCELLED";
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

export async function assignOnboardingClient(
  requestId: string,
  body: OnboardingAssignment,
  idempotencyKey: string
): Promise<OnboardingAssignmentReceipt> {
  return request<OnboardingAssignmentReceipt>(
    `/api/v1/onboarding/clients/${encodeURIComponent(requestId)}/assign`,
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

export async function withdrawOnboardingClient(
  requestId: string,
  body: OnboardingWithdrawal,
  idempotencyKey: string
): Promise<OnboardingWithdrawalReceipt> {
  return request<OnboardingWithdrawalReceipt>(
    `/api/v1/onboarding/clients/${encodeURIComponent(requestId)}/withdraw`,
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
