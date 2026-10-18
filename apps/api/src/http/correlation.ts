// Request/correlation identifiers.
//
// `x-correlation-id` follows a caller across services and is echoed back.
// `x-request-id` is unique per HTTP request and is what logs are keyed on.
// An incoming correlation id is only trusted if it is a safe, bounded token.

import type { RequestHandler, Response } from "express";
import { randomUUID } from "node:crypto";

export const CORRELATION_ID_HEADER = "x-correlation-id";
export const REQUEST_ID_HEADER = "x-request-id";

const SAFE_ID = /^[A-Za-z0-9_.:-]{1,80}$/;

export function sanitizeCorrelationId(value: string | undefined): string {
  return value !== undefined && SAFE_ID.test(value) ? value : randomUUID();
}

export const requestContext: RequestHandler = (req, res, next) => {
  const correlationId = sanitizeCorrelationId(req.header(CORRELATION_ID_HEADER));
  const requestId = randomUUID();
  res.locals.correlationId = correlationId;
  res.locals.requestId = requestId;
  res.setHeader(CORRELATION_ID_HEADER, correlationId);
  res.setHeader(REQUEST_ID_HEADER, requestId);
  next();
};

export function correlationIdOf(res: Response): string | null {
  const value: unknown = res.locals?.correlationId;
  return typeof value === "string" ? value : null;
}

export function requestIdOf(res: Response): string | null {
  const value: unknown = res.locals?.requestId;
  return typeof value === "string" ? value : null;
}
