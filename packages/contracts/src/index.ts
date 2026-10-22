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
  "phone.change"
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
    if (!CBA_CAPABILITIES.includes(entry.capability)) {
      throw new Error(`Unknown CBA capability: ${String(entry.capability)}.`);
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
