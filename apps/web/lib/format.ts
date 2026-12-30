// Words and dates as staff read them. Codes stay in the API.

const WORDS: Record<string, string> = {
  PENDING_EXTERNAL_INPUT: "Waiting on others",
  PENDING_APPROVAL: "Waiting for approval",
  CANCELLED: "Withdrawn",
  NOT_ATTEMPTED: "Not sent yet",
  ON_TRACK: "On time",
  BREACHED: "Past deadline",
  COMPLETED: "Finished"
};

/** "CUSTOMER_COMPLAINT" → "Customer complaint". */
export function words(code: string): string {
  if (WORDS[code] !== undefined) return WORDS[code];
  const text = code.replace(/[_.]+/g, " ").trim().toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A reason as typed. Codes become words; anything else is shown as it is. */
export function reason(text: string): string {
  return /^[A-Za-z0-9]+([_.][A-Za-z0-9]+)*$/.test(text) ? words(text) : text;
}

/** "staff.operations_officer" → "Operations officer". */
export function roleName(role: string): string {
  return words(role.replace(/^staff\./, ""));
}

/** In the reader's own language and time zone. */
export function when(value: string): string {
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** A date with no time ("2026-12-30"), without shifting it across time zones. */
export function day(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The API masks with asterisks; dots are easier to read. */
export function masked(value: string): string {
  return value.replace(/\*/g, "•");
}

/** Today in the reader's time zone, as a date field expects it. */
export function today(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
