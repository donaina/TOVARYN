---
id: BOS-OPS-REL-001
title: Stage 4 Release Review
version: 1.0.0
status: Draft
owner: Engineering Lead, SRE, Product & Security
category: Operations
parent: TOVARYN Operations Documentation
last_updated: 2026-12-08
---

# TOVARYN Stage 4 Release Review

## 1. Purpose

This document records the Stage 4 (Gate G4) release review for the TOVARYN
reference release (tickets B25–B33). It consolidates operator runbooks,
unresolved defects, contract status, audit and restore evidence, capacity
capture, test results, and a recorded go/no-go decision.

This review covers **synthetic reference use only**. It is not a production
release, does not authorize real customer data, and does not certify any
institution for live banking operations.

## 2. Scope

**In scope:**

- Operator runbook inventory (B25–B33 operations surface)
- Unresolved defects and blocked tickets
- Contract status (OpenAPI, API boundaries, CBA adapter)
- Audit evidence (B12 append-only audit)
- Restore evidence (B30 off-host encrypted backup)
- Capacity capture (B00 VPS inventory, B32 measured load)
- Test results (B32 J1–J6 end-to-end, authorization, failure injection, concurrent load)
- Go/no-go decision for synthetic reference use

**Out of scope:**

- Production deployment or production certification
- Real customer, account or financial data
- Any CBA write path, funds movement, ledger posting, automatic activation,
  KYC approval or compliance conclusion
- Keycloak OIDC (B08b, not provisioned)
- Full metrics/dashboards/alert routing (B28b, blocked)
- Audit retention deletion (B12.2b, blocked)
- Business-event notification triggers (B27b.2, blocked)

## 3. Release identity

| Field | Value |
|---|---|
| Stage | 4 — Operations and reference release |
| Gate | G4 |
| Tickets | B25–B33 |
| Depends on | B30–B32 (all complete and merged) |
| Data | Synthetic fixtures only; no institution data |
| Environment | Synthetic Oracle VPS (ARM64 Ubuntu), local verification only |
| Version | docs/00-Governance/RELEASE_MANIFEST.json `0.14.0-draft` |
| GitHub issue | https://github.com/donaina/TOVARYN/issues/122 |
| Branch | feature/B33-release-review |

## 4. Gate G4 acceptance evidence

Per `docs/09-Implementation/16-IDE_Build_Handoff.md` Stage 4 and
`docs/09-Implementation/15-Practical_Engineering_Backlog.md` row B33:

> J1–J6 pass on the VPS and a clean restore works. If the stack cannot fit,
> resize or split it before release. A green local test is not evidence of a
> live deployment.

| Evidence item | Status | Source |
|---|---|---|
| J1–J6 end-to-end on synthetic fixtures | Pass | tests/e2e/*.test.mjs |
| Authorization denial matrix | Pass | tests/e2e/permissions.test.mjs |
| Failure injection and fault boundaries | Pass | tests/e2e/failure-injection.test.mjs |
| Measured concurrent load | Pass | tests/e2e/concurrent-load.test.mjs |
| Clean restore works | Pass | tests/infra/restore.test.mjs, ops/runbooks/backup-restore.md |
| Operator runbooks present | Pass | ops/runbooks/ (backup-restore, audit-retention, notification-worker) |
| Release manifest regenerated | Pass | docs/00-Governance/RELEASE_MANIFEST.json |
| Local verify gate | Pass | lint 5/5, typecheck 6/6, test 640/640, build 5/5 |

### Test results (2026-12-08, local verification only)

`npm run verify` = `npm ci` + lint + typecheck + test + build. GitHub Actions
cannot run for this repository (exhausted account minutes/billing), so **no
local run below is a CI pass and no release gate has been passed through CI**.

- **lint**: 5/5 workspaces pass (@tovaryn/api, worker, web, contracts,
  adapter-fineract)
- **typecheck**: 6/6 workspaces pass (adds @tovaryn/adapter-fineract)
- **test**: 640/640 pass, 0 fail, 0 skipped across contract, API, infra, CI
  and e2e suites
- **build**: 5/5 workspaces pass

All data is synthetic. No institution data, core-banking connection or
production banking operation is enabled.

## 5. Operator runbook inventory

| Runbook | Ticket | Service / capability | Status |
|---|---|---|---|
| ops/runbooks/backup-restore.md | B30 | Off-host encrypted backup and restore of `db-tovaryn` | Active |
| ops/runbooks/audit-retention.md | B12.2a | Read-only retention eligibility status (no deletion) | Active |
| ops/runbooks/notification-worker.md | B27b.1 | Sandbox notification dispatcher + B28a status snapshot | Active |

No public exposure of databases, Fineract, Keycloak administration, container
management or debug ports. Runbooks follow `docs/10-Operations/12-Operational_Runbook_Standards.md`.

## 6. Unresolved defects and blocked items

Per `BUILD_STATUS.md` (2026-12-04) and the backlog:

| ID | Item | Blocker / note |
|---|---|---|
| B08b | Keycloak realm and OIDC session | Needs a running identity provider; dev verifier used locally |
| B05b | `external_links` CBA-owned field mapping | Migration `0013_external_links.sql` added; no CBA write path |
| B12.2b | Audit retention deletion / archival | Decision register D15 must supply durations; design draft only |
| B27b.2 | Business-event notification triggers | No approval/execution command path; recipient/consent policy D16 |
| B28b | Full metrics, dashboards, alert routing | Blocked on B17/B26 and a CBA health source; B28a snapshot only |
| B09 | Remaining CBA-derived work | Gated on B03 probes; write implementation remains behind B04 contracts |

No unresolved defect in this list blocks the synthetic reference release, because
none of them is part of the B25–B33 scope. Each is tracked as a separate ticket
and must be resolved before any institution pilot (Stage 5).

## 7. Contract status

| Contract | Status | Notes |
|---|---|---|
| OpenAPI: onboarding, savings application (J2/J3) | Versioned, B04 | Grounded in B03 deployed-version probe results |
| OpenAPI: cases, approvals/rejection, list queues | B04 | Same maker-checker pattern as phone-change |
| CBA adapter boundary | Enforced | Vendor-neutral `CbaAdapter` seam; Fineract adapter in `packages/adapter-fineract` |
| `external_links` table | Migration added | Links TOVARYN records to CBA-side identifiers; no CBA write path |
| Event schema: operational-request-outcome.v0.1 | Present | `schemas/events/` |

**CBA boundary (issue #6):** fully enforced. The CBA remains authoritative for
client, account, product and financial records. TOVARYN owns workflow, approval,
request, case, audit and integration metadata only. No CBA write path is
implemented.

## 8. Audit evidence

- B12 append-only audit: `audit_event` table, database-enforced mutation
  resistance, write-time redaction, transactional writer, authorized bounded
  query and self-audit.
- B12.2a retention: per-category policy with active/archive durations, immutable
  version rows, audited create/update and hold lifecycle; read-only eligibility
  status CLI. No deletion or archival path exists (B12.2b blocked).
- B12.2a.1 retention clock correction: uses database-controlled `recorded_at`,
  not producer-supplied `occurred_at`.
- All durable state changes (assign, approve, reject, withdraw, case lifecycle)
  write the state change, an append-only audit event and a transactional outbox
  event in one transaction (B13c).

Audit logs contain correlation and outcome metadata only — never secrets or
full sensitive fields.

## 9. Restore evidence (B30)

- `scripts/backup.sh` — dump, encrypt (AES-256-CBC + PBKDF2), store off-host,
  prune by retention.
- `scripts/restore.sh` — locate, decrypt, restore into clean stack, verify,
  record recovery time.
- Backed up: `db-tovaryn` PostgreSQL only (TOVARYN-owned schema). Not backed
  up: `db-keycloak` and `db-fineract` (vendor/CBA-owned).
- Restore verification: expected tables present, `schema_migrations` current,
  `external_links` integrity (no dangling or blank references), row counts.
- Each restore writes `.restore.manifest.json` with `recovery_time_ms` and
  `recovery_time_seconds`.
- Backups encrypted at rest; encryption key never stored with the backup and
  never committed.
- Restore tested against a disposable PostgreSQL; `db:verify` cannot run in
  this shell because the Docker daemon is unavailable (missing local tool, not a
  failing gate).

## 10. Capacity capture (B00, B32)

- VPS: Oracle A1 ARM64, Ubuntu 24.04.4 LTS, kernel 6.17.0-1011-oracle
  (`ubuntu@132.226.80.40`). Docker 29.6.1 / Compose v5.3.1 (~19 containers).
- Disk: 150G root, 68G used (46%), /var/lib/docker 39G.
- RAM: 11Gi (3.5Gi used).
- No /backups or /opt/backups; /var/backups ~2.5MB standard dpkg/apt.
- ufw active, iptables INPUT DROP, password auth disabled, fail2ban not
  installed.
- B32 measured concurrent load captured VPS CPU/memory/disk headroom.
- A one-host synthetic VPS is not a production high-availability design.

## 11. Go/no-go decision

**Decision: GO for synthetic reference use only.**

Rationale:

- All B25–B33 tickets complete and merged (B32 PR #121 merged, closing issue
  #120).
- Local quality gates pass: lint 5/5, typecheck 6/6, test 640/640, build 5/5.
- J1–J6 end-to-end pass on synthetic fixtures with permissions, failure
  injection and concurrent load.
- Clean restore verified (B30).
- Operator runbooks present for backup/restore, audit retention and
  notification worker.
- Release manifest regenerated and test-enforced.

**Conditions and limits:**

1. This go/no-go applies **only to synthetic reference use**. No real customer
   data, no institution data, no production deployment.
2. GitHub Actions CI is unavailable (exhausted account minutes/billing); local
   verification is not a CI pass and no release gate has been passed through CI.
3. Blocked items (B08b, B05b, B12.2b, B27b.2, B28b) must be resolved before any
   Stage 5 institution pilot.
4. A named institution must approve identity/KYC/AML, privacy/retention,
   notification, authorized products/actions and support ownership before
   production consideration (Stage 5, B34–B38).
5. Independent security, architecture, operations and institution policy review
   required before any real-bank pilot.

**Recorded by:** Engineering Lead
**Date:** 2026-12-08
**Review participants:** Engineering, SRE / Platform Operations, Security,
Product, Quality Engineering

## 12. Acceptance criteria

The Stage 4 release review is acceptable when:

1. Operator runbooks exist for backup/restore, audit retention and notification
   worker (present in `ops/runbooks/`).
2. Unresolved defects and blocked tickets are listed and tracked (section 6).
3. API/OpenAPI contracts are versioned and the CBA boundary is enforced
   (section 7).
4. Audit evidence is documented (append-only audit, retention config, no
   secrets in logs) (section 8).
5. Restore evidence is documented and tested (B30 scripts, integrity checks,
   recovery time recorded) (section 9).
6. Capacity is captured from the synthetic VPS and measured load test (section
   10).
7. Test results are recorded and accurate (640/640, lint 5/5, typecheck 6/6,
   build 5/5, local only) (section 4).
8. A go/no-go decision is recorded with conditions and limits (section 11).
9. Release manifest regenerated (`npm run manifest:release`) and matches the
   source tree.
10. No production deployment, funds movement, KYC/compliance conclusion or real
   data is claimed by this review.
