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
  CbaListReferenceParams,
  CbaListSavingsProductsParams,
  CbaReferenceItem,
  CbaReadSavingsProductParams,
  CbaSavingsEligibility,
  CbaSavingsEligibilityParams,
  CbaSavingsProduct,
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
  listSavingsProducts: (
    _params: CbaListSavingsProductsParams
  ) => Promise<CbaSavingsProduct[]>;
  readSavingsProduct: (
    _params: CbaReadSavingsProductParams
  ) => Promise<CbaSavingsProduct>;
  checkSavingsEligibility: (
    _params: CbaSavingsEligibilityParams
  ) => Promise<CbaSavingsEligibility>;
  listOffices: (_params: CbaListReferenceParams) => Promise<CbaReferenceItem[]>;
  listLegalForms: (_params: CbaListReferenceParams) => Promise<CbaReferenceItem[]>;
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

/** Last four digits, and only when enough others stay hidden. */
function maskPhone(phone: unknown): string | null {
  if (typeof phone !== "string" && typeof phone !== "number") return null;
  const digits = String(phone).replace(/\D/g, "");
  if (digits === "") return null;
  return digits.length < 8 ? "*****" : `*****${digits.slice(-4)}`;
}

/** `{id, name}` entries, ordered by name. Entries without both are left out. */
function mapReference(list: unknown, nameField: "name" | "value"): CbaReferenceItem[] {
  return (Array.isArray(list) ? (list as Record<string, unknown>[]) : [])
    .filter((r) => Number.isSafeInteger(r?.id) && typeof r[nameField] === "string" && r[nameField] !== "")
    .map((r) => ({ id: String(r.id), name: r[nameField] as string }))
    .sort((a, b) => a.name.localeCompare(b.name));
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
    // The deployed build leaves `mobileNo` out when none is recorded (issue #185).
    phone_masked: maskPhone(r.mobileNo),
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

// Savings products, probed on the deployed build bfdc70c (issue #141,
// docs/11-Build-Packs/onboarding/r1/integrations.md):
// - GET /savingsproducts returns every product as an unpaginated array; it
//   carries no active/closed status and no office, and ignores `officeId`.
// - Every savings application is submitted, then approved, then activated:
//   activation always needs a separate step (#140 J3 evidence).
// - A savings application for a client that is not active is refused with
//   403 `error.msg.client.not.active.exception`.
// - `GET /savingsaccounts/template` with an unknown product answers 500, so it
//   is not used for eligibility.
const ACTIVE_CLIENT_STATUS = "clientStatusType.active";

function mapSavingsProduct(record: unknown, asOf: string): CbaSavingsProduct {
  const r = record as Record<string, unknown>;
  const currency =
    typeof r.currency === "object" && r.currency !== null
      ? String((r.currency as Record<string, unknown>).code ?? "")
      : "";
  const rate = r.nominalAnnualInterestRate;
  return {
    id: String(r.id ?? ""),
    name: String(r.name ?? ""),
    short_name: String(r.shortName ?? ""),
    currency,
    interest_rate: typeof rate === "number" ? rate : undefined,
    // The deployed build has no product status: it accepts applications for
    // every product it lists.
    is_active: true,
    activation_policy: "approval_required",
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

  async function getJson(path: string, what: string): Promise<unknown> {
    const url = buildUrl(baseUrl, path);
    const { status, ok, body } = await fetchJson(fetchImpl, url, baseHeaders, timeoutMs);
    if (!ok) {
      const { code, message } = parseFineractErrorBody(body);
      throw new FineractAdapterError(
        message ?? `${what} failed with HTTP ${status}.`,
        classifyError(status),
        status,
        code
      );
    }
    return body;
  }

  function requireNumericId(value: string | undefined, what: string): string {
    if (value === undefined || !/^[1-9][0-9]{0,17}$/.test(value)) {
      throw new FineractAdapterError(`Invalid ${what} id.`, "validation", 400);
    }
    return value;
  }

  async function listSavingsProducts(
    params: CbaListSavingsProductsParams
  ): Promise<CbaSavingsProduct[]> {
    if (params.officeId !== undefined) {
      // The CBA does not restrict savings products by office, so an existing
      // office is offered every product; an unknown office is not_found.
      await getJson(`offices/${requireNumericId(params.officeId, "office")}`, "Office read");
    }
    const asOf = new Date().toISOString();
    const body = await getJson("savingsproducts", "Savings product list");
    const list = Array.isArray(body) ? body : [];
    return list.map((r) => mapSavingsProduct(r, asOf));
  }

  async function readSavingsProduct(
    params: CbaReadSavingsProductParams
  ): Promise<CbaSavingsProduct> {
    const id = requireNumericId(params.productId, "product");
    const asOf = new Date().toISOString();
    return mapSavingsProduct(await getJson(`savingsproducts/${id}`, "Savings product read"), asOf);
  }

  async function checkSavingsEligibility(
    params: CbaSavingsEligibilityParams
  ): Promise<CbaSavingsEligibility> {
    const productId = requireNumericId(params.productId, "product");
    const customerId = requireNumericId(params.customerId, "customer");
    await getJson(`savingsproducts/${productId}`, "Savings product read");
    const asOf = new Date().toISOString();
    const client = (await getJson(`clients/${customerId}`, "Customer read")) as Record<string, unknown>;
    const status = client?.status as Record<string, unknown> | undefined;
    const active = status?.code === ACTIVE_CLIENT_STATUS;
    return {
      eligible: active,
      reason_code: active ? "eligible" : "customer_not_active",
      source: sourceAttribution(asOf)
    };
  }

  async function listOffices(): Promise<CbaReferenceItem[]> {
    return mapReference(await getJson("offices", "Office list"), "name");
  }

  // Legal forms have no list of their own; the client template carries them.
  async function listLegalForms(): Promise<CbaReferenceItem[]> {
    const body = (await getJson("clients/template", "Legal form list")) as Record<string, unknown> | undefined;
    return mapReference(body?.clientLegalFormOptions, "value");
  }

  return {
    searchCustomers,
    readCustomer,
    listAccounts,
    listSavingsProducts,
    readSavingsProduct,
    checkSavingsEligibility,
    listOffices,
    listLegalForms
  };
}
