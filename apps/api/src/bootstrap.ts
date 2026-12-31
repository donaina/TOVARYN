// Build the API's options from the environment (issue #130).
//
// Kept separate from index.ts so it can be tested without opening a port.
// One verifier instance serves every route group. With a database, every
// persistence-backed route group is mounted; previously only three were, so
// the running API served almost none of what the web app calls.

import type { CbaAdapter } from "@tovaryn/contracts";
import type { Pool } from "pg";

import type { AppOptions } from "./app.js";
import type { TokenVerifier } from "./auth/verify.js";
import { dependencyFailureError } from "./http/errors.js";
import type { DocumentsConfig } from "./documents-config.js";
import { queryAuditEvents, recordAuditEvent } from "./persistence/audit-store.js";
import { createCaseListStore } from "./persistence/case-list-store.js";
import { createCaseService } from "./persistence/case-store.js";
import { createDocumentAccess } from "./persistence/document-access.js";
import { createDocumentService } from "./persistence/document-service.js";
import { createNotificationService } from "./persistence/notification-store.js";
import { createOperationReadStore } from "./persistence/operation-read-store.js";
import { createOperationResolutionService } from "./persistence/operation-resolution-service.js";
import { createRequestCommandService } from "./persistence/request-command-service.js";
import { createRequestReadStore } from "./persistence/request-read-store.js";
import { createRequestReasonStore } from "./persistence/request-reason-store.js";
import { createStaffStore } from "./persistence/staff-store.js";

export function buildAppOptions(input: {
  verifier: TokenVerifier;
  pool?: Pool;
  cbaAdapter?: CbaAdapter;
  documents?: DocumentsConfig;
}): AppOptions {
  const { verifier, pool, cbaAdapter, documents } = input;
  const options: AppOptions = { cbaAdapter };

  if (cbaAdapter !== undefined) {
    options.customers = { verifier, cbaAdapter };
    options.savingsProducts = { verifier, cbaAdapter };
    options.reference = { verifier, cbaAdapter };
  }

  if (pool === undefined) return options;

  // Ready means the database answers; the CBA check is added by createApp.
  options.readiness = async () => {
    try {
      await pool.query("SELECT 1");
      return { ready: true };
    } catch {
      return { ready: false, reason: "database is unreachable" };
    }
  };

  const commands = createRequestCommandService(pool);
  const requestReads = createRequestReadStore(pool);
  const documentAccess = documents === undefined ? undefined : createDocumentAccess(pool, customerLookup(cbaAdapter));
  const caseService = createCaseService(pool, documentAccess);

  options.audit = {
    verifier,
    query: (query) => queryAuditEvents(pool, query),
    record: (event) => recordAuditEvent(pool, event)
  };
  options.cases = { verifier, service: caseService };
  options.dashboard = { verifier, caseService, requestReadStore: requestReads };
  options.notifications = { verifier, service: createNotificationService(pool) };
  options.requests = { verifier, store: requestReads };
  options.requestCommands = { verifier, service: commands };
  options.onboardingCommands = { verifier, service: commands };
  options.savingsCommands = { verifier, service: commands };
  options.operations = { verifier, store: createOperationReadStore(pool) };
  options.operationResolution = { verifier, service: createOperationResolutionService(pool) };
  options.staff = { verifier, store: createStaffStore(pool) };
  options.requestReasons = { verifier, store: createRequestReasonStore(pool) };
  options.caseLists = { verifier, store: createCaseListStore(pool) };
  options.metrics = { verifier, pool };
  if (documents !== undefined && documentAccess !== undefined) {
    options.documents = {
      verifier,
      service: createDocumentService({ pool, ...documents, access: documentAccess })
    };
  }
  return options;
}

/** Says no only when the core banking system says no; any other failure is an error. */
function customerLookup(cbaAdapter: CbaAdapter | undefined): (_tenantId: string, _customerId: string) => Promise<boolean> {
  return async (tenantId, customerId) => {
    if (cbaAdapter === undefined) throw dependencyFailureError();
    try {
      await cbaAdapter.readCustomer({ tenantId, customerId });
      return true;
    } catch (error) {
      const type = (error as { type?: unknown } | null)?.type;
      if (type === "not_found" || type === "validation") return false;
      throw dependencyFailureError();
    }
  };
}

/** Loopback by default; a container sets API_HOST=0.0.0.0 behind its private network. */
export function listenHost(env: NodeJS.ProcessEnv): string {
  const host = env.API_HOST?.trim() || "127.0.0.1";
  if (!/^(127\.0\.0\.1|0\.0\.0\.0|::1?|localhost)$/.test(host)) {
    throw new Error("API_HOST must be 127.0.0.1, 0.0.0.0, ::, ::1 or localhost.");
  }
  return host;
}
