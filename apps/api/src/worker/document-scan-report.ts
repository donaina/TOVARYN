// What the scan worker writes to its log (W4.2). An alert is logged when it
// starts, again every 15 minutes while it lasts, and once when it ends. Lines
// hold ids, states and counts: never a title or a file name.

import type { Logger } from "../http/logging.js";
import type { ScanAlert, ScanBatchSummary } from "../persistence/document-scan.js";

const REPEAT_MS = 15 * 60_000;

export function createDocumentScanReport(logger: Logger, workerId: string, now: () => number = Date.now) {
  const raised = new Map<ScanAlert, number>();

  return (summary: ScanBatchSummary): void => {
    for (const finding of summary.findings) {
      const fields = {
        worker_id: workerId, tenant_id: finding.tenantId, document_version_id: finding.versionId,
        content_state: finding.contentState, found: finding.name
      };
      if (finding.contentState === "QUARANTINED") logger.error("document_alert", { alert: "malware_found", ...fields });
      else logger.warn("document_scan_refused", fields);
    }

    const measures = {
      waiting: summary.waiting,
      oldest_wait_seconds: Math.round(summary.oldestWaitMs / 1000),
      signatures_age_hours: summary.signaturesAgeMs === null ? null : Math.round(summary.signaturesAgeMs / 3_600_000)
    };
    for (const alert of summary.alerts) {
      const last = raised.get(alert);
      if (last !== undefined && now() - last < REPEAT_MS) continue;
      raised.set(alert, now());
      logger.error("document_alert", {
        worker_id: workerId, alert, ...measures, reasons: [...new Set(summary.problems.map((problem) => problem.reason))]
      });
    }
    for (const alert of [...raised.keys()].filter((name) => !summary.alerts.includes(name))) {
      // With nothing tried, silence is not proof that storage or a bad file recovered.
      const tried = summary.available + summary.quarantined + summary.refused > 0;
      if ((alert === "storage_failed" || alert === "file_not_opened") && summary.waiting > 0 && !tried) continue;
      raised.delete(alert);
      logger.info("document_alert_ended", { worker_id: workerId, alert });
    }

    for (const problem of summary.problems.filter((entry) => entry.versionId !== "")) {
      logger.warn("document_scan_retry", {
        worker_id: workerId, document_version_id: problem.versionId, attempt: problem.attempt, reason: problem.reason
      });
    }
    const { abandoned, available, quarantined, refused, retried, lost } = summary;
    if (abandoned + available + quarantined + refused + retried + lost > 0) {
      logger.info("document_scan_batch", { worker_id: workerId, abandoned, available, quarantined, refused, retried, lost, ...measures });
    }
  };
}
