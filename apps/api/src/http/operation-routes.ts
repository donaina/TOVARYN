// Operation status route (GET /api/v1/operations/{operationId}).
//
// Grounded in the MVP OpenAPI specification:
//   GET /api/v1/operations/{operationId}
//
// Returns the Operation schema. Scoped by tenant context and authenticated
// with operation.view capability.

import type { Express, RequestHandler } from "express";

import { principalOf, protect } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/verify.js";
import type { OperationDetail, OperationReadStore } from "../domain/operation-read.js";
import {
  operationNotFoundError,
  tenantContextRequiredError,
  validationError
} from "./errors.js";

export interface OperationRoutesOptions {
  verifier: TokenVerifier;
  store: OperationReadStore;
  /** Wired to the shared authorization-denial counter (B28). */
  onAuthDenied?: (_reason: string) => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function operationToWire(item: OperationDetail): Record<string, unknown> {
  return {
    id: item.id,
    status: item.status,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
    request_id: item.requestId,
    maker_subject: item.makerSubject,
    initiated_by_subject: item.initiatedBySubject,
    resolution: item.resolution === null ? null : {
      at: item.resolution.at,
      by: item.resolution.by,
      note: item.resolution.note,
      evidence_reference: item.resolution.evidenceReference
    },
    enquiries: item.enquiries.map((e) => ({ at: e.at, by: e.by, note: e.note, evidence_reference: e.evidenceReference })),
    ...(item.externalReference === null ? {} : { external_reference: item.externalReference })
  };
}

export function mountOperationRoutes(app: Express, options: OperationRoutesOptions): void {
  const { verifier, store, onAuthDenied } = options;

  const readOne: RequestHandler = (req, res, next) => {
    void (async () => {
      const operationId = req.params.operationId;
      if (typeof operationId !== "string" || !UUID.test(operationId)) {
        next(
          validationError([
            { field: "operationId", code: "invalid_format", message: "operationId must be a UUID." }
          ])
        );
        return;
      }

      const principal = principalOf(res);
      if (principal === null) throw new Error("operation route reached without a principal");
      if (principal.tenantId === null) {
        next(tenantContextRequiredError());
        return;
      }

      const operation = await store.get(principal.tenantId, operationId);
      if (operation === null) {
        next(operationNotFoundError());
        return;
      }

      res.json(operationToWire(operation));
    })().catch(next);
  };

  app.get(
    "/api/v1/operations/:operationId",
    ...protect(verifier, "operation.view", { onDenied: onAuthDenied }),
    readOne
  );
}
