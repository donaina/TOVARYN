// Fineract-specific write method implementations for the CBA adapter.
//
// The phone-change write calls Fineract's PUT /api/v1/clients/{clientId}
// with only the approved mobileNo field, then reads back the client to
// verify the change took effect. Grounded in the B03 deployed-version probe
// results (Fineract 1.17.0-SNAPSHOT): PUT /api/v1/clients/{id} returns a
// `changes` object reflecting only the fields actually modified; officeId is
// not updatable; clients are Active immediately with no separate approval.
//
// No TOVARYN business logic lives here — only vendor-to-neutral translation.
import type {
  CbaAdapterError,
  CbaChangePhoneParams,
  CbaChangePhoneResult,
  CbaCreateClientParams,
  CbaCreateClientResult,
  CbaCreateSavingsApplicationParams,
  CbaCreateSavingsApplicationResult,
  CbaErrorType,
  CbaSourceAttribution,
} from "@tovaryn/contracts";

export interface WriteClientConfig {
  baseUrl: string;
  tenantId: string;
  authHeader?: string;
  timeoutMs: number;
}

export interface WriteMethods {
  changePhone: (_params: CbaChangePhoneParams) => Promise<CbaChangePhoneResult>;
  createClient: (_params: CbaCreateClientParams) => Promise<CbaCreateClientResult>;
  createSavingsApplication: (_params: CbaCreateSavingsApplicationParams) => Promise<CbaCreateSavingsApplicationResult>;
}

export class FineractWriteError extends Error implements CbaAdapterError {
  readonly type: CbaErrorType;
  readonly status?: number;
  readonly code?: string;

  constructor(message: string, type: CbaErrorType, status?: number, code?: string) {
    super(message);
    this.name = "FineractWriteError";
    this.type = type;
    this.status = status;
    this.code = code;
  }
}

function buildUrl(baseUrl: string, path: string): URL {
  const base = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  return new URL(path, base + "/");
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
  timeoutMs: number,
  method: "GET" | "PUT" | "POST",
  body?: unknown
): Promise<{ status: number; ok: boolean; body: unknown }> {
  const init: RequestInit = {
    method,
    headers,
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "error"
  };
  if (body !== undefined) {
    init.headers = { ...headers, "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetchImpl(url.href, init);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Transport error contacting CBA.";
    throw new FineractWriteError(message, "transport_error", undefined);
  }

  let parsed: unknown;
  try {
    const text = await res.text();
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = undefined;
  }

  return { status: res.status, ok: res.ok, body: parsed };
}

function extractMobileNo(record: unknown): string | undefined {
  const r = record as Record<string, unknown>;
  const value = r.mobileNo;
  return typeof value === "string" ? value : undefined;
}

function extractClientId(record: unknown): string | undefined {
  const r = record as Record<string, unknown>;
  const id = r.clientId ?? r.id;
  return typeof id === "number" ? String(id) : typeof id === "string" ? id : undefined;
}

function clientMatches(
  record: unknown,
  firstname: string,
  lastname: string,
  officeId: number
): boolean {
  const r = record as Record<string, unknown>;
  return (
    String(r.firstname ?? "") === firstname &&
    String(r.lastname ?? "") === lastname &&
    (r.officeId ?? undefined) === officeId
  );
}

async function searchClientsByName(
  fetchImpl: typeof fetch,
  baseUrl: string,
  headers: Record<string, string>,
  timeoutMs: number,
  firstname: string,
  lastname: string,
  officeId: number
): Promise<string | undefined> {
  const url = buildUrl(baseUrl, "clients");
  // Narrow server-side with the exact-match filters (probed on bfdc70c,
  // issue #140). `query` is ignored by the deployed build, so the old search
  // only saw the first 100 clients and could miss an existing one.
  url.searchParams.set("firstName", firstname);
  url.searchParams.set("lastName", lastname);
  url.searchParams.set("officeId", String(officeId));
  url.searchParams.set("limit", "100");

  const { ok, body } = await fetchJson(fetchImpl, url, headers, timeoutMs, "GET");
  if (!ok) return undefined;

  const b = body as Record<string, unknown> | undefined;
  const pageItems = Array.isArray(b?.pageItems) ? b.pageItems : [];
  for (const item of pageItems) {
    if (clientMatches(item, firstname, lastname, officeId)) {
      const id = extractClientId(item);
      if (id) return id;
    }
  }
  return undefined;
}

export function createWriteMethods(
  config: WriteClientConfig,
  fetchImpl: typeof fetch = fetch
): WriteMethods {
  const { baseUrl, tenantId, authHeader, timeoutMs } = config;

  const baseHeaders: Record<string, string> = {
    "Fineract-Platform-TenantId": tenantId,
    Accept: "application/json"
  };
  if (authHeader) {
    baseHeaders.Authorization = authHeader;
  }

  async function readClient(clientId: string): Promise<Record<string, unknown>> {
    const url = buildUrl(baseUrl, `clients/${clientId}`);
    const { status, ok, body } = await fetchJson(fetchImpl, url, baseHeaders, timeoutMs, "GET");
    if (!ok) {
      const { code, message } = parseFineractErrorBody(body);
      throw new FineractWriteError(
        message ?? `Client read failed with HTTP ${status}.`,
        classifyError(status),
        status,
        code
      );
    }
    return (body as Record<string, unknown>) ?? {};
  }

  async function changePhone(params: CbaChangePhoneParams): Promise<CbaChangePhoneResult> {
    if (!/^[0-9]+$/.test(params.clientId)) {
      throw new FineractWriteError("Invalid client id.", "validation", 400);
    }

    const asOf = new Date().toISOString();

    // 1. Expected-state check: read the current client before writing.
    let current: Record<string, unknown>;
    try {
      current = await readClient(params.clientId);
    } catch (error) {
      if (error instanceof FineractWriteError) throw error;
      throw error;
    }
    const currentMobile = extractMobileNo(current);

    // 2. If the approved value is already in effect, no write is needed.
    if (currentMobile === params.mobileNo) {
      return {
        clientId: params.clientId,
        mobileNo: params.mobileNo,
        status: "SUCCEEDED",
        source: sourceAttribution(asOf)
      };
    }

    // 3. Approved-field update: send only the mobileNo field.
    const putUrl = buildUrl(baseUrl, `clients/${params.clientId}`);
    const { status: putStatus, ok: putOk, body: putBody } = await fetchJson(
      fetchImpl,
      putUrl,
      baseHeaders,
      timeoutMs,
      "PUT",
      { mobileNo: params.mobileNo }
    );

    if (!putOk) {
      const { code, message } = parseFineractErrorBody(putBody);
      throw new FineractWriteError(
        message ?? `Client phone update failed with HTTP ${putStatus}.`,
        classifyError(putStatus),
        putStatus,
        code
      );
    }

    // 4. Fineract pending-state handling: a Fineract response indicating its
    //    own pending maker-checker state is not final success. If the response
    //    body carries a changes object without mobileNo, the write may still
    //    be pending within Fineract; fall through to read-back to resolve.
    const changes = (putBody as Record<string, unknown> | undefined)?.changes;
    if (
      changes &&
      typeof changes === "object" &&
      !Array.isArray(changes) &&
      "mobileNo" in changes === false
    ) {
      // Fineract acknowledged the request but mobileNo is not in the changes
      // object — treat as pending until read-back confirms.
    }

    // 5. Read-back verification: confirm the client now carries the new phone.
    let updated: Record<string, unknown>;
    try {
      updated = await readClient(params.clientId);
    } catch (error) {
      // The write may have succeeded but read-back failed. Return UNKNOWN
      // so the operator can investigate rather than blindly retrying.
      return {
        clientId: params.clientId,
        mobileNo: params.mobileNo,
        status: "UNKNOWN",
        source: sourceAttribution(asOf)
      };
    }
    const updatedMobile = extractMobileNo(updated);

    if (updatedMobile === params.mobileNo) {
      return {
        clientId: params.clientId,
        mobileNo: params.mobileNo,
        status: "SUCCEEDED",
        source: sourceAttribution(asOf)
      };
    }

    // 6. The write was accepted by Fineract but read-back does not confirm
    //    the new value. Retain UNKNOWN for investigation.
    return {
      clientId: params.clientId,
      mobileNo: params.mobileNo,
      status: "UNKNOWN",
      source: sourceAttribution(asOf)
    };
  }

  async function createClient(params: CbaCreateClientParams): Promise<CbaCreateClientResult> {
    if (
      typeof params.firstname !== "string" ||
      params.firstname.trim() === ""
    ) {
      throw new FineractWriteError("firstname is required.", "validation", 400);
    }
    if (
      typeof params.lastname !== "string" ||
      params.lastname.trim() === ""
    ) {
      throw new FineractWriteError("lastname is required.", "validation", 400);
    }
    if (!Number.isInteger(params.officeId) || params.officeId < 1) {
      throw new FineractWriteError("officeId must be a positive integer.", "validation", 400);
    }
    if (!Number.isInteger(params.legalFormId) || params.legalFormId < 1) {
      throw new FineractWriteError("legalFormId must be a positive integer.", "validation", 400);
    }

    const asOf = new Date().toISOString();
    const firstname = params.firstname.trim();
    const lastname = params.lastname.trim();

    // 1. Expected-state check: search for an existing client with the same
    //    identity fields. If one exists and matches, no write is needed.
    const existingClientId = await searchClientsByName(
      fetchImpl,
      baseUrl,
      baseHeaders,
      timeoutMs,
      firstname,
      lastname,
      params.officeId
    );

    if (existingClientId !== undefined) {
      return {
        clientId: existingClientId,
        status: "SUCCEEDED",
        source: sourceAttribution(asOf)
      };
    }

    // 2. Create: POST /api/v1/clients with the verified mandatory fields.
    const createUrl = buildUrl(baseUrl, "clients");
    const { status: createStatus, ok: createOk, body: createBody } = await fetchJson(
      fetchImpl,
      createUrl,
      baseHeaders,
      timeoutMs,
      "POST",
      {
        firstname,
        lastname,
        active: params.active,
        officeId: params.officeId,
        legalFormId: params.legalFormId,
        dateFormat: params.dateFormat,
        activationDate: params.activationDate,
        locale: params.locale
      }
    );

    if (!createOk) {
      const { code, message } = parseFineractErrorBody(createBody);
      throw new FineractWriteError(
        message ?? `Client creation failed with HTTP ${createStatus}.`,
        classifyError(createStatus),
        createStatus,
        code
      );
    }

    const createdClientId = extractClientId(createBody);
    if (!createdClientId) {
      throw new FineractWriteError(
        "Client creation succeeded but no client id was returned.",
        "unknown",
        createStatus
      );
    }

    // 3. Read-back verification: confirm the client now exists with the right fields.
    let created: Record<string, unknown>;
    try {
      created = await readClient(createdClientId);
    } catch (error) {
      // The write may have succeeded but read-back failed. Return UNKNOWN
      // so the operator can investigate rather than blindly retrying.
      return {
        clientId: createdClientId,
        status: "UNKNOWN",
        source: sourceAttribution(asOf)
      };
    }

    if (clientMatches(created, firstname, lastname, params.officeId)) {
      return {
        clientId: createdClientId,
        status: "SUCCEEDED",
        source: sourceAttribution(asOf)
      };
    }

    // 4. The write was accepted but read-back does not confirm the expected values.
    return {
      clientId: createdClientId,
      status: "UNKNOWN",
      source: sourceAttribution(asOf)
    };
  }

  async function createSavingsApplication(params: CbaCreateSavingsApplicationParams): Promise<CbaCreateSavingsApplicationResult> {
    if (!Number.isInteger(params.clientId) || params.clientId < 1) {
      throw new FineractWriteError("clientId must be a positive integer.", "validation", 400);
    }
    if (!Number.isInteger(params.productId) || params.productId < 1) {
      throw new FineractWriteError("productId must be a positive integer.", "validation", 400);
    }
    if (!/^(dd MM yyyy|dd-MM-yyyy|dd\/MM\/yyyy|MM-dd-yyyy|MM\/dd\/yyyy|yyyy-MM-dd)$/.test(params.dateFormat)) {
      throw new FineractWriteError("dateFormat must be one of: dd MM yyyy, dd-MM-yyyy, dd/MM/yyyy, MM-dd-yyyy, MM/dd/yyyy, yyyy-MM-dd.", "validation", 400);
    }
    if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(params.locale)) {
      throw new FineractWriteError("locale must be a valid locale, e.g. en or en-GB.", "validation", 400);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(params.submittedOnDate)) {
      throw new FineractWriteError("submittedOnDate must be a date in YYYY-MM-DD format.", "validation", 400);
    }

    const asOf = new Date().toISOString();

    // 1. Expected-state check: confirm the referenced savings product exists
    //    before creating an application against it (verified B03 probe: GET
    //    /api/v1/savingsproducts returns the product catalogue).
    const productsUrl = buildUrl(baseUrl, "savingsproducts");
    const { status: productsStatus, ok: productsOk, body: productsBody } = await fetchJson(
      fetchImpl,
      productsUrl,
      baseHeaders,
      timeoutMs,
      "GET"
    );
    if (!productsOk) {
      const { code, message } = parseFineractErrorBody(productsBody);
      throw new FineractWriteError(
        message ?? `Savings product read failed with HTTP ${productsStatus}.`,
        classifyError(productsStatus),
        productsStatus,
        code
      );
    }
    const products = Array.isArray(productsBody) ? productsBody : [];
    const productExists = products.some((p) => {
      const r = p as Record<string, unknown>;
      return (r.id ?? r.productId) === params.productId;
    });
    if (!productExists) {
      throw new FineractWriteError(`Savings product ${params.productId} not found.`, "not_found", 404);
    }

    // 2. Create: POST /api/v1/savingsaccounts with the verified mandatory fields.
    const createUrl = buildUrl(baseUrl, "savingsaccounts");
    const { status: createStatus, ok: createOk, body: createBody } = await fetchJson(
      fetchImpl,
      createUrl,
      baseHeaders,
      timeoutMs,
      "POST",
      {
        clientId: params.clientId,
        productId: params.productId,
        dateFormat: params.dateFormat,
        locale: params.locale,
        submittedOnDate: params.submittedOnDate
      }
    );

    if (!createOk) {
      const { code, message } = parseFineractErrorBody(createBody);
      throw new FineractWriteError(
        message ?? `Savings application creation failed with HTTP ${createStatus}.`,
        classifyError(createStatus),
        createStatus,
        code
      );
    }

    const createdSavingsId = extractSavingsId(createBody);
    if (!createdSavingsId) {
      throw new FineractWriteError(
        "Savings application creation succeeded but no savings id was returned.",
        "unknown",
        createStatus
      );
    }

    // 3. Read-back verification: confirm the application now exists with the right
    //    product and client. Fineract creates savings accounts in
    //    `submitted.and.pending.approval` (approved: false, active: false) — a
    //    separate approval/activation step is required, so this only confirms the
    //    application record exists, not that the account is usable.
    let created: Record<string, unknown>;
    try {
      created = await readSavingsAccount(createdSavingsId);
    } catch (error) {
      return {
        savingsId: createdSavingsId,
        status: "UNKNOWN",
        source: sourceAttribution(asOf)
      };
    }

    if (savingsMatches(created, params.clientId, params.productId)) {
      return {
        savingsId: createdSavingsId,
        status: "SUCCEEDED",
        source: sourceAttribution(asOf)
      };
    }

    return {
      savingsId: createdSavingsId,
      status: "UNKNOWN",
      source: sourceAttribution(asOf)
    };
  }

  async function readSavingsAccount(savingsId: string): Promise<Record<string, unknown>> {
    const url = buildUrl(baseUrl, `savingsaccounts/${savingsId}`);
    const { status, ok, body } = await fetchJson(fetchImpl, url, baseHeaders, timeoutMs, "GET");
    if (!ok) {
      const { code, message } = parseFineractErrorBody(body);
      throw new FineractWriteError(
        message ?? `Savings account read failed with HTTP ${status}.`,
        classifyError(status),
        status,
        code
      );
    }
    return (body as Record<string, unknown>) ?? {};
  }

  return { changePhone, createClient, createSavingsApplication };
}

function extractSavingsId(record: unknown): string | undefined {
  const r = record as Record<string, unknown>;
  const id = r.savingsId ?? r.id ?? r.resourceId;
  return typeof id === "number" ? String(id) : typeof id === "string" ? id : undefined;
}

function savingsMatches(record: unknown, clientId: number, productId: number): boolean {
  const r = record as Record<string, unknown>;
  return (r.clientId ?? r.client_id) === clientId && (r.savingsProductId ?? r.productId) === productId;
}
