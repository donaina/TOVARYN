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
