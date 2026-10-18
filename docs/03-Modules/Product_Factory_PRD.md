---
id: BOS-MOD-PROD-001
title: Product Factory Product Requirements Document
version: 1.0.0
status: Draft
owner: Product Management
category: Module
parent: TOVARYN Master PRD
module: Product Factory
last_updated: 2026-09-21
---

# Product Factory Product Requirements Document

## 1. Purpose

The Product Factory provides a governed capability for configuring, versioning, approving, and publishing banking product definitions and operational product behavior across TOVARYN.

It is intended to reduce unnecessary source-code changes for routine product setup.

The Product Factory does **not** automatically become the accounting engine for products whose financial behavior remains owned by the Core Banking Application.

---

# 2. Product Objectives

The Product Factory shall:

1. Provide reusable product-definition capabilities.
2. Support versioned product configuration.
3. Support configurable eligibility.
4. Support pricing and fee references.
5. Support workflow association.
6. Support channel availability.
7. Support partner availability.
8. Support controlled publication.
9. Preserve CBA ownership of financial product logic where applicable.
10. Reduce hardcoded product behavior across TOVARYN.

---

# 3. Core Principle

A TOVARYN product definition may describe operational behavior while the CBA remains authoritative for financial behavior.

Example:

```text
TOVARYN Product Definition
├── Display Name
├── Eligibility
├── Required Documents
├── Workflow
├── Channel Availability
├── Partner Availability
├── Fees Reference
└── CBA Product Mapping
```

The CBA may still own:

- Interest calculation
- Ledger mapping
- Accrual
- Loan amortization
- Deposit accounting
- Product balances
- Financial posting

---

# 4. Primary Personas

- Product Manager
- Product Administrator
- Operations Administrator
- Finance Officer
- Compliance Officer
- Channel Administrator
- Partner Manager
- Auditor

---

# 5. Scope

## In Scope

- Product catalog
- Product definitions
- Product versions
- Product lifecycle
- CBA mappings
- Eligibility rules
- Required documents
- Workflow association
- Channel availability
- Partner availability
- Fee and pricing references
- Product limits
- Configuration validation
- Publication
- Retirement
- Audit
- Simulation foundation

## Out of Scope

- Independent general ledger
- Independent interest engine unless separately delivered
- Full loan-engine replacement
- Core savings-accounting engine
- Autonomous pricing
- Product profitability engine
- Marketing campaign management

---

# 6. Product Catalog

## BANKOS-PROD-101 — Product Record

**Priority:** Critical

Each configured TOVARYN product shall have a unique product identifier.

A product record may contain:

- Product ID
- Name
- Product family
- Description
- Status
- Currency support
- CBA mapping
- Eligibility
- Channels
- Partners
- Required documents
- Workflow
- Pricing reference

---

## BANKOS-PROD-102 — Product Family

Supported product families may include:

- Savings
- Current account
- Loan
- Fixed deposit
- Wallet
- Card
- Payment service
- Partner service

Availability depends on institutional implementation.

---

# 7. Product Lifecycle

## BANKOS-PROD-110 — Lifecycle

A product shall have an explicit lifecycle.

Example:

```text
Draft
 ↓
Review
 ↓
Approved
 ↓
Active
 ↓
Suspended
 ↓
Retired
```

---

## BANKOS-PROD-111 — Draft Safety

Draft product definitions shall not become available to production customers or partners automatically.

---

# 8. Product Versioning

## BANKOS-PROD-120 — Version

**Priority:** Critical

Material product changes shall create a new version or otherwise preserve historical configuration.

---

## BANKOS-PROD-121 — Existing Customers

Publishing a new product version shall not silently modify existing customer financial contracts where those contracts are owned by the CBA.

---

# 9. Core Banking Mapping

## BANKOS-PROD-130 — CBA Product Mapping

A TOVARYN product may map to one or more CBA product identifiers.

---

## BANKOS-PROD-131 — Adapter Awareness

CBA mappings shall remain behind the appropriate integration/adaptor boundary rather than spreading vendor-specific IDs throughout TOVARYN business logic.

---

# 10. Eligibility

## BANKOS-PROD-140 — Eligibility Rules

Product eligibility may consider approved attributes such as:

- Customer type
- Age
- Segment
- Geography
- KYC status
- Existing product
- Partner
- Channel

---

## BANKOS-PROD-141 — Eligibility Outcome

Eligibility outcomes shall distinguish:

- Eligible
- Ineligible
- Requires Review
- Insufficient Information

---

# 11. Product Requirements

## BANKOS-PROD-150 — Required Documents

Products may reference required document sets from the ECM platform.

---

## BANKOS-PROD-151 — Required Workflow

A product may reference an onboarding or servicing workflow.

---

# 12. Channel Availability

## BANKOS-PROD-160 — Channel Enablement

Products may be exposed through selected channels.

Examples:

- Branch
- Mobile
- Internet
- USSD
- Agency
- Partner API

---

# 13. Partner Availability

## BANKOS-PROD-170 — Partner Entitlement

A product may be made available to selected BaaS partners.

Availability shall require explicit entitlement.

---

# 14. Pricing References

## BANKOS-PROD-180 — Pricing Configuration

The Product Factory may reference pricing definitions owned by the Pricing & Billing Engine or CBA.

---

## BANKOS-PROD-181 — Financial Authority

Where the CBA owns financial pricing behavior, TOVARYN shall not independently override the authoritative CBA rule without an approved integration design.

---

# 15. Product Limits

## BANKOS-PROD-190 — Limits

Products may reference supported limits such as:

- Transaction limits
- Balance limits
- Channel limits
- Partner limits

Actual financial enforcement may occur in the CBA or another authoritative service.

---

# 16. Configuration Validation

## BANKOS-PROD-200 — Validation

Product definitions shall be validated before publication.

Validation may include:

- Missing CBA mapping
- Invalid workflow
- Missing required documents
- Invalid pricing reference
- Unsupported channel
- Invalid eligibility rule
- Missing permissions

---

# 17. Product Approval

## BANKOS-PROD-210 — Approval

Sensitive product activation may require maker-checker.

Possible approvers may include:

- Product
- Finance
- Compliance
- Operations

depending on institutional policy.

---

# 18. Publication

## BANKOS-PROD-220 — Publish

Publishing a product shall make the approved version available only within its configured scope.

---

# 19. Suspension

## BANKOS-PROD-230 — Suspension

Authorized users shall be able to suspend new usage of a product where supported.

Suspension shall not silently terminate existing financial contracts.

---

# 20. Retirement

## BANKOS-PROD-240 — Retirement

Retired products shall remain historically identifiable.

---

# 21. Product Simulation

## BANKOS-PROD-250 — Simulation

**Priority:** Future

Authorized users may simulate:

- Eligibility
- Workflow routing
- Required documents
- Channel availability
- Partner availability

before publication.

Simulation shall not create live accounts or financial contracts.

---

# 22. Product Comparison

## BANKOS-PROD-260 — Comparison

Authorized administrators may compare product versions.

---

# 23. Product Search

Users shall be able to search products by:

- Name
- Family
- Status
- Channel
- Partner
- CBA mapping
- Currency

---

# 24. Audit

The Product Factory shall audit:

- Product creation
- Version changes
- Eligibility changes
- Workflow changes
- CBA mapping changes
- Pricing-reference changes
- Approval
- Publication
- Suspension
- Retirement

---

# 25. Security

The module shall:

- Restrict product administration.
- Apply approval to controlled changes where required.
- Protect CBA integration details.
- Prevent unauthorized publication.
- Preserve tenant/institution boundaries.

---

# 26. Observability

Metrics should include:

- Active products
- Draft products
- Failed validations
- Pending approvals
- Publication failures
- Product configuration changes

---

# 27. MVP Scope

Product Factory MVP may include:

- Product catalog
- Product versions
- CBA mapping
- Eligibility
- Required documents
- Workflow reference
- Channel availability
- Product lifecycle
- Validation
- Approval
- Audit

Deferred:

- Complex simulation
- Product profitability
- AI product design
- Dynamic pricing
- Marketplace distribution

---

# 28. Success Metrics

Candidate measures include:

- Time to configure new product
- Product configuration defect rate
- Number of code changes required for product setup
- Failed product activations
- Product launch lead time

---

# 29. Acceptance Criteria

Product Factory is production-ready when:

1. Product definitions are versioned.
2. CBA-owned financial behavior remains outside unauthorized TOVARYN control.
3. Product activation is governed.
4. Invalid product configuration cannot publish.
5. Channel and partner availability are explicit.
6. Historical product versions remain traceable.
7. Product changes are audited.
8. CBA mappings are controlled.
9. Product configuration is permission-aware.
10. Operational runbooks and automated tests exist.
