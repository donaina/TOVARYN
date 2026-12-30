---
id: BOS-OPS-REL-001
title: Stage 4 Release Review
version: 2.2.0
status: Approved — synthetic reference use only
owner: Engineering Lead, SRE, Product & Security
category: Operations
parent: TOVARYN Operations Documentation
last_updated: 2026-12-13
---

# TOVARYN Stage 4 Release Review

## 1. Purpose

This is the reviewed release record for Gate G4 of the TOVARYN reference
release (B00–B33). It covers:
- evidence for each G4 criterion, taken on the deployed synthetic VPS;
- what remains open;
- an agent recommendation.

The owner recorded the go/no-go decision in section 11.

The release is for **synthetic reference use only**. It is not a production
release, does not authorize real customer data, and certifies no institution
for live banking.

## 2. Revision history

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-08 | Recorded GO in an agent run without a named reviewer. The evidence was in-process tests with faked services. |
| 1.0.1 | 2026-12-10 | Corrected (#124). G4 not met: no VPS run, no restore, no CBA write path, and the dev verifier was in the production entry point. |
| 2.0.0 | 2026-12-11 | Re-review on the deployed release, after the fixes listed in section 4. Recommendation recorded. Sign-off pending (#151). |
| 2.1.0 | 2026-12-13 | Worker authorization re-check fixed before sign-off (#153). |
| 2.2.0 | 2026-12-13 | Owner decision recorded: GO for synthetic reference use only, all four conditions accepted (Ayoola Aina, Owner). |

## 3. Release identity

| Field | Value |
|---|---|
| Gate | G4: synthetic reference release |
| Tickets | B00–B33, plus remediation issues #124–#150 |
| Source | `main` at `98e1900` (tree `d2f4350`). Deployed as `b44c3f2`, which has the same tree. |
| Manifest | `docs/00-Governance/RELEASE_MANIFEST.json` `0.14.0-draft`, test-enforced against the tracked tree |
| Environment | Oracle A1 VPS (ARM64), shared with other workloads, Compose project `tovaryn`, Caddy on loopback only (`ops/runbooks/vps-deploy.md`) |
| Data | Synthetic only: seeded synthetic clients and product (`scripts/seed-synthetic-fineract.mjs`), Keycloak synthetic users |
| CBA writes | Enabled on the synthetic VPS only, with the owner's go-ahead (#140). Worker `tovaryn-operation-execution-worker`, profile `cba-writes`. |

## 4. Gate G4 evidence

Gate wording (`15-Practical_Engineering_Backlog.md`, `16-IDE_Build_Handoff.md`
stage 4): *J1–J6 on synthetic VPS, independent restore, measured headroom,
reviewed release record. If the stack cannot fit, resize or split it before
release. A green local test is not evidence of a live deployment.*

Results re-run on the deployed release on 2026-12-11 unless noted.

| Criterion | Status | Evidence |
|---|---|---|
| J1–J6 on the VPS, with real CBA writes | **Met** | API level only: the runner calls the API, not the web pages (see section 6). `node scripts/ci/journeys-smoke.mjs --writes`: **56/56**. Without writes: 46/46. J2 created a client, J3 created a savings application (left pending, not activated), J4 changed a phone. Each was executed by the worker and read back. |
| Executed operations | **Met** | Across every run on the VPS, 21 operations: 7 client create, 7 savings application, 7 phone change. All `SUCCEEDED`; none `FAILED` or `UNKNOWN`; no duplicate client. Three ran after the #153 re-check was deployed (`8aca653`) and the last three on `6cb924f`, each in a `--writes` run that passed 56/56. |
| Access denial | **Met** | `scripts/ci/auth-smoke.sh` passed with real Keycloak tokens: anonymous, tampered token, missing permission, other tenant and wrong password are all refused. `scripts/ci/web-login-smoke.sh` passed: server-side sign-in. J6 covers audit permissions and cross-tenant refusal. |
| Independent restore | **Met** | Fresh backup `b30-20261211T204309Z` restored by `scripts/restore.sh` into an isolated `--network none` container in **10.50 s**. 25 tables and 1,464 rows matched the backup manifest; 10 external links passed integrity checks; 15 migrations. An earlier drill also ran off-host (about 12 s; #145). |
| Measured headroom | **Met for synthetic use, with a deviation** | See section 9. Memory fits. CPU is capped so TOVARYN cannot starve co-tenants (#149). The gate's "resize or split" was not done: resizing is blocked while the account is on the free tier, and the owner chose caps instead (2026-12-11). |
| Restart and failure | **Met** | Capacity run restarted Keycloak, Fineract and the API one at a time; each returned healthy and J1–J6 passed afterwards. UNKNOWN handling: B17 enquiry and resolution, fixed in #128 and tested on a real database (`npm run test:db` 272/272 at that time). |
| Health after the run | **Met** | All `tovaryn-*` containers healthy; `scripts/ci/smoke.sh` passed. |
| Reviewed release record | **Met** | This document. The owner recorded GO for synthetic use on 2026-12-13 (section 11). |

### Fixes since version 1.0.1

| Gap recorded on 2026-12-10 | Resolution |
|---|---|
| Approved requests never executed against the CBA | Approval-to-execution worker: operation rows, adapter call, external link, UNKNOWN path (#126, PR #127). Running on the VPS. |
| Dev token verifier in the production entry point | The API refuses to start without `TOVARYN_AUTH_MODE`, and refuses `dev` in production (#130). Keycloak realm (#135); web OIDC sign-in (#137). |
| B17 resolution broken on a real database | Fixed (#128, PR #129). |
| J1–J6 never ran on the VPS | Synthetic Fineract seed and journey runner (#140, PRs #142/#143). The writes run found and fixed customer search (`query` is ignored by the deployed core) and the web accounts page. |
| No restore recorded; old `restore.sh` would drop the live schema | Rewritten to restore into an isolated container; timed drill (#144, PR #145). |
| VPS headroom unmeasured | Measured (#146, PR #147); CPU caps (#148, PR #149). |
| Contracted savings product routes answered 404 | Implemented. A contract test now fails if any declared route is unmounted (#141, PR #150). |

### Test results (local only)

`npm run verify` (`npm ci`, lint, typecheck, test, build) on tree `d2f4350`:
**721/721 tests**, lint, typecheck and build pass. GitHub Actions has never run
for this repository because account minutes and billing are unavailable, so **no
result here is a CI pass**.

## 5. Operator runbooks

| Runbook | Covers |
|---|---|
| `ops/runbooks/vps-deploy.md` | Deploy and update, first-time setup, evidence, capacity, CPU caps, resize procedure |
| `ops/runbooks/backup-restore.md` | Encrypted backup, isolated restore drill, in-place restore procedure, limits |
| `ops/runbooks/operation-execution-worker.md` | CBA-write worker, enabling and disabling the profile, UNKNOWN handling |
| `ops/runbooks/notification-worker.md` | Sandbox notification dispatcher and status |
| `ops/runbooks/audit-retention.md` | Read-only retention eligibility (no deletion) |

No database, Fineract, Keycloak administration, container management or debug
port is published. Caddy listens on loopback only.

## 6. Open defects, limits and blocked items

None of these blocks synthetic reference use. Each must be resolved, or
explicitly accepted, before any institution pilot.

| Item | Status / note |
|---|---|
| **Web pages untested at sign-off** | Found on 2026-12-30, after the decision in section 11. J1–J6 ran through the API; only web sign-in was checked through the pages. The web app deployed at sign-off had these faults: the Cases page crashes, checkers cannot see what they are approving, every decision goes through the phone-change route, cases cannot be worked, and one institution id is hard-coded. Fixes: #161, #163, #165. Deployed to the VPS on 2026-12-30 as `6cb924f`: smoke, auth and web sign-in checks passed, and J1–J6 passed 46/46 through the API without CBA writes. The Cases list, a case and the approval queue were opened in a browser as `synthetic.maker`. The request page was not opened there: the session ended first. It was checked locally, and the live API returned its data for all three request types. A `--writes` run then passed 56/56: one client create, one savings application and one phone change were approved and `SUCCEEDED`, each in one attempt. |
| **Case assignee not checked** | The API accepts any assignee id without checking that the person exists, and there is no staff directory route, so the web page asks for a staff ID. |
| **No CI run** | GitHub Actions unavailable; every result is local or on the VPS. |
| **Host** | Single shared VPS with no spare CPU. TOVARYN is capped (Fineract 0.6, Keycloak 0.5, API 0.4 CPU, others ≤ 0.25). At 4 concurrent users p95 is 770 ms, and CBA reads about 1.1 s. A pilot needs a larger or dedicated host. |
| **Host reboot** | Several co-tenant containers have restart policy `no` and stay down after a reboot. They are outside TOVARYN, which does not touch them. |
| **Backup scope** | Only `db-tovaryn` is backed up. Keycloak and Fineract databases are vendor- or CBA-owned and not covered. |
| **Worker authorization re-check** | Fixed (#153). The worker re-checks the recorded approval: a distinct checker, both staff `ACTIVE` in the tenant, audited approval by that checker, and a matching operation type. If any check fails, nothing is sent. Limit: it cannot see the checker's current identity-provider roles or branch scope. Revocation works through `staff_user.status`, which has no admin route yet. |
| **Eligibility not re-checked on create** | The web form checks savings eligibility; the create route does not. The core still refuses an inactive client at execution, as a clean `FAILED`. |
| **Office/product rules** | The reference core has none, so every office is offered every product. Restricting needs a bank rule and a decision. |
| **Error codes** | A missing resource returns `BANKOS_ROUTE_NOT_FOUND`, the same code as an unknown route. |
| **B12.2b** | Audit retention deletion/archival: blocked on decision D15 (#34). |
| **B27b.2** | Business-event notification triggers: blocked on recipient/consent policy D16. |
| **B28b** | Full metrics, dashboards and alert routing: B28a snapshot only. |
| **Synthetic residue** | 139 `LOAD_PROBE` cases from the capacity run, journey-created clients and applications, and one pending probe client (id 8) in Fineract. All synthetic. |
| **Issue tracker** | Cleaned up on 2026-12-13: 13 issues for finished tickets closed with PR links (#77, #78, #80, #83, #85, #93, #101, #103, #105, #107, #109, #111, #146). #34 stays open: its deletion job is blocked on D15. |

## 7. Contract status

| Contract | Status |
|---|---|
| `schemas/openapi/mvp-read-and-status.openapi.json` | `0.10.0-draft`, deployed as `6cb924f`. Every declared operation is mounted (`tests/contract/route-coverage.test.mjs`). |
| CBA adapter boundary | Neutral `CbaAdapter` seam with capabilities `customer.search`, `customer.read`, `account.list`, `phone.change`, `client.create`, `savings.application.create`, `savings.product.read` and `reference.read`. Vendor names stay in `packages/adapter-fineract`. |
| Deployed-core semantics | Probed, not assumed: client search filters and savings products (`docs/11-Build-Packs/onboarding/r1/integrations.md`), plus B03 fixtures. |
| Writes | Idempotency keys, maker ≠ checker, expected-version locking. A timeout after a write is `UNKNOWN` and resolved by enquiry, never replayed. |

The CBA stays authoritative for client, account, product and financial records.
TOVARYN owns workflow, approval, request, case, audit and integration metadata.
There is no funds movement, posting, automatic activation, KYC approval or
compliance conclusion.

## 8. Audit evidence

- **Append-only audit (B12):** the database resists mutation, redaction happens at write time, and the query is authorized and bounded. There were 509 events on the VPS after the runs.
- **One transaction per state change:** each change writes the change itself, an audit event and an outbox event together (B13c).
- **Execution trail:** operations record external references. Before any CBA call, the worker re-checks the recorded approval against staff status and the audit trail (#153). A failed re-check is `FAILED` with an `authorization_*` type, and nothing is sent.
- **Logs:** they carry correlation and outcome metadata only, with no secrets or full sensitive fields. The capacity and journey scripts read secrets from the VPS `.env` and print none.

## 9. Capacity (#146, #148)

| | Uncapped (2 OCPU / 12 GB, shared) | Capped |
|---|---|---|
| Co-tenant CPU under TOVARYN load | Fell from about 162% to 78% | 106% (94% at idle); 120–150% at 4 users |
| TOVARYN CPU peak | 112% of one core | 84% |
| TOVARYN memory | 2.0 GB idle, 2.5 GB peak | 1.8–2.0 GB |
| Memory available (minimum) | ≥ 4.5 GB | ≥ 4.8 GB |
| Throughput at 1 / 2 / 4 users | 13.8 / 37.8 / 42.0 req/s | 10.7 / 27.2 / 19.7 req/s |
| p95 at 4 users | 352 ms | 770 ms |
| Errors | 0% | 0% |
| Fineract start | 276 s | 339 s |

Co-tenant idle load differed between the two runs, so the comparison within each
run is the evidence. Full tables: `ops/runbooks/vps-deploy.md` §Capacity and
§CPU caps.

## 10. Agent recommendation

**GO for synthetic reference use only**, on the conditions in section 11. Every
G4 criterion now has evidence from the deployed release. The one deviation is
capacity: the stack is capped on a shared host instead of resized or split.

This recommendation was prepared in an agent run. It is **not** a decision and
grants no approval.

## 11. Go/no-go decision (owner)

**Decision: GO for synthetic reference use only**, recorded by the owner on 2026-12-13.

Conditions (all four accepted as proposed):

1. Synthetic data only. No real customer or institution data, and no
   production deployment from this release.
2. Accept the capacity deviation: CPU caps on the shared VPS instead of a resize
   or split. Not valid for a pilot or sustained load.
3. Accept that no CI run exists. Local and VPS results only.
4. Before any pilot (B34+): a larger or dedicated host; resolution of section 6;
   institution approval of identity/KYC/AML, privacy/retention, notification,
   products and support; and independent security, architecture and operations
   review.

| Field | Value |
|---|---|
| Decision (GO / NO-GO) | GO, for synthetic reference use only |
| Conditions accepted or changed | All four accepted as proposed |
| Decided by (name, role) | Ayoola Aina, Owner |
| Date | 2026-12-13 |
| Recorded via | Owner's instruction in the agent session, recorded in the PR that closes #151 |

## 12. Acceptance criteria

The record is acceptable when:

1. Each G4 criterion cites evidence from the deployed release (section 4).
2. Deviations, defects and blocked items are listed (sections 6 and 9).
3. Contracts are versioned and every declared route is mounted (section 7).
4. Audit and restore evidence is recorded (sections 4 and 8).
5. Test results are stated as local or VPS, never as CI (section 4).
6. The manifest matches the tracked tree (`npm run manifest:release`).
7. The decision and sign-off are recorded by the owner, not by an agent run
   (section 11).
8. No production deployment, funds movement, KYC/compliance conclusion or real
   data is claimed.
