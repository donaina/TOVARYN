# Runbooks

Operational runbooks are added as services become real. See `docs/09-Implementation/14-Oracle_VPS_Deployment_Plan.md`. A passing scaffold check does not establish deployment readiness.

- [Notification worker](notification-worker.md) — B27b.1 sandbox dispatcher process; no production provider or business-event triggers.
- [Operation execution worker](operation-execution-worker.md) — issue #126: executes approved requests against the CBA adapter; UNKNOWN goes to operator resolution, never retried.
- [Case lists](case-lists.md) — issue #213: load and retire branches, teams, codes and case types; who sees which cases. The made-up set is loaded on the synthetic server.
- [Document scan worker](document-scan-worker.md) — issue #193: scans uploaded documents for viruses. Not deployed yet.
- [Reference VPS deployment](vps-deploy.md) — issue #133: layout, deploy/update steps and the 2026-12-11 evidence for the full Compose stack on the shared VPS.
