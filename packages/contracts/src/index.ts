// Shared, vendor-neutral contracts.
//
// The CBA adapter seam deliberately describes capability and health only.
// Concrete operation request/response shapes belong to the governed capability
// contracts and the deployed-version probes; encoding a vendor's assumptions
// here would defeat the boundary this file exists to protect.

export type InstitutionId = string;
export type CorrelationId = string;
export type OperationStatus = "PENDING" | "APPROVED" | "REJECTED" | "EXECUTING" | "SUCCEEDED" | "FAILED" | "UNKNOWN";
export interface DependencyHealth { status: "unconfigured" | "up" | "down"; checkedAt?: string }

/** Capabilities the reference journey asks a CBA adapter to declare. */
export const CBA_CAPABILITIES = [
  "customer.search",
  "customer.read",
  "account.list",
  "phone.change",
  "client.create",
  "savings.application.create",
  "savings.product.read",
  "reference.read"
] as const;

export type CbaCapability = (typeof CBA_CAPABILITIES)[number];

export interface CbaCapabilityManifest {
  capability: CbaCapability;
  /** Version of the canonical capability contract the adapter implements. */
  contractVersion: string;
}

export interface CbaAdapterDescriptor {
  /** Stable lowercase adapter id. The adapter package owns the vendor name. */
  adapterId: string;
  displayName: string;
  capabilities: readonly CbaCapabilityManifest[];
}

/**
 * The only type business modules should depend on for CBA access.
 *
 * `health` is dependency observation, not a banking operation. The actual
 * customer/account/write methods are added by the capability contracts after
 * B03 establishes their deployed-version semantics.
 */
export interface CbaAdapter {
  readonly descriptor: CbaAdapterDescriptor;
  health(): Promise<DependencyHealth>;
  searchCustomers(_params: CbaSearchCustomersParams): Promise<CbaCustomerSearchPage>;
  readCustomer(_params: CbaReadCustomerParams): Promise<CbaCustomer>;
  listAccounts(_params: CbaListAccountsParams): Promise<CbaAccountSummary[]>;
  changePhone(_params: CbaChangePhoneParams): Promise<CbaChangePhoneResult>;
  createClient(_params: CbaCreateClientParams): Promise<CbaCreateClientResult>;
  createSavingsApplication(_params: CbaCreateSavingsApplicationParams): Promise<CbaCreateSavingsApplicationResult>;
  listSavingsProducts(_params: CbaListSavingsProductsParams): Promise<CbaSavingsProduct[]>;
  readSavingsProduct(_params: CbaReadSavingsProductParams): Promise<CbaSavingsProduct>;
  checkSavingsEligibility(_params: CbaSavingsEligibilityParams): Promise<CbaSavingsEligibility>;
  /** Offices a new customer can belong to. */
  listOffices(_params: CbaListReferenceParams): Promise<CbaReferenceItem[]>;
  /** What a new customer can be, such as a person or a company. */
  listLegalForms(_params: CbaListReferenceParams): Promise<CbaReferenceItem[]>;
}

export interface CbaListReferenceParams {
  tenantId: string;
}

/** One entry of a list the CBA owns. The id is what its commands expect. */
export interface CbaReferenceItem {
  id: string;
  name: string;
}

/**
 * Neutral read results for CBA-owned customer and account data.
 *
 * These shapes mirror the governed TOVARYN OpenAPI contract (CustomerSummary,
 * Customer, CustomerSearchPage, AccountSummary, SourceAttribution,
 * MaskedIdentifier) so the API layer can project them without knowing the
 * vendor's response structure. Balances and financial postings are
 * deliberately outside this first read contract.
 */

/** Authoritative source of a returned record, with freshness metadata. */
export interface CbaSourceAttribution {
  /** Authoritative source or approved projection name. */
  system: string;
  /** ISO-8601 timestamp when the source record was last observed. */
  as_of: string;
  /** True when the response is known to be stale. */
  stale?: boolean;
}

/** A redacted customer identifier safe to display in neutral surfaces. */
export interface CbaMaskedIdentifier {
  type: string;
  masked_value: string;
}

/** Summary-level customer record returned by search or list operations. */
export interface CbaCustomerSummary {
  id: string;
  display_name: string;
  identifiers?: CbaMaskedIdentifier[];
  source: CbaSourceAttribution;
}

/** Full customer record, extending the summary with status and context. */
export interface CbaCustomer extends CbaCustomerSummary {
  status?: string;
  /** Current phone number, masked by the adapter. Null when none is recorded. */
  phone_masked: string | null;
  operational_context?: string[];
}

/** Paginated customer search results. */
export interface CbaCustomerSearchPage {
  items: CbaCustomerSummary[];
  next_cursor: string | null;
}

/** Summary-level account record. Balances are outside this contract. */
export interface CbaAccountSummary {
  id: string;
  customer_id: string;
  masked_account_number: string;
  product_name?: string;
  currency?: string;
  status?: string;
  source: CbaSourceAttribution;
}

/** Parameters for searching customers. */
export interface CbaSearchCustomersParams {
  tenantId: string;
  query?: string;
  limit?: number;
  cursor?: string;
}

/** Parameters for reading one customer. */
export interface CbaReadCustomerParams {
  tenantId: string;
  customerId: string;
}

/** Parameters for listing one customer's accounts. */
export interface CbaListAccountsParams {
  tenantId: string;
  customerId: string;
}

/**
 * Savings product catalogue (issue #141). Product definitions stay in the CBA;
 * TOVARYN only reads them so a maker can pick an allowed product.
 */
export interface CbaSavingsProduct {
  id: string;
  name: string;
  short_name: string;
  currency: string;
  interest_rate?: number;
  /** Whether the CBA accepts new applications for this product. */
  is_active: boolean;
  /** `approval_required`: the account needs separate approval and activation. */
  activation_policy: "immediate" | "approval_required";
  source: CbaSourceAttribution;
}

export interface CbaListSavingsProductsParams {
  tenantId: string;
  /** Only products offered at this office. An unknown office is `not_found`. */
  officeId?: string;
}

export interface CbaReadSavingsProductParams {
  tenantId: string;
  productId: string;
}

export interface CbaSavingsEligibilityParams {
  tenantId: string;
  productId: string;
  customerId: string;
}

/** Pre-application enquiry; creates or reserves nothing in the CBA. */
export interface CbaSavingsEligibility {
  eligible: boolean;
  reason_code: "eligible" | "customer_not_active";
  source: CbaSourceAttribution;
}

/** Parameters for changing a client's phone number through the CBA adapter. */
export interface CbaChangePhoneParams {
  tenantId: string;
  clientId: string;
  mobileNo: string;
}

/** Neutral result of a phone-change write through the CBA adapter. */
export interface CbaChangePhoneResult {
  clientId: string;
  mobileNo: string;
  /** PENDING when the write was accepted but final outcome is not yet known;
   *  SUCCEEDED when read-back confirmed the change; FAILED when the CBA
   *  rejected it; UNKNOWN when the outcome cannot be determined without
   *  operator investigation. */
  status: "PENDING" | "SUCCEEDED" | "FAILED" | "UNKNOWN";
  source: CbaSourceAttribution;
}

/** Parameters for creating a client through the CBA adapter. */
export interface CbaCreateClientParams {
  tenantId: string;
  firstname: string;
  lastname: string;
  active: boolean;
  officeId: number;
  legalFormId: number;
  dateFormat: string;
  activationDate: string;
  locale: string;
}

/** Neutral result of a client-create write through the CBA adapter. */
export interface CbaCreateClientResult {
  clientId: string;
  /** PENDING when the write was accepted but final outcome is not yet known;
   *  SUCCEEDED when read-back confirmed the client exists; FAILED when the CBA
   *  rejected it; UNKNOWN when the outcome cannot be determined without
   *  operator investigation. */
  status: "PENDING" | "SUCCEEDED" | "FAILED" | "UNKNOWN";
  source: CbaSourceAttribution;
}

/** Parameters for creating a savings application through the CBA adapter. */
export interface CbaCreateSavingsApplicationParams {
  tenantId: string;
  clientId: number;
  productId: number;
  dateFormat: string;
  locale: string;
  submittedOnDate: string;
}

/** Neutral result of a savings-application write through the CBA adapter. */
export interface CbaCreateSavingsApplicationResult {
  savingsId: string;
  /** PENDING when the write was accepted but final outcome is not yet known;
   *  SUCCEEDED when read-back confirmed the application exists; FAILED when the
   *  CBA rejected it; UNKNOWN when the outcome cannot be determined without
   *  operator investigation. */
  status: "PENDING" | "SUCCEEDED" | "FAILED" | "UNKNOWN";
  source: CbaSourceAttribution;
}

/** Neutral classification of a CBA adapter error. */
export type CbaErrorType =
  | "validation"
  | "authentication"
  | "authorization"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "server_error"
  | "transport_error"
  | "unknown";

/** Typed error raised by a CBA adapter method. */
export interface CbaAdapterError extends Error {
  type: CbaErrorType;
  status?: number;
  code?: string;
}

/**
 * Metadata-only result of one read-only CBA probe call.
 *
 * Response bodies, credentials and customer data are deliberately not part of
 * this shape. The neutral runner rejects unknown fields so an adapter cannot
 * quietly widen the output.
 */
export interface CbaProbeResult {
  name: string;
  status: number | "transport-error";
  ok: boolean;
  durationMs?: number;
  errorType?: string;
}

/** Read-only probe supplied by an adapter package. */
export interface CbaAdapterProbe {
  readonly adapterId: string;
  run(): Promise<CbaProbeResult[]>;
}

const ADAPTER_ID_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;

/**
 * Validate an adapter descriptor at the boundary where an adapter is loaded.
 *
 * TypeScript cannot protect a dynamically loaded adapter, so the shared package
 * supplies the runtime check as well as the type. It rejects unknown
 * capabilities rather than silently ignoring a typo.
 */
export function validateCbaAdapterDescriptor(descriptor: CbaAdapterDescriptor): void {
  if (!descriptor || typeof descriptor !== "object") {
    throw new Error("CBA adapter descriptor must be an object.");
  }
  if (typeof descriptor.adapterId !== "string" || !ADAPTER_ID_PATTERN.test(descriptor.adapterId)) {
    throw new Error("CBA adapterId must be 2-64 lowercase letters, digits or hyphens.");
  }
  if (typeof descriptor.displayName !== "string" || descriptor.displayName.trim() === "") {
    throw new Error("CBA adapter displayName must not be blank.");
  }
  if (!Array.isArray(descriptor.capabilities)) {
    throw new Error("CBA adapter capabilities must be an array.");
  }

  const seen = new Set<CbaCapability>();
  for (const entry of descriptor.capabilities) {
    if (!entry || typeof entry !== "object") {
      throw new Error("CBA adapter capability entry must be an object.");
    }
    if (!CBA_CAPABILITIES.includes(entry.capability)) {
      throw new Error(`Unknown CBA capability: ${String(entry?.capability)}.`);
    }
    if (typeof entry.contractVersion !== "string" || entry.contractVersion.trim() === "") {
      throw new Error(`CBA capability ${entry.capability} has no contract version.`);
    }
    if (seen.has(entry.capability)) {
      throw new Error(`Duplicate CBA capability: ${entry.capability}.`);
    }
    seen.add(entry.capability);
  }
}

export interface LoadCbaAdapterOptions {
  config?: unknown;
  env?: NodeJS.ProcessEnv;
  importModule?: (_specifier: string) => Promise<unknown>;
}

/**
 * Dynamically load a concrete CBA adapter package by id.
 *
 * Keeps business apps and shared contracts free of concrete dependencies
 * on `@tovaryn/adapter-*`. Validates the adapter factory, descriptor,
 * and declared adapterId.
 */
export async function loadCbaAdapter(
  adapterId: string,
  options: LoadCbaAdapterOptions = {}
): Promise<CbaAdapter> {
  if (typeof adapterId !== "string" || !ADAPTER_ID_PATTERN.test(adapterId)) {
    throw new Error("CBA adapterId must be 2-64 lowercase letters, digits or hyphens.");
  }
  const importModule = options.importModule ?? ((specifier: string) => import(specifier));
  const specifier = `@tovaryn/adapter-${adapterId}`;
  let mod: unknown;
  try {
    mod = await importModule(specifier);
  } catch (err) {
    throw new Error(`Cannot load CBA adapter package ${specifier}.`, { cause: err });
  }

  if (!mod || typeof mod !== "object" || typeof (mod as Record<string, unknown>).createAdapter !== "function") {
    throw new Error(`CBA adapter package ${specifier} must export createAdapter().`);
  }

  const factory = (mod as { createAdapter: (_config?: unknown, _env?: NodeJS.ProcessEnv) => unknown }).createAdapter;
  const adapter = factory(options.config, options.env ?? process.env);

  if (!adapter || typeof adapter !== "object" || typeof (adapter as Record<string, unknown>).health !== "function") {
    throw new Error(`CBA adapter from ${specifier} must implement CbaAdapter with health().`);
  }

  const cbaAdapter = adapter as CbaAdapter;
  validateCbaAdapterDescriptor(cbaAdapter.descriptor);

  if (cbaAdapter.descriptor.adapterId !== adapterId) {
    throw new Error(
      `CBA adapter descriptor adapterId "${cbaAdapter.descriptor.adapterId}" does not match requested "${adapterId}".`
    );
  }

  return cbaAdapter;
}

// ── Document storage (W4) ────────────────────────────────────────────────────

/**
 * Where encrypted document files are kept (ADR-0009). Deliberately small: a file
 * is written once and never replaced, and there is no delete.
 */
export interface DocumentStore {
  /** Fails with `exists` if anything is already stored under this key. */
  putOnce(_key: string, _bytes: Uint8Array): Promise<void>;
  /** Fails with `not_found`, or with `invalid_response` beyond `maxBytes`. */
  get(_key: string, _maxBytes: number): Promise<Uint8Array>;
  head(_key: string): Promise<{ sizeBytes: number } | null>;
  list(_prefix: string, _cursor?: string): Promise<{ keys: string[]; nextCursor: string | null }>;
}

export type DocumentStoreErrorType =
  | "exists"
  | "not_found"
  /** No answer, or a fault that may pass. A write may or may not have happened. */
  | "unavailable"
  /** Refused credential, missing bucket or wrong address: a person must fix it. */
  | "configuration"
  | "invalid_response";

/** Told apart by `name`, because the store may come from another package build. */
export interface DocumentStoreError extends Error {
  name: "DocumentStoreError";
  type: DocumentStoreErrorType;
}

// ── Virus scanning (W4) ──────────────────────────────────────────────────────

export type DocumentScanResult =
  /** Nothing known was found. Not proof that the file is safe. */
  | { verdict: "clean" }
  | { verdict: "malware"; name: string }
  /** Password-protected, or beyond the scanner's limits. */
  | { verdict: "uncheckable"; name: string };

export interface DocumentScannerStatus {
  engine: string;
  signatures: string;
  signaturesAt: Date;
}

export interface DocumentScanner {
  /** Rejects unless the scanner gave a definite answer. */
  scan(_bytes: Uint8Array): Promise<DocumentScanResult>;
  status(): Promise<DocumentScannerStatus>;
  /** Rejects unless the scanner recognises known samples. */
  selfCheck(): Promise<void>;
}

export type DocumentScannerErrorType = "unavailable" | "invalid_response" | "configuration";

/** Told apart by `name`, like DocumentStoreError. */
export interface DocumentScannerError extends Error {
  name: "DocumentScannerError";
  type: DocumentScannerErrorType;
}
