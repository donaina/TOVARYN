// Notification worker loop (ticket B27b.1).
//
// The loop is deliberately small and deterministic at its boundaries:
//
//   start()  schedules the first tick
//   tick()   runs one batch, never two at once
//   stop()   stops scheduling and waits for the batch already in flight
//
// The caller supplies the batch function, clock, timer and logger. That keeps
// the process wiring testable without a database and without sleeping. The
// production batch is `dispatchNotificationBatch`, which claims only
// `notification.request.created` events and keeps the outbox's at-least-once
// contract.
//
// Failure policy: a failed batch is logged and the next tick is still scheduled.
// A worker that exits on a transient database error would stop draining every
// notification, which is worse than a bounded retry. The batch's own outbox
// attempt accounting is what eventually moves a poison event to the failure
// store; this loop does not invent a second retry count.

import type { Logger } from "../http/logging.js";
import type { NotificationDispatchSummary } from "../persistence/notification-dispatcher.js";

export interface NotificationWorkerTimer {
  set(_callback: () => void, _delayMs: number): unknown;
  clear(_handle: unknown): void;
}

export const systemNotificationWorkerTimer: NotificationWorkerTimer = {
  set: (callback, delayMs) => setTimeout(callback, delayMs),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
};

export interface NotificationWorkerLoopOptions {
  workerId: string;
  pollIntervalMs: number;
  runBatch: (_at: string) => Promise<NotificationDispatchSummary>;
  logger: Logger;
  now?: () => Date;
  timer?: NotificationWorkerTimer;
}

export interface NotificationWorkerHandle {
  /** Begin scheduling. Idempotent; a stopped handle does not restart. */
  start(): void;
  /** Run one batch. Concurrent callers share the same in-flight batch. */
  tick(): Promise<NotificationDispatchSummary | null>;
  /** Stop scheduling and wait for the in-flight batch, if any. */
  stop(): Promise<void>;
  readonly stopped: boolean;
  /** True when the most recent tick threw. A later successful tick clears it. */
  readonly lastTickFailed: boolean;
}

function errorMetadata(error: unknown): { error_name: string; error_code?: string } {
  const name = error instanceof Error && error.name !== "" ? error.name : "UnknownError";
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && /^[A-Za-z0-9_.:-]{1,64}$/.test(code)) {
    return { error_name: name, error_code: code };
  }
  return { error_name: name };
}

export function startNotificationWorkerLoop(
  options: NotificationWorkerLoopOptions
): NotificationWorkerHandle {
  if (!Number.isInteger(options.pollIntervalMs) || options.pollIntervalMs < 1) {
    throw new RangeError("pollIntervalMs must be a positive integer");
  }

  const now = options.now ?? (() => new Date());
  const timer = options.timer ?? systemNotificationWorkerTimer;

  let stopped = false;
  let started = false;
  let lastTickFailed = false;
  let timerHandle: unknown = null;
  let active: Promise<NotificationDispatchSummary | null> | null = null;

  function schedule(delayMs: number): void {
    if (stopped || !started) return;
    // A manual tick() while a poll is already scheduled must replace that
    // timer, not create a second one behind the first.
    if (timerHandle !== null) {
      timer.clear(timerHandle);
      timerHandle = null;
    }
    timerHandle = timer.set(() => {
      timerHandle = null;
      void tick();
    }, delayMs);
  }

  function tick(): Promise<NotificationDispatchSummary | null> {
    if (stopped) return Promise.resolve(null);
    if (active !== null) return active;

    const at = now().toISOString();
    const startedAt = Date.now();

    active = (async (): Promise<NotificationDispatchSummary | null> => {
      try {
        const summary = await options.runBatch(at);
        lastTickFailed = false;
        const durationMs = Date.now() - startedAt;

        // An idle poll is not a batch. Logging every empty poll at info level
        // turns a quiet worker into noise and hides the batches that matter.
        if (summary.claimed > 0 || summary.recovered > 0) {
          options.logger.info("notification_worker_batch", {
            worker_id: options.workerId,
            at,
            duration_ms: durationMs,
            claimed: summary.claimed,
            delivered: summary.delivered,
            retried: summary.retried,
            failed: summary.failed,
            recovered: summary.recovered,
            superseded: summary.superseded,
            expired: summary.expired,
            accepted: summary.accepted
          });
        }
        return summary;
      } catch (error) {
        lastTickFailed = true;
        // Do not log the message: a provider or database error can contain a
        // recipient, a connection string or a payload fragment. The name and a
        // bounded driver code are enough to triage, and the outbox row carries
        // the failure evidence.
        options.logger.error("notification_worker_tick_failed", {
          worker_id: options.workerId,
          at,
          duration_ms: Date.now() - startedAt,
          ...errorMetadata(error)
        });
        return null;
      } finally {
        active = null;
        schedule(options.pollIntervalMs);
      }
    })();

    return active;
  }

  return {
    start() {
      if (stopped || started) return;
      started = true;
      schedule(0);
    },
    tick,
    async stop() {
      if (stopped) {
        await active;
        return;
      }
      stopped = true;
      if (timerHandle !== null) {
        timer.clear(timerHandle);
        timerHandle = null;
      }
      await active;
    },
    get stopped() {
      return stopped;
    },
    get lastTickFailed() {
      return lastTickFailed;
    }
  };
}
