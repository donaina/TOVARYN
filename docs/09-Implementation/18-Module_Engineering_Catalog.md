---
id: BOS-IMPL-CATALOG-001
title: TOVARYN Module Engineering Catalog
version: 0.1.0
status: Draft
owner: Architecture and Engineering
category: Implementation
parent: TOVARYN Full Platform Build Program
last_updated: 2026-09-29
---

# Module engineering catalog

This catalog covers all **33 module PRDs**. Each row names a first useful implementation slice, records TOVARYN-owned data, proposes the contract surface an engineer must specify at R0, and names a distinctive control. These are **contract targets**, not implemented endpoints or permission to act on real bank data. For every row, produce the [module contract pack](19-Module_Contract_Pack.md), map to the linked PRD's requirement IDs and pass the [full build program](17-Full_Platform_Build_Program.md) gates. Generic read/list/create/update routes are not a substitute for resource-level authorization and state-transition design.

## Core platform and operations (W1–W3)

| Module PRD / earliest wave | First usable slice and TOVARYN-owned records | Contract surface to specify | Critical gate |
|---|---|---|---|
| [Identity & Access Management](../03-Modules/Identity_and_Access_Management_PRD.md) W1 | Staff and service principals, role bindings, scoped entitlements, access reviews; identity provider owns credentials | Identity claim mapping; permissions/roles queries and grant/revoke commands; privilege-change event | Deny by default, issuer/audience/signature, MFA for admins, separation of duties and revocation tests |
| [Platform Administration](../03-Modules/Platform_Administration_PRD.md) W1 | Institution profiles, branch and feature configurations, versioned policy releases | Config draft/validate/approve/activate/rollback; effective policy query; config-change event | Dual control for sensitive activation, tenant isolation and deterministic effective-version replay |
| [Audit & Compliance](../03-Modules/Audit_and_Compliance_PRD.md) W1 | Append-only audit records, export jobs and access logs; no mutation of source facts | Audit ingest/query/export and integrity verification; audit-export event | Tamper evidence, scope/retention, privileged export logging and independent reconstruction |
| [Notification Platform](../03-Modules/Notification_Platform_PRD.md) W1 | Templates, preferences, dispatch attempts and delivery status | Template versioning; enqueue/status; provider callback and delivery event | Consent/channel policy, redaction, deduplication and no premature success notice on `UNKNOWN` |
| [Observability & Monitoring](../03-Modules/Observability_and_Monitoring_PRD.md) W1 | Service inventory, alert rules, incident links and telemetry configuration | Health/metrics/traces, alert acknowledgment and dependency-state event | Redaction, bounded cardinality, alert routing and recovery visibility |
| [Enterprise Security](../03-Modules/Enterprise_Security_PRD.md) W1 onward | Security policy, key/secret references, findings and exception approvals; secret bytes stay in approved store | Policy evaluation, findings lifecycle, security incident and exception event | Threat model, least privilege, credential rotation, vulnerability triage and no secret leakage |
| [Enterprise Integration Hub](../03-Modules/Enterprise_Integration_Hub_PRD.md) W1 minimum/W3 full | Connector registrations, mappings, external links, operation outcomes and delivery evidence | Canonical customer/account/operation contracts; connector configure/test; adapter outcome event | Version-specific provider contract, idempotency, tenant routing, timeout/unknown enquiry and second-adapter conformance |
| [Operations Portal](../03-Modules/Operations_Portal_PRD.md) W2 | Requests, queue views, assignments, comments and operational status | Request submit/query/cancel where safe; queue/assignment; outcome events | Scoped work queue, no UI-only authorization, conflicting transitions and source-attributed status |
| [Workflow & Approvals](../03-Modules/Workflow_and_Approvals_PRD.md) W2 | Definition versions, instances, tasks, decisions and escalation timers | Start/claim/approve/reject/escalate; workflow state/decision events | Maker-checker separation, concurrent checker race, delegation policy and immutable decision trail |
| [CRM & Customer 360](../03-Modules/CRM_and_Customer_360_PRD.md) W2 read/W5 full | Customer link index, interactions, notes, leads and relationship ownership; CBA owns balances/accounts | Search/profile/timeline/notes/lead commands; customer-link and interaction events | Object/branch access, stale/source labeling, search masking and deletion/retention propagation |
| [Case & Complaint Management](../03-Modules/Case_and_Complaint_Management_PRD.md) W2 basic/W5 full | Cases, complaint categories, assignments, SLA clocks, decisions and evidence refs | Open/assign/comment/escalate/resolve; case-status event | SLA pauses, sensitive notes, complaint audit and no case closure that overwrites unresolved CBA outcome |
| [Reporting & Analytics](../03-Modules/Reporting_and_Analytics_PRD.md) W2 basic/W8 full | Metric definitions, report definitions, schedules and generated artifacts | Report run/query/export; metric definition version; report-ready event | Metric/source reconciliation, row-level scope, export limits and freshness labeling |

## Document, partner and financial operations (W4–W8)

| Module PRD / earliest wave | First usable slice and TOVARYN-owned records | Contract surface to specify | Critical gate |
|---|---|---|---|
| [Enterprise Document Management](../03-Modules/Enterprise_Document_Management_PRD.md) W4 | Document metadata, versions, ACLs, retention/hold; approved object store owns bytes | Upload-intent/finalize, version, access, hold and deletion APIs; document-state event | Malware scan, content/type limits, encryption, signed URL scope, hold vs deletion, clean restore; resolve ADR-0009 |
| [Enterprise Search](../03-Modules/Enterprise_Search_PRD.md) W4 | Index definitions, cursors and indexing status; source domains own original records | Scoped query/index/delete/rebuild; indexing-lag event | No cross-tenant or deleted-record leakage, permission recheck at retrieval, lag and rebuild evidence; resolve ADR-0010 |
| [Banking-as-a-Service](../03-Modules/Banking_as_a_Service_PRD.md) W6 | Partner accounts, contracts, entitlements, subscriptions and usage | Partner provision/suspend, scoped API grants, webhook subscribe/replay; partner event | Cross-partner denial, credential expiry/rotation, rate limit, signed callbacks and contractual products |
| [Developer Platform](../03-Modules/Developer_Platform_PRD.md) W6 | API products, client registrations, documentation versions and sandbox subscriptions | App registration, sandbox keys, test calls, API catalog/version events | No production key in sandbox, quotas, deprecated-version migration and abuse monitoring |
| [Pricing & Billing](../03-Modules/Pricing_and_Billing_PRD.md) W6 | Price plans, usage records, invoice calculations and disputes; actual settlement remains bank-owned | Price draft/approve, usage ingest, invoice preview/finalize; billing event | Metering deduplication, decimal/currency rules, invoice reconciliation, approval and correction trail |
| [Reconciliation](../03-Modules/Reconciliation_PRD.md) W7 | Source snapshots, rule versions, match runs, breaks, investigations and adjustment requests | Source ingest, rule activate, run/re-run, break assign/resolve; break event | Provenance, deterministic rerun, totals, tolerances, no silent drop; adjustments use separate approved posting contract |
| [Enterprise Data Platform](../03-Modules/Enterprise_Data_Platform_PRD.md) W8 | Dataset registry, lineage, pipeline checkpoints and quality findings; source systems remain authoritative | Dataset register/query, pipeline run/status, lineage and quality event | Classification, access scope, freshness, deletion propagation, source-total reconciliation and backfill repeatability |
| [Bank Command Center](../03-Modules/Bank_Command_Center_PRD.md) W8 | Dashboard definitions, incidents, executive annotations and action links | Aggregated posture query, drilldown, alert acknowledge; incident event | Metric provenance, freshness and least-privilege executive drilldown |

## Channels and controlled financial services (W9–W12)

| Module PRD / earliest wave | First usable slice and TOVARYN-owned records | Contract surface to specify | Critical gate |
|---|---|---|---|
| [Digital Channels](../03-Modules/Digital_Channels_PRD.md) W9 | Channel registrations, sessions, devices, limits and orchestration requests; CBA/payment system owns posting | Session/device/limit APIs, transaction intent/status, channel event | Strong customer auth, replay and device recovery, fraud/limit checks, posting finality and dispute trace |
| [Digital Identity](../03-Modules/Digital_Identity_PRD.md) W9 | Verification cases, consent references, provider evidence and assurance status | Start/complete/review verification, consent query/revoke; verification event | Approved provider, privacy, impersonation/liveness risk, human review and institution KYC policy |
| [Card Services](../03-Modules/Card_Services_PRD.md) W10 | Card token references, service requests, controls and disputes; processor owns PAN and authorization | Issue/activate/freeze/replace request and status via processor adapter; card-state event | PCI scope assessment, tokenization, no PAN in TOVARYN logs, dual control and processor reconciliation |
| [Treasury Operations](../03-Modules/Treasury_Operations_PRD.md) W11 | Position snapshots, obligations, counterparties, limits and approval requests; treasury/ledger systems own funds | Position/obligation enquiry, instruction draft/approve/status; treasury event | Source totals, cut-off/calendar, dual authorization, concentration/limit checks and unknown settlement outcome |
| [Risk & Financial Crime](../03-Modules/Risk_and_Financial_Crime_PRD.md) W12 | Alert/rule versions, investigations, decisions, watchlist matches and dispositions | Rule activate, screen, alert assign/close, case referral; risk event | False-positive governance, sensitive access, explainability, screening source/version and mandatory escalation policy |

## AI, configurable products and ecosystem (W13–W15)

| Module PRD / earliest wave | First usable slice and TOVARYN-owned records | Contract surface to specify | Critical gate |
|---|---|---|---|
| [AI Banking Platform](../03-Modules/AI_Banking_Platform_PRD.md) W13 | Prompt/model registry, retrieval indexes, evaluations, citations and human approval records | Authorized answer, feedback, evaluation, proposed-action review; AI event | Resolve ADR-0012, prompt injection, data exfiltration, source attribution, model drift, no autonomous bank write |
| [Product Factory](../03-Modules/Product_Factory_PRD.md) W14 | Product templates, versioned eligibility/fees/channels and activation approvals; CBA owns accounting | Draft/simulate/approve/publish, effective product query; product-change event | Simulation, effective dates, rollback, CBA mapping and no unapproved financial calculation |
| [Marketplace](../03-Modules/Marketplace_PRD.md) W15 | Extension catalog, publisher identity, manifests, versions, installations and approvals | Publish/review/install/revoke extension; lifecycle event | Signed artifacts, sandbox permissions, tenant isolation, rollback and supply-chain review |
| [White-Label Platform](../03-Modules/White_Label_Platform_PRD.md) W15 | Tenant themes, content, channel branding and versions | Theme draft/preview/activate/rollback; theme event | Asset safety, domain/TLS ownership, accessibility, tenant isolation and cache invalidation |
| [Testing Platform](../03-Modules/Testing_Platform_PRD.md) W15, foundation from W0 | Synthetic datasets, test runs, contract fixtures and evidence manifests | Scenario register/run/report; test-result event | No production data in fixtures, deterministic reset, fault injection and traceable coverage |
| [Enterprise Scheduler](../03-Modules/Enterprise_Scheduler_PRD.md) W15, simple jobs earlier | Job definitions, schedules, leases, execution attempts and calendars | Define/pause/run/status; job outcome event | Single execution ownership, timezone/business-date, catch-up policy, idempotency and restart recovery |
| [DevOps Platform](../03-Modules/DevOps_Platform_PRD.md) W15, CI from W0 | Build/release records, environments, deployment approvals and artifact inventory | Build attest/promote/deploy/rollback status; release event | Signed/immutable artifacts, segregation of deployment duty, migration compatibility and supply-chain checks |
| [Business Continuity](../03-Modules/Business_Continuity_PRD.md) W15, backups from W1 | Recovery plans, dependencies, exercise records and failover decisions | Plan version, exercise/run record, recovery status event | Named RPO/RTO, off-host restore proof, failover data consistency and annual/periodic exercise policy |

## Mandatory per-module acceptance matrix

For every module, trace each selected PRD requirement to at least one contract operation/event, data owner, permission, UI or machine consumer, positive test, negative test and operational signal. A module with an external side effect additionally documents external reference, idempotency, timeout, `UNKNOWN`, enquiry and reconciliation. The exact fields, endpoints, event schemas, UI layouts and bank policy values belong in its reviewed contract pack. Do not infer them from this summary table.

## Coverage check

The rows above cover the 33 `*_PRD.md` files under `docs/03-Modules/`. The [full build program](17-Full_Platform_Build_Program.md) assigns each to a wave and a release gate. Future modules must add a row and a contract pack before entering the build queue.
