// Fineract-specific read method implementations for the CBA adapter.
//
// Every vendor-specific value lives here: headers, paths, response handling,
// error classification and field mapping. The neutral contracts package
// defines the shapes; this module translates Fineract's deployed-version
// responses into them (verified against Fineract 1.17.0-SNAPSHOT in
// b02/fixtures/probe-results.md).
//
// No TOVARYN business logic lives here — only vendor-to-neutral translation.

import type {
  CbaAccountSummary,
  CbaAdapterError,
  CbaCustomer,
  CbaCustomerSearchPage,
  CbaCustomerSummary,
  CbaErrorType,
  CbaListAccountsParams,
  CbaReadCustomerParams,
  CbaSearchCustomersParams,
  CbaSourceAttribution,
} from "@tovaryn/contracts";

export interface ReadClientConfig {
  baseUrl: string;
  tenantId: string;
  authHeader?: string;
  timeoutMs: number;
}

export interface ReadMethods {
  searchCustomers: (
    _params: CbaSearchCustomersParams
  ) => Promise<CbaCustomerSearchPage>;
  readCustomer: (_params: CbaReadCustomerParams) => Promise<CbaCustomer>;
  listAccounts: (
    _params: CbaListAccountsParams
  ) => Promise<CbaAccountSummary[]>;
}

export class FineractAdapterError extends Error implements CbaAdapterError {
  readonly type: CbaErrorType;
  readonly status?: number;
  readonly code?: string;

  constructor(
    message: string,
    type: CbaErrorType,
    status?: number,
    code?: string
  ) {
    super(message);
    this.name = "FineractAdapterError";
    this.type = type;
    this.status = status;
    this.code = code;
  }
}

function buildUrl(baseUrl: string, path: string): URL {
  const base = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  return new URL(path, base + "/");
}

function maskAccountNumber(accountNo: string | number | undefined): string {
  const value = String(accountNo ?? "");
  if (value.length === 0) return "";
  if (value.length <= 4) return value;
  return "*".repeat(value.length - 4) + value.slice(-4);
}

function sourceAttribution(asOf: string): CbaSourceAttribution {
  return { system: "fineract", as_of: asOf, stale: false };
}

function classifyError(status: number | undefined): CbaErrorType {
  if (status === undefined) return "transport_error";
  if (status >= 500) return "server_error";
  if (status === 429) return "rate_limited";
  if (status === 409) return "conflict";
  if (status === 404) return "not_found";
  if (status === 403) return "authorization";
  if (status === 401) return "authentication";
  if (status === 400) return "validation";
  return "unknown";
}

function parseFineractErrorBody(body: unknown): { code?: string; message?: string } {
  // Fineract error envelope:
  // { developerMessage, httpStatusCode, defaultUserMessage, errors: [...] }
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const record = body as Record<string, unknown>;
    if (typeof record.developerMessage === "string") {
      return { message: record.developerMessage };
    }
  }
  return {};
}

async function fetchJson(
  fetchImpl: typeof fetch,
  url: URL,
  headers: Record<string, string>,
  timeoutMs: number
): Promise<{ status: number; ok: boolean; body: unknown }> {
  let res: Response;
  try {
    res = await fetchImpl(url.href, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error"
    });
  } catch (error) {
    const type = classifyError(undefined);
    const message =
      error instanceof Error ? error.message : "Transport error contacting CBA.";
    throw new FineractAdapterError(message, type, undefined);
  }

  let body: unknown;
  try {
    const text = await res.text();
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }

  return { status: res.status, ok: res.ok, body };
}

function mapCustomerSummary(
  record: unknown,
  asOf: string
): CbaCustomerSummary {
  const r = record as Record<string, unknown>;
  const id = String(r.id ?? "");
  const firstname = String(r.firstname ?? "");
  const lastname = String(r.lastname ?? "");
  const displayName =
    String(r.displayName ?? "") ||
    ([firstname, lastname].filter(Boolean).join(" ") || id);

  return {
    id,
    display_name: displayName,
    identifiers: r.accountNo !== undefined
      ? [
          {
            type: "account_no",
            masked_value: maskAccountNumber(r.accountNo as string | number | undefined)
          }
        ]
      : undefined,
    source: sourceAttribution(asOf)
  };
}

function mapCustomer(record: unknown, asOf: string): CbaCustomer {
  const summary = mapCustomerSummary(record, asOf);
  const r = record as Record<string, unknown>;
  const statusObj = r.status as Record<string, unknown> | undefined;
  return {
    ...summary,
    status: typeof statusObj?.value === "string" ? statusObj.value : undefined,
    operational_context: undefined
  };
}

function mapCustomerSearchPage(
  body: unknown,
  asOf: string
): CbaCustomerSearchPage {
  const b = body as Record<string, unknown>;
  const pageItems = Array.isArray(b.pageItems) ? b.pageItems : [];
  return {
    items: pageItems.map((r) => mapCustomerSummary(r, asOf)),
    next_cursor: (b.next_cursor as string | null) ?? null,
  };
}

function mapAccountSummary(
  record: unknown,
  customerId: string,
  asOf: string
): CbaAccountSummary {
  const r = record as Record<string, unknown>;
  const statusObj = r.status as Record<string, unknown> | undefined;
  return {
    id: String(r.id ?? ""),
    customer_id: customerId,
    masked_account_number: maskAccountNumber(r.accountNo as string | number | undefined),
    product_name: typeof r.productName === "string" ? r.productName : undefined,
    currency:
      typeof r.currency === "object" && r.currency !== null
        ? String((r.currency as Record<string, unknown>).code ?? "")
        : undefined,
    status:
      typeof statusObj?.value === "string" ? statusObj.value : undefined,
    source: sourceAttribution(asOf)
  };
}

export function createReadMethods(
  config: ReadClientConfig,
  fetchImpl: typeof fetch = fetch
): ReadMethods {
  const { baseUrl, tenantId, authHeader, timeoutMs } = config;

  const baseHeaders: Record<string, string> = {
    "Fineract-Platform-TenantId": tenantId,
    Accept: "application/json"
  };
  if (authHeader) {
    baseHeaders.Authorization = authHeader;
  }

  async function searchCustomers(
    params: CbaSearchCustomersParams
  ): Promise<CbaCustomerSearchPage> {
    const url = buildUrl(baseUrl, "clients");
    // The deployed build ignores `query` on GET /clients and returns every
    // client; `displayName` is a case-sensitive substring filter (probed on
    // bfdc70c, issue #140, docs/11-Build-Packs/onboarding/r1/integrations.md).
    if (params.query) url.searchParams.set("displayName", params.query);
    if (params.limit !== undefined)
      url.searchParams.set("limit", String(params.limit));
    if (params.cursor !== undefined)
      url.searchParams.set("offset", String(params.cursor));

    const asOf = new Date().toISOString();
    const { status, ok, body } = await fetchJson(
      fetchImpl,
      url,
      baseHeaders,
      timeoutMs
    );

    if (!ok) {
      const { code, message } = parseFineractErrorBody(body);
      throw new FineractAdapterError(
        message ?? `Customer search failed with HTTP ${status}.`,
        classifyError(status),
        status,
        code
      );
    }

    return mapCustomerSearchPage(body, asOf);
  }

  async function readCustomer(
    params: CbaReadCustomerParams
  ): Promise<CbaCustomer> {
    if (!/^[0-9]+$/.test(params.customerId)) {
      throw new FineractAdapterError(
        "Invalid customer id.",
        "validation",
        400
      );
    }

    const url = buildUrl(baseUrl, `clients/${params.customerId}`);
    const asOf = new Date().toISOString();
    const { status, ok, body } = await fetchJson(
      fetchImpl,
      url,
      baseHeaders,
      timeoutMs
    );

    if (!ok) {
      const { code, message } = parseFineractErrorBody(body);
      throw new FineractAdapterError(
        message ?? `Customer read failed with HTTP ${status}.`,
        classifyError(status),
        status,
        code
      );
    }

    return mapCustomer(body, asOf);
  }

  async function listAccounts(
    params: CbaListAccountsParams
  ): Promise<CbaAccountSummary[]> {
    if (!/^[0-9]+$/.test(params.customerId)) {
      throw new FineractAdapterError(
        "Invalid customer id.",
        "validation",
        400
      );
    }

    const url = buildUrl(baseUrl, `clients/${params.customerId}/accounts`);
    const asOf = new Date().toISOString();
    const { status, ok, body } = await fetchJson(
      fetchImpl,
      url,
      baseHeaders,
      timeoutMs
    );

    if (!ok) {
      const { code, message } = parseFineractErrorBody(body);
      throw new FineractAdapterError(
        message ?? `Account list failed with HTTP ${status}.`,
        classifyError(status),
        status,
        code
      );
    }

    const b = body as Record<string, unknown>;
    const savingsAccounts = Array.isArray(b.savingsAccounts)
      ? b.savingsAccounts
      : [];
    return savingsAccounts.map((r) =>
      mapAccountSummary(r, params.customerId, asOf)
    );
  }

  return { searchCustomers, readCustomer, listAccounts };
}
