---
id: BOS-MOD-CARD-001
title: Card Services Product Requirements Document
version: 1.0.0
status: Draft
owner: Product Management
category: Module
parent: TOVARYN Master PRD
module: Card Services
last_updated: 2026-09-18
---

# Card Services Product Requirements Document

## 1. Purpose

The Card Services module provides operational card-management capabilities for staff, digital channels, and approved partner services.

It shall orchestrate supported card lifecycle operations while integrating with the institution's:

- Card processor
- Core Banking Application
- Card-management system
- Payment network
- Fraud systems
- Identity systems

where applicable.

TOVARYN shall not independently assume ownership of card-processing or card-ledger functions unless explicitly designated.

---

# 2. Product Objectives

The module shall:

1. Provide a unified card operational view.
2. Support common card lifecycle actions.
3. Reduce dependence on processor-specific administrative portals.
4. Standardize card servicing.
5. Integrate card controls with digital channels.
6. Support safe approval workflows.
7. Maintain operational audit.
8. Provide card support tools.
9. Support physical and virtual cards.
10. Isolate processor-specific integration behind approved adapters.

---

# 3. Primary Personas

- Customer Service Officer
- Card Operations Officer
- Operations Officer
- Digital Support Officer
- Security/Fraud Officer
- Customer

---

# 4. Scope

## In Scope

- Card enquiry
- Card lifecycle
- Activation
- Freeze/unfreeze
- Hotlist/block
- Replacement
- Renewal support
- Virtual cards
- PIN servicing orchestration
- Card limits
- Card controls
- Channel controls
- Card delivery tracking
- Card servicing requests
- Card disputes foundation
- Card analytics
- Audit

## Out of Scope

- Card-network authorization switch
- Card settlement engine
- Card personalization facility implementation
- Processor implementation
- Scheme certification itself
- Autonomous fraud decision engine

---

# 5. Card Identity

## BANKOS-CARD-101 — Card Reference

Every TOVARYN card record shall preserve the relevant processor or authoritative card identifier.

---

## BANKOS-CARD-102 — Sensitive Card Data

TOVARYN shall minimize storage and display of sensitive card data.

Full PAN, PIN, CVV, and equivalent highly sensitive values shall not be unnecessarily stored or exposed.

---

# 6. Card View

## BANKOS-CARD-110 — Customer Card View

Authorized users shall be able to view supported card information.

Possible fields:

- Masked PAN
- Card type
- Status
- Product
- Linked account
- Expiry
- Physical/virtual
- Processor
- Delivery status
- Controls
- Limits

---

## BANKOS-CARD-111 — Processor Authority

Card state sourced from the processor shall be clearly identified as externally authoritative where applicable.

---

# 7. Card Lifecycle

## BANKOS-CARD-120 — Lifecycle Status

Possible card states may include:

- Requested
- Produced
- Dispatched
- Active
- Temporarily Frozen
- Blocked
- Expired
- Replaced
- Closed

The actual state model depends on processor capability.

---

# 8. Card Request

## BANKOS-CARD-130 — Card Issuance Request

Authorized staff or eligible customer channels may initiate supported card requests.

---

## BANKOS-CARD-131 — Issuance Workflow

Card issuance may require:

- Eligibility validation
- Customer authentication
- Product selection
- Fee confirmation
- Approval
- Processor submission

---

# 9. Activation

## BANKOS-CARD-140 — Activation

Supported cards may be activated through approved channels.

---

## BANKOS-CARD-141 — Activation Security

Activation shall require appropriate customer authentication and eligibility validation.

---

# 10. Freeze / Unfreeze

## BANKOS-CARD-150 — Temporary Freeze

**Priority:** Critical

Eligible cards may be temporarily frozen.

---

## BANKOS-CARD-151 — Unfreeze

Authorized users or channels may restore an eligible temporarily frozen card.

---

## BANKOS-CARD-152 — Final Block Distinction

Temporary freeze and irreversible or security block states shall remain distinguishable.

---

# 11. Hotlisting / Blocking

## BANKOS-CARD-160 — Block

Authorized processes may block cards for reasons such as:

- Lost
- Stolen
- Suspected compromise
- Fraud
- Customer request

---

## BANKOS-CARD-161 — Block Reason

Blocking shall record reason and source.

---

# 12. Replacement

## BANKOS-CARD-170 — Replacement Request

Replacement may be initiated for:

- Lost card
- Stolen card
- Damaged card
- Expiry
- Compromise

---

## BANKOS-CARD-171 — Replacement Linkage

A replacement card should retain relationship to the prior card where processor capabilities permit.

---

# 13. Virtual Cards

## BANKOS-CARD-180 — Virtual Card

Where supported, eligible customers may request virtual cards.

---

## BANKOS-CARD-181 — Virtual Card Controls

Virtual cards may support controls such as:

- Limit
- Merchant category
- Channel
- Expiry
- Freeze

depending on processor capability.

---

# 14. PIN Services

## BANKOS-CARD-190 — PIN Operations

TOVARYN may orchestrate supported PIN operations such as:

- PIN creation
- PIN reset
- PIN unblock
- PIN change initiation

---

## BANKOS-CARD-191 — PIN Protection

TOVARYN shall never expose plaintext PIN values to staff interfaces or standard application logs.

---

# 15. Card Limits

## BANKOS-CARD-200 — Limit View

Authorized users may view supported card limits.

---

## BANKOS-CARD-201 — Limit Change

Limit changes may require:

- Authentication
- Approval
- Fraud/risk rules
- Cooling period

according to policy.

---

# 16. Card Controls

## BANKOS-CARD-210 — Usage Controls

Where processor capabilities permit, supported controls may include:

- ATM
- POS
- E-commerce
- International
- Contactless
- Merchant category
- Geographic region

---

## BANKOS-CARD-211 — Control Synchronization

TOVARYN shall only represent a control as active when the authoritative processor has confirmed the change or the configured consistency model explicitly permits pending representation.

---

# 17. Delivery Tracking

## BANKOS-CARD-220 — Delivery

Physical card fulfilment may expose:

- Production
- Dispatch
- Courier
- Delivery
- Collection

status where integrated.

---

# 18. Card Servicing Requests

Card actions initiated by staff shall integrate with:

- Operations
- Workflow
- Audit
- Notifications

where appropriate.

---

# 19. Card Disputes

## BANKOS-CARD-230 — Dispute Foundation

**Priority:** High

Users may initiate a card-related dispute or case linked to:

- Card
- Customer
- Transaction
- Processor reference

Detailed chargeback lifecycle may be delivered as a separate capability.

---

# 20. Fraud / Security Signals

## BANKOS-CARD-240 — Risk Context

Card views may display approved risk or fraud indicators.

TOVARYN shall not represent a fraud signal as a confirmed fact unless the authoritative system defines it as such.

---

# 21. Customer Controls

Digital channels may expose eligible card controls to customers.

The same underlying TOVARYN/processor capabilities should support staff and customer experiences where practical.

---

# 22. Notifications

Card events may trigger notifications such as:

- Activation
- Freeze
- Unfreeze
- Replacement
- Limit change
- New virtual card
- Security block

through the shared Notification Platform.

---

# 23. Card Analytics

Metrics may include:

- Active cards
- Cards by status
- Card activation rate
- Replacement rate
- Freeze events
- Failed card requests
- Virtual-card usage
- Card-support volume

---

# 24. Audit

The module shall audit:

- Issuance request
- Activation
- Freeze
- Unfreeze
- Block
- Replacement
- Limit change
- Control change
- PIN-related servicing request
- Sensitive staff action

---

# 25. Security

The Card Services module shall:

- Minimize cardholder data exposure.
- Mask PAN appropriately.
- Protect processor credentials.
- Apply server-side authorization.
- Restrict sensitive card servicing.
- Avoid logging PIN/CVV.
- Support strong authentication for sensitive actions.
- Follow applicable PCI DSS controls where cardholder data environment scope applies.

---

# 26. Observability

Metrics should include:

- Processor availability
- Card-request success
- Activation failure
- Control-update failures
- Unknown outcomes
- Replacement processing
- Processor latency

---

# 27. MVP Scope

Card Services MVP may include:

- Card enquiry
- Masked card view
- Activation
- Freeze/unfreeze
- Block
- Replacement request
- Basic card limits
- Audit
- Notifications
- Processor integration

Deferred:

- Advanced virtual cards
- Detailed chargeback management
- Dynamic merchant controls
- Card-personalization operations
- AI fraud recommendations

---

# 28. Success Metrics

Candidate measures include:

- Card-service completion time
- Processor error rate
- Card-support contact reduction
- Activation success rate
- Freeze/unfreeze completion rate
- Card-related incident count

---

# 29. Acceptance Criteria

Card Services is production-ready when:

1. Sensitive card data is protected.
2. Processor-specific models remain behind the integration boundary.
3. Card actions use explicit states.
4. Freeze and permanent block are distinguishable.
5. Processor confirmation governs externally authoritative card state.
6. Sensitive servicing actions are authorized and audited.
7. PIN/CVV information is not exposed in logs or UI.
8. Failure and unknown outcomes are handled safely.
9. Notifications are integrated.
10. Operational runbooks and automated tests exist.
