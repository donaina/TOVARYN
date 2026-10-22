// Boundary validation (AGENTS.md: validate untrusted input at the API boundary).
//
// Deliberately small and dependency-free. Rules yield the structured `details`
// shape from docs/06-API/03-Error_Model.md §9, using dotted field paths
// (§10: `beneficiary.bank_code`, `items[2].amount`).

import type { ErrorDetail } from "./errors.js";

export interface FieldRule {
  /** Dotted path, e.g. `beneficiary.bank_code`. */
  field: string;
  required?: boolean;
  type?: "string" | "number" | "boolean";
  maxLength?: number;
  pattern?: RegExp;
  patternMessage?: string;
  oneOf?: readonly string[];
}

function readPath(input: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((current, segment) => {
    if (current !== null && typeof current === "object" && segment in (current as Record<string, unknown>)) {
      return (current as Record<string, unknown>)[segment];
    }
    return undefined;
  }, input);
}

/** Reject object fields the contract does not define. */
export function unknownKeys(body: unknown, allowed: readonly string[]): ErrorDetail[] {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return [];
  const allowedSet = new Set(allowed);
  return Object.keys(body as Record<string, unknown>)
    .filter((key) => !allowedSet.has(key))
    .map((key) => ({ field: key, code: "unknown_field", message: `${key} is not a supported field.` }));
}

export function validateObject(input: unknown, rules: readonly FieldRule[]): ErrorDetail[] {
  const errors: ErrorDetail[] = [];

  for (const rule of rules) {
    const value = readPath(input, rule.field);

    if (value === undefined || value === null) {
      if (rule.required === true) {
        errors.push({ field: rule.field, code: "required", message: `${rule.field} is required.` });
      }
      continue;
    }

    if (rule.type !== undefined && typeof value !== rule.type) {
      errors.push({
        field: rule.field,
        code: `must_be_${rule.type}`,
        message: `${rule.field} must be a ${rule.type}.`
      });
      continue;
    }

    if (rule.type === "string" && typeof value === "string") {
      if (rule.maxLength !== undefined && value.length > rule.maxLength) {
        errors.push({
          field: rule.field,
          code: "too_long",
          message: `${rule.field} must be at most ${rule.maxLength} characters.`
        });
      }
      if (rule.pattern !== undefined && !rule.pattern.test(value)) {
        errors.push({
          field: rule.field,
          code: "invalid_format",
          message: rule.patternMessage ?? `${rule.field} has an invalid format.`
        });
      }
      if (rule.oneOf !== undefined && !rule.oneOf.includes(value)) {
        errors.push({
          field: rule.field,
          code: "not_allowed",
          message: `${rule.field} must be one of: ${rule.oneOf.join(", ")}.`
        });
      }
    }
  }

  return errors;
}
