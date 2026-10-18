// Structured, redacted logging.
//
// One JSON object per line on stdout. Nothing sensitive is ever serialized:
// keys that look like credentials or personal data are replaced before writing.
// Log correlation and outcome metadata only (AGENTS.md engineering discipline).

export type LogLevel = "info" | "warn" | "error";

export interface LogFields {
  [key: string]: unknown;
}

export interface Logger {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

const SENSITIVE_KEY = /(authorization|cookie|password|secret|token|phone|msisdn|email|account|nin|bvn|ssn|card|pin)/i;
const REDACTED = "[redacted]";

/** Recursively replace sensitive values, matching on the key name. */
export function redact(value: unknown, key = ""): unknown {
  if (key !== "" && SENSITIVE_KEY.test(key)) return REDACTED;
  if (Array.isArray(value)) return value.map((item) => redact(item, key));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([nestedKey, nestedValue]) => [
        nestedKey,
        redact(nestedValue, nestedKey)
      ])
    );
  }
  return value;
}

export function createLogger(write: (line: string) => void = (line) => void process.stdout.write(`${line}\n`)): Logger {
  const emit = (level: LogLevel, event: string, fields: LogFields = {}): void => {
    const record = redact({
      ts: new Date().toISOString(),
      level,
      event,
      ...fields
    }) as Record<string, unknown>;
    write(JSON.stringify(record));
  };

  return {
    info: (event, fields) => emit("info", event, fields),
    warn: (event, fields) => emit("warn", event, fields),
    error: (event, fields) => emit("error", event, fields)
  };
}
