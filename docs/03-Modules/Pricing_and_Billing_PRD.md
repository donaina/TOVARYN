---
id: BOS-MOD-PBE-001
title: Pricing & Billing Engine Product Requirements Document
version: 1.0.0
status: Draft
owner: Product Management
category: Module
parent: TOVARYN Master PRD
module: Pricing & Billing
last_updated: 2026-09-21
---

# Pricing & Billing Engine Product Requirements Document

## 1. Purpose

The Pricing & Billing Engine provides governed configuration and calculation capabilities for TOVARYN-owned commercial pricing and BaaS partner billing use cases.

It shall not silently replace CBA-owned banking fees, interest, or core financial-product pricing.

The engine may support:

- Partner API pricing
- Subscription fees
- Usage fees
- Platform charges
- Service charges owned by TOVARYN
- Commercial invoicing calculations
- Pricing plans

---

# 2. Product Objectives

The engine shall:

1. Centralize TOVARYN-owned pricing rules.
2. Support partner pricing plans.
3. Support usage-based billing.
4. Support versioned prices.
5. Support effective dates.
6. Support discounts and overrides.
7. Produce traceable billing calculations.
8. Integrate with financial/accounting systems for posting or invoicing.
9. Avoid duplicating CBA-owned financial product logic.
10. Support billing reconciliation.

---

# 3. Ownership Boundary

Examples typically owned by the CBA or another authoritative financial engine:

- Deposit interest
- Loan interest
- Core transaction charges
- Ledger accounting
- Tax accounting where part of core financial processing

Examples that may be TOVARYN-owned:

- Partner subscription fee
- Per-API-call fee
- Platform service fee
- Premium support fee
- Connector usage fee

Ownership shall be explicitly documented per charge type.

---

# 4. Primary Personas

- Finance Officer
- Partner Manager
- Product Manager
- Billing Administrator
- Auditor
- Partner Administrator

---

# 5. Scope

## In Scope

- Pricing plans
- Price components
- Usage pricing
- Subscription pricing
- Discounts
- Effective dates
- Partner pricing
- Product/service pricing references
- Usage aggregation
- Billing periods
- Billing statements
- Invoice integration
- Billing adjustments
- Billing reconciliation
- Audit

## Out of Scope

- Core loan interest
- Deposit interest
- General ledger
- Full accounts-receivable ERP
- Tax-engine replacement
- Core banking fee engine replacement unless explicitly migrated

---

# 6. Pricing Plan

## BANKOS-PBE-101 — Plan

A pricing plan may contain:

- Plan ID
- Name
- Currency
- Status
- Effective date
- Expiry
- Price components
- Eligible partners/products

---

# 7. Price Components

## BANKOS-PBE-110 — Component

Supported components may include:

- Fixed fee
- Per-use fee
- Tiered usage
- Subscription
- Minimum commitment
- One-time setup fee

---

# 8. Usage Metering

## BANKOS-PBE-120 — Usage Record

Billable usage shall retain:

- Usage ID
- Partner
- Service/API
- Quantity
- Timestamp
- Pricing context
- Source reference

---

## BANKOS-PBE-121 — Duplicate Prevention

Usage ingestion shall protect against duplicate billing.

---

# 9. Pricing Versioning

## BANKOS-PBE-130 — Version

Pricing changes shall be versioned.

---

## BANKOS-PBE-131 — Effective Date

A pricing change shall have an explicit effective date.

Historical usage shall use the pricing version applicable to that usage unless contract rules state otherwise.

---

# 10. Discounts

## BANKOS-PBE-140 — Discount

Supported discounts may include:

- Percentage
- Fixed amount
- Volume-based
- Contract-specific

---

## BANKOS-PBE-141 — Discount Approval

Material manual discounts may require approval.

---

# 11. Overrides

## BANKOS-PBE-150 — Price Override

Authorized users may apply controlled overrides where contractually permitted.

Overrides shall be auditable.

---

# 12. Billing Period

## BANKOS-PBE-160 — Period

Billing periods may include:

- Monthly
- Weekly
- Custom contractual period

---

# 13. Billing Calculation

## BANKOS-PBE-170 — Calculation

Each calculated charge shall retain sufficient detail to explain:

- Usage
- Pricing version
- Quantity
- Rate
- Discount
- Final charge
- Currency

---

# 14. Billing Statement

## BANKOS-PBE-180 — Statement

The engine may generate a billing statement for review before financial invoicing.

---

# 15. Invoice Integration

## BANKOS-PBE-190 — External Accounting

Final invoice creation or financial posting may be delegated to an ERP, accounting platform, or other authoritative system.

TOVARYN shall preserve the resulting external reference.

---

# 16. Billing Adjustments

## BANKOS-PBE-200 — Adjustment

Billing corrections shall use controlled adjustments rather than silently rewriting historical billed usage.

---

# 17. Billing Reconciliation

## BANKOS-PBE-210 — Reconciliation

Billing records should reconcile against:

- Usage
- Pricing plan
- Invoice
- Payment/reference where available

---

# 18. Partner Portal

Partner users may view authorized:

- Pricing plan
- Usage
- Billing statements
- Invoice references

Commercial visibility is subject to contract and access policy.

---

# 19. Tax

Tax calculation shall only be performed if the institution has explicitly defined TOVARYN as authoritative for the applicable tax rule.

Otherwise, TOVARYN shall delegate tax treatment to the approved accounting/invoicing platform.

---

# 20. Multi-Currency

Pricing plans shall explicitly define currency.

Cross-currency billing shall identify the exchange-rate source and calculation basis where supported.

---

# 21. Audit

The engine shall audit:

- Pricing creation
- Price changes
- Discounts
- Overrides
- Billing runs
- Adjustments
- Manual usage changes
- Billing-period closure

---

# 22. Security

The module shall:

- Restrict pricing administration.
- Protect contract-specific pricing.
- Enforce partner isolation.
- Prevent unauthorized billing adjustment.
- Audit manual overrides.

---

# 23. Observability

Metrics may include:

- Billable usage ingestion
- Billing calculation failures
- Unpriced usage
- Billing adjustment rate
- Reconciliation breaks
- Billing-run duration

---

# 24. MVP Scope

Pricing & Billing MVP may include:

- Partner pricing plans
- Fixed and usage pricing
- Versioning
- Effective dates
- Usage ingestion
- Monthly billing
- Statements
- Invoice integration
- Adjustments
- Audit

Deferred:

- Advanced tax
- Revenue recognition
- Complex contract modeling
- AI pricing
- Dynamic pricing
- Full accounts receivable

---

# 25. Success Metrics

Candidate measures include:

- Unbilled usage rate
- Billing-error rate
- Manual adjustment rate
- Billing-close time
- Pricing discrepancy rate
- Partner billing dispute rate

---

# 26. Acceptance Criteria

Pricing & Billing is production-ready when:

1. TOVARYN-owned versus CBA-owned pricing boundaries are explicit.
2. Pricing is versioned.
3. Historical usage uses the correct applicable pricing version.
4. Duplicate billing is prevented.
5. Billing calculations are explainable.
6. Manual adjustments are controlled.
7. Partner isolation is enforced.
8. Financial invoice/posting references are preserved.
9. Billing reconciliation exists.
10. Operational runbooks and automated tests exist.
