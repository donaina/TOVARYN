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
  method: "GET" | "PUT",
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

  return { changePhone };
}
