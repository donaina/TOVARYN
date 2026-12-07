// Operational metrics (ticket B28).
//
// Grounded in docs/03-Modules/Observability_and_Monitoring_PRD.md:
//   * BANKOS-OBS-120 — service metrics: requests, errors, latency, saturation,
//     queue depth, job duration, retry rate, dependency failures.
//   * BANKOS-OBS-160 — dependency health visibility (CBA, database, identity,
//     notification provider).
//   * BANKOS-OBS-210 — capacity indicators where available from infrastructure.
//
// B28 is the reference-sandbox slice: an internal, tenant-scoped, staff-authorized
// metrics view. No public metrics port; no production customer data in metrics;
// no alert routing (D16 open). Metrics are gauges and counters computed from
// observable state at request time.

export const METRIC_CATEGORIES = [
  "outbox_backlog",
  "unknown_outcomes",
  "failures",
  "auth_denials",
  "core_banking_health"
] as const;
export type MetricCategory = (typeof METRIC_CATEGORIES)[number];

export const METRIC_UNITS = ["count", "seconds", "percent", "status"] as const;
export type MetricUnit = (typeof METRIC_UNITS)[number];

export interface MetricGauge {
  name: string;
  value: number;
  unit: MetricUnit;
  recordedAt: string;
}

export interface MetricHealth {
  name: string;
  status: "OK" | "DOWN" | "UNKNOWN";
  detail: string | null;
  recordedAt: string;
}

export interface OutboxBacklogMetric {
  pending: number;
  claimed: number;
  failed: number;
  oldestPendingAgeSeconds: number;
}

export interface UnknownOutcomeMetric {
  count: number;
  oldestUnknownAgeSeconds: number | null;
}

export interface FailureMetric {
  failedAttempts: number;
  failedReceipts: number;
  failedOutboxEvents: number;
}

export interface AuthDenialMetric {
  count: number;
  byReason: Record<string, number>;
}

export interface CbaHealthMetric {
  status: "OK" | "DOWN";
  probes: Array<{ name: string; ok: boolean; durationMs?: number }>;
}

export interface MetricsView {
  tenantId: string;
  recordedAt: string;
  outboxBacklog: OutboxBacklogMetric;
  unknownOutcomes: UnknownOutcomeMetric;
  failures: FailureMetric;
  authDenials: AuthDenialMetric;
  cbaHealth: CbaHealthMetric;
}

// ── Alert rules ──────────────────────────────────────────────────────────────

export const ALERT_SEVERITIES = ["info", "warning", "critical"] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export interface AlertRule {
  metric: string;
  threshold: number;
  direction: "above" | "below";
  severity: AlertSeverity;
  message: string;
}

export interface AlertEvaluation {
  rule: AlertRule;
  breached: boolean;
  currentValue: number;
}

export function defaultAlertRules(): AlertRule[] {
  return [
    {
      metric: "outbox_backlog.pending",
      threshold: 100,
      direction: "above",
      severity: "warning",
      message: "Notification outbox backlog exceeds 100 pending events."
    },
    {
      metric: "outbox_backlog.oldestPendingAgeSeconds",
      threshold: 900,
      direction: "above",
      severity: "warning",
      message: "Oldest pending outbox event is older than 15 minutes."
    },
    {
      metric: "unknown_outcomes.count",
      threshold: 0,
      direction: "above",
      severity: "critical",
      message: "One or more operations are in UNKNOWN status and require operator enquiry."
    },
    {
      metric: "core_banking_health.status",
      threshold: 0,
      direction: "above",
      severity: "critical",
      message: "Core banking dependency probe is DOWN."
    },
    {
      metric: "auth_denials.count",
      threshold: 10,
      direction: "above",
      severity: "info",
      message: "More than 10 authorization denials observed since last reset."
    }
  ];
}

export function evaluateAlertRules(
  rules: AlertRule[],
  values: Record<string, number>
): AlertEvaluation[] {
  return rules.map((rule) => {
    const currentValue = values[rule.metric] ?? 0;
    const breached =
      rule.direction === "above"
        ? currentValue > rule.threshold
        : currentValue < rule.threshold;
    return { rule, breached, currentValue };
  });
}

// ── Auth denial counter ──────────────────────────────────────────────────────

/**
 * In-memory counter for authorization denials. The middleware records denials
 * here so the metrics route can report them. A process reset clears the count,
 * which is acceptable for the reference sandbox: denial trends are observed
 * over the lifetime of a running instance, not across restarts.
 */
export class AuthDenialCounter {
  private count = 0;
  private byReason = new Map<string, number>();

  increment(reason: string): void {
    this.count += 1;
    this.byReason.set(reason, (this.byReason.get(reason) ?? 0) + 1);
  }

  getSnapshot(): AuthDenialMetric {
    return {
      count: this.count,
      byReason: Object.fromEntries(this.byReason)
    };
  }

  reset(): void {
    this.count = 0;
    this.byReason.clear();
  }
}
