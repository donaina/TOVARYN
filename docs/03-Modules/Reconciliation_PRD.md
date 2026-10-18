---
id: BOS-MOD-REC-001
title: Reconciliation Platform Product Requirements Document
version: 1.0.0
status: Draft
owner: Product Management
category: Module
parent: TOVARYN Master PRD
module: Reconciliation
last_updated: 2026-09-18
---

# Reconciliation Platform Product Requirements Document

## 1. Purpose

The Reconciliation Platform provides a controlled environment for comparing records across TOVARYN, the Core Banking Application, payment networks, partners, settlement systems, and other approved sources.

Its purpose is to identify, investigate, classify, and resolve mismatches without obscuring the authoritative financial systems involved.

---

# 2. Product Objectives

The platform shall:

1. Automate high-volume reconciliation.
2. Identify mismatches quickly.
3. Reduce spreadsheet-based reconciliation.
4. Provide deterministic matching rules.
5. Support exception queues.
6. Preserve evidence.
7. Support controlled manual resolution.
8. Distinguish operational correction from financial adjustment.
9. Provide settlement visibility.
10. Support reconciliation reporting.

---

# 3. Primary Personas

- Finance Officer
- Reconciliation Officer
- Operations Officer
- Treasury Officer
- Team Lead
- Auditor
- Compliance Officer

---

# 4. Scope

## In Scope

- Reconciliation definitions
- Source ingestion
- Matching rules
- Automated matching
- Exception management
- Manual matching
- Unmatched items
- Break investigation
- Adjustment workflows
- Settlement views
- Reconciliation dashboards
- Evidence
- Reports
- Re-run
- Audit

## Out of Scope

- General ledger replacement
- Arbitrary financial posting
- Uncontrolled balance adjustment
- Payment switch replacement
- Core settlement-accounting engine

---

# 5. Reconciliation Definition

## BANKOS-REC-101 — Definition

**Priority:** Critical

Each reconciliation process shall have a governed definition.

A definition may include:

- Name
- Source A
- Source B
- Frequency
- Matching keys
- Tolerance
- Currency
- Date logic
- Exception rules
- Owner
- Status

---

## BANKOS-REC-102 — Versioning

Reconciliation definitions shall be versioned where material.

---

# 6. Data Sources

## BANKOS-REC-110 — Supported Sources

Potential sources may include:

- TOVARYN
- CBA
- Payment network
- Partner
- Card processor
- Settlement platform
- Bank statement
- File feed
- API feed

---

## BANKOS-REC-111 — Source Identification

Every ingested record shall retain source identity.

---

# 7. Ingestion

## BANKOS-REC-120 — Reconciliation Input

Input may arrive through:

- API
- Event
- File
- Scheduled pull
- Database integration where approved

---

## BANKOS-REC-121 — Ingestion Validation

Invalid input shall be rejected or quarantined rather than silently included in reconciliation.

---

# 8. Matching Rules

## BANKOS-REC-130 — Matching

**Priority:** Critical

Reconciliation shall support configurable matching criteria.

Possible fields:

- Transaction reference
- External reference
- Amount
- Currency
- Account
- Date
- Partner
- Channel

---

## BANKOS-REC-131 — Exact Match

The platform shall support deterministic exact matching.

---

## BANKOS-REC-132 — Tolerance Match

Where institutionally approved, matching may support tolerances such as:

- Time tolerance
- Amount tolerance
- Date window

Tolerance rules shall be explicit.

---

## BANKOS-REC-133 — Fuzzy Match

**Priority:** Future

Fuzzy or probabilistic matching may assist investigation but shall not silently close financially material exceptions without approved rules.

---

# 9. Reconciliation Outcome

## BANKOS-REC-140 — Status

Records may resolve to states such as:

- Matched
- Unmatched Source A
- Unmatched Source B
- Amount Mismatch
- Duplicate
- Pending
- Exception
- Resolved

---

# 10. Reconciliation Run

## BANKOS-REC-150 — Run

Every reconciliation execution shall have a unique run identifier.

A run shall record:

- Definition version
- Period
- Start time
- Completion time
- Input counts
- Match count
- Exception count
- Status

---

## BANKOS-REC-151 — Re-Run

Authorized users may re-run eligible reconciliation periods.

Re-run behavior shall preserve prior run history.

---

# 11. Exception Management

## BANKOS-REC-160 — Exception

**Priority:** Critical

Unmatched or inconsistent records shall enter an exception queue.

An exception shall include:

- Exception ID
- Reconciliation run
- Source records
- Classification
- Amount where relevant
- Currency
- Owner
- Status
- Investigation history

---

## BANKOS-REC-161 — Assignment

Exceptions may be assigned to:

- User
- Team
- Queue

---

## BANKOS-REC-162 — Severity

Severity may be calculated using configured criteria such as:

- Amount
- Age
- Product
- Risk
- Settlement deadline

---

# 12. Investigation

## BANKOS-REC-170 — Investigation Workspace

Users shall be able to compare source records side by side.

The workspace should expose:

- Source values
- Differences
- Related transaction
- Correlation IDs
- Settlement references
- Integration traces
- Historical actions

---

# 13. Manual Match

## BANKOS-REC-180 — Manual Match

**Priority:** High

Authorized users may manually match records where evidence justifies the relationship.

---

## BANKOS-REC-181 — Manual Match Controls

Manual match shall record:

- User
- Reason
- Timestamp
- Evidence

High-risk manual matches may require approval.

---

# 14. Adjustments

## BANKOS-REC-190 — Adjustment Request

Where an exception requires financial correction, the Reconciliation Platform shall initiate a controlled adjustment or reversal workflow rather than directly altering authoritative financial records.

---

## BANKOS-REC-191 — Financial Execution Boundary

Any financial posting shall occur through the authoritative CBA or approved financial system.

---

# 15. Duplicate Detection

## BANKOS-REC-200 — Duplicate Records

The platform shall identify candidate duplicate records where matching rules indicate multiple records may represent the same transaction.

Duplicate identification shall not automatically imply a financial reversal.

---

# 16. Aging

## BANKOS-REC-210 — Exception Aging

Open exceptions shall expose age.

---

## BANKOS-REC-211 — Aging Buckets

Configurable age buckets may support views such as:

- Same day
- 1–2 days
- 3–7 days
- 8–30 days
- Over 30 days

These are examples only.

---

# 17. SLA

## BANKOS-REC-220 — Resolution SLA

Reconciliation exceptions may have SLA based on:

- Type
- Amount
- Network
- Severity
- Settlement requirement

---

# 18. Settlement

## BANKOS-REC-230 — Settlement Position

Where required, reconciliation may aggregate settlement positions.

---

## BANKOS-REC-231 — Settlement Evidence

Settlement calculations shall retain traceability to underlying records.

---

## BANKOS-REC-232 — Authoritative Position

The platform shall identify whether a displayed settlement position is:

- Operational estimate
- Calculated position
- Confirmed external settlement
- CBA-derived position

---

# 19. Files

## BANKOS-REC-240 — File-Based Reconciliation

The platform shall support controlled file ingestion where industry or counterparties require files.

---

## BANKOS-REC-241 — File Integrity

Ingested files shall retain:

- File identity
- Source
- Receipt time
- Processing status
- Record count
- Integrity metadata where applicable

---

# 20. Period Close

## BANKOS-REC-250 — Reconciliation Period

A reconciliation process may use business periods such as:

- Intraday
- Daily
- Weekly
- Monthly

---

## BANKOS-REC-251 — Close

A period shall not be represented as fully reconciled if unresolved material exceptions remain unless policy explicitly permits qualified closure.

---

# 21. Reporting

Reports may include:

- Match rate
- Exception rate
- Outstanding value
- Exception aging
- Manual match volume
- Adjustment volume
- Reconciliation completion
- Source quality

---

# 22. Audit

The platform shall audit:

- Definition changes
- Reconciliation runs
- Manual matches
- Exception classification
- Resolution
- Adjustment initiation
- Re-runs
- Period close
- Evidence changes

---

# 23. Security

The module shall:

- Restrict sensitive financial records.
- Enforce separation of duties where required.
- Prevent direct manipulation of source records.
- Control manual matching.
- Protect settlement data.
- Audit financial-correction workflows.

---

# 24. Observability

Metrics should include:

- Ingestion success
- Reconciliation duration
- Match rate
- Exception rate
- Open exception value
- Aging
- Failed runs
- File-processing failures

---

# 25. MVP Scope

Reconciliation MVP shall include:

- Two-source reconciliation
- Exact matching
- Configurable matching keys
- Reconciliation runs
- Exception queue
- Manual match
- Investigation
- Aging
- Basic reports
- Audit

Deferred:

- Fuzzy matching
- Advanced settlement engine
- AI-assisted matching
- Multi-party reconciliation graph
- Complex netting

---

# 26. Success Metrics

Candidate measures include:

- Automated match rate
- Exception resolution time
- Outstanding unreconciled value
- Manual matching rate
- Reconciliation completion time
- Repeat exception rate

---

# 27. Acceptance Criteria

Reconciliation is production-ready when:

1. Source lineage is preserved.
2. Matching rules are deterministic and versioned.
3. Manual matches are controlled.
4. Financial adjustments use approved workflows.
5. Prior reconciliation runs remain historically available.
6. Unresolved material exceptions remain visible.
7. Settlement data identifies its authority level.
8. Sensitive financial data is protected.
9. Reconciliation jobs are observable.
10. Operational runbooks and automated tests exist.
