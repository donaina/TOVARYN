---
id: BOS-MOD-CRM-001
title: CRM & Customer 360 Product Requirements Document
version: 1.0.0
status: Draft
owner: Product Management
category: Module
parent: TOVARYN Master PRD
module: CRM
last_updated: 2026-09-18
---

# CRM & Customer 360 Product Requirements Document

## 1. Purpose

The CRM & Customer 360 module provides a unified operational customer relationship layer across TOVARYN.

It shall enable authorized users to understand:

- Who the customer is
- What products the customer holds
- Which interactions have occurred
- Which cases or complaints remain open
- Which documents are available or missing
- Which service requests are in progress
- Which opportunities exist
- Which relationship manager owns the relationship
- Which operational alerts are relevant

The module shall not become the authoritative financial system of record for balances, account contracts, loan contracts, or ledger data owned by the Core Banking Application.

---

# 2. Product Objective

Provide staff with a single operational customer workspace that reduces fragmented customer servicing across multiple systems.

The CRM shall support both:

- Service-oriented banking workflows
- Relationship-oriented banking workflows

without duplicating financial ownership held by the CBA.

---

# 3. Parent Requirements

This module inherits applicable requirements including:

- BANKOS-CUST-001
- BANKOS-CUST-002
- BANKOS-CUST-003
- BANKOS-AUD-001
- BANKOS-IAM-002
- BANKOS-DOC-001
- BANKOS-NOT-001
- BANKOS-BR-CUST-001
- BANKOS-BR-CUST-002
- BANKOS-BR-CUST-003
- BANKOS-BR-CUST-004
- BANKOS-NFR-DATA-002
- BANKOS-NFR-DATA-003

---

# 4. Primary Personas

- Customer Service Officer
- Relationship Manager
- Branch Manager
- Operations Officer
- Compliance Officer
- Collections Officer
- Executive

---

# 5. Scope

## In Scope

- Customer search
- Customer 360
- Customer timeline
- Contact information
- Product overview
- Customer notes
- Relationship ownership
- Leads
- Opportunities
- Appointments
- Cases
- Complaints
- Service requests
- Customer segments
- Customer documents
- Customer communications
- Surveys and feedback
- Retention workflows
- Collections CRM
- Customer health indicators
- Next Best Action foundation

## Out of Scope

- Core customer-accounting records
- Core account balances as authoritative TOVARYN records
- Loan accounting
- Deposit accounting
- Interest calculations
- General ledger
- Autonomous credit decisions
- Uncontrolled AI decision-making

---

# 6. Customer Identity

## BANKOS-CRM-101 — Customer Identifier

**Priority:** Critical

TOVARYN shall maintain an internal customer reference where required while preserving authoritative external identifiers.

Possible identifiers may include:

- TOVARYN customer reference
- CBA customer ID
- Partner customer ID
- CRM source ID
- Institution-approved identity identifiers

TOVARYN shall not assume one identifier is globally unique across all systems unless explicitly defined.

---

## BANKOS-CRM-102 — Customer Type

TOVARYN shall support configurable customer types.

Examples may include:

- Individual
- Sole proprietor
- SME
- Corporate
- Institution

The data model shall allow customer-type-specific attributes without requiring unrelated fields for every type.

---

# 7. Customer Search

## BANKOS-CRM-110 — Search

**Priority:** Critical

Authorized users shall be able to search customers using supported attributes.

Possible search fields include:

- Customer ID
- Account number
- Name
- Phone
- Email
- Business registration identifier
- Approved identity identifier

---

## BANKOS-CRM-111 — Search Result Safety

Search results shall present enough information to reduce accidental selection of the wrong customer.

Sensitive identifiers shall be masked where policy requires.

---

## BANKOS-CRM-112 — Duplicate Candidate Detection

**Priority:** High

Where customer records appear potentially duplicated, TOVARYN may flag them for review.

Potential duplicates shall not be automatically merged solely because of weak similarities.

---

# 8. Customer 360

## BANKOS-CRM-120 — Unified Profile

**Priority:** Critical

Customer 360 shall aggregate authorized customer information from approved sources.

The profile may include:

- Identity
- Contact details
- Customer segment
- KYC status
- Relationship manager
- Accounts
- Loans
- Deposits
- Cards
- Wallets
- Cases
- Complaints
- Service requests
- Documents
- Recent interactions
- Alerts
- Opportunities

---

## BANKOS-CRM-121 — Source Attribution

**Priority:** Critical

Information sourced externally shall retain source provenance.

The interface shall not imply that TOVARYN is authoritative for data owned by another system.

---

## BANKOS-CRM-122 — Data Freshness

Where data may be cached or replicated, the interface should expose freshness information when operationally material.

---

# 9. Customer Timeline

## BANKOS-CRM-130 — Unified Timeline

**Priority:** High

The customer profile shall provide a chronological timeline of authorized customer-related activity.

Potential entries include:

- Service request created
- Case updated
- Complaint logged
- Document uploaded
- Communication sent
- Appointment held
- Opportunity updated
- Workflow completed
- Relationship note added

---

## BANKOS-CRM-131 — Timeline Filtering

Users shall be able to filter supported timeline events by:

- Type
- Date range
- Module
- Staff member
- Status

---

# 10. Relationship Management

## BANKOS-CRM-140 — Relationship Manager Assignment

**Priority:** High

Eligible customers may be assigned to a relationship manager.

Assignment shall preserve:

- Current owner
- Previous owner
- Effective date
- Assignment reason where required

---

## BANKOS-CRM-141 — Relationship Portfolio

Relationship Managers shall have a portfolio view containing customers within their authorized scope.

---

## BANKOS-CRM-142 — Customer Notes

Authorized users may record internal customer notes.

Notes shall support:

- Author
- Timestamp
- Category
- Visibility level
- Related customer

Sensitive notes shall respect access restrictions.

---

# 11. Leads

## BANKOS-CRM-150 — Lead Creation

**Priority:** Medium

Authorized users shall be able to create leads.

A lead may contain:

- Name
- Contact details
- Source
- Assigned owner
- Product interest
- Status
- Notes

---

## BANKOS-CRM-151 — Lead Lifecycle

Configurable lifecycle states may include:

```text
New
 ↓
Contacted
 ↓
Qualified
 ├── Converted
 └── Closed
```

---

## BANKOS-CRM-152 — Lead Conversion

When a lead becomes a customer, TOVARYN shall preserve traceability between the lead and resulting customer relationship where practical.

---

# 12. Opportunities

## BANKOS-CRM-160 — Opportunity

**Priority:** Medium

Authorized users shall be able to track product or relationship opportunities.

An opportunity may include:

- Customer
- Product
- Estimated value
- Stage
- Probability where institutionally defined
- Owner
- Expected completion date
- Notes

---

## BANKOS-CRM-161 — Opportunity Stage

Opportunity stages shall be configurable.

---

## BANKOS-CRM-162 — Opportunity Outcome

Closed opportunities shall retain an outcome such as:

- Won
- Lost
- Withdrawn
- Expired

Loss reasons may be configured for analysis.

---

# 13. Appointments

## BANKOS-CRM-170 — Appointment Scheduling

Users may create customer appointments.

Appointments may contain:

- Customer
- Staff member
- Date/time
- Channel
- Purpose
- Location or meeting reference
- Outcome

---

## BANKOS-CRM-171 — Appointment Follow-Up

Appointments may generate follow-up tasks or reminders.

---

# 14. Customer Cases

## BANKOS-CRM-180 — Case Integration

Customer cases shall use the shared operational case-management capability where available rather than creating a separate incompatible case engine.

---

## BANKOS-CRM-181 — Customer Context

Cases opened from Customer 360 shall automatically retain the relevant customer reference.

---

# 15. Complaints

## BANKOS-CRM-190 — Complaint Creation

**Priority:** High

Authorized staff shall be able to log customer complaints.

A complaint may contain:

- Complaint ID
- Customer
- Category
- Description
- Channel
- Severity
- Owner
- SLA
- Related transaction
- Supporting evidence
- Resolution

---

## BANKOS-CRM-191 — Complaint Classification

Complaint categories shall be configurable.

---

## BANKOS-CRM-192 — Complaint SLA

Complaints may use dedicated SLA policies distinct from general service requests.

---

## BANKOS-CRM-193 — Complaint Closure

Closure shall require:

- Resolution summary
- Resolution classification
- Responsible user
- Closure timestamp

Additional controls may be institution-specific.

---

# 16. Service Requests

## BANKOS-CRM-200 — Service Request Creation

Customer 360 shall provide access to supported customer service requests.

Examples may include:

- Contact detail update
- Statement request
- Account servicing
- Card servicing
- Document update
- Customer profile correction

The actual request catalog shall be institution-configurable.

---

## BANKOS-CRM-201 — Workflow Integration

Service requests requiring approval shall invoke the shared Workflow & Approvals capability.

---

# 17. Customer Documents

## BANKOS-CRM-210 — Customer Documents View

Authorized users shall be able to view documents associated with a customer.

The CRM shall consume the Enterprise Document platform rather than maintaining independent uncontrolled file storage.

---

## BANKOS-CRM-211 — Missing Documents

**Priority:** High

TOVARYN should identify missing required documents based on applicable document rules.

---

## BANKOS-CRM-212 — Expiring Documents

Documents approaching expiry may be surfaced to authorized users.

---

# 18. Communications

## BANKOS-CRM-220 — Communication History

Customer communication history may include:

- Email
- SMS
- Push
- Contact-center interactions
- Manual correspondence

where supported and authorized.

---

## BANKOS-CRM-221 — Customer Contact Initiation

Authorized users may initiate eligible customer communications using approved templates and channels.

---

## BANKOS-CRM-222 — Contact Preference

Customer communication shall respect applicable consent and communication-preference rules.

---

# 19. Omnichannel Inbox

## BANKOS-CRM-230 — Unified Inbox

**Priority:** Medium

The CRM may provide an inbox aggregating supported customer communication channels.

Potential sources include:

- Email
- Secure messaging
- Contact-center messages
- Digital-channel messages

---

## BANKOS-CRM-231 — Conversation Ownership

Conversations may be assigned to:

- User
- Team
- Queue

---

# 20. Customer Segmentation

## BANKOS-CRM-240 — Segment Definition

**Priority:** Medium

Authorized users shall be able to define or consume customer segments.

Segments may be based on approved criteria such as:

- Product holdings
- Relationship value
- Geography
- Customer type
- Engagement
- Service history

---

## BANKOS-CRM-241 — Sensitive Segmentation

Sensitive attributes shall not be used for segmentation unless explicitly lawful, approved, and governed.

---

# 21. Surveys & Feedback

## BANKOS-CRM-250 — Feedback Capture

The platform may capture customer feedback related to:

- Service requests
- Complaints
- Branch interactions
- Digital experiences

---

## BANKOS-CRM-251 — Survey Association

Survey results should retain relevant context such as:

- Customer
- Channel
- Interaction
- Date
- Service request

---

# 22. Retention

## BANKOS-CRM-260 — Retention Indicators

**Priority:** Medium

TOVARYN may surface signals associated with customer disengagement or churn risk.

Indicators must identify whether they are:

- Rule-based
- Derived analytics
- AI-generated

---

## BANKOS-CRM-261 — Retention Actions

Authorized users may create:

- Follow-up tasks
- Outreach
- Offers
- Cases

from retention workflows.

---

# 23. Collections CRM

## BANKOS-CRM-270 — Collections Workspace

Where enabled, CRM may provide relationship-oriented collections capabilities such as:

- Contact attempts
- Promises to pay
- Follow-up dates
- Collections notes
- Case history

Loan balances and repayment accounting remain authoritative in the CBA or lending system.

---

# 24. Customer Health Score

## BANKOS-CRM-280 — Health Score

**Priority:** Medium

TOVARYN may calculate a configurable Customer Health Score.

Potential inputs may include:

- Engagement
- Complaints
- Service failures
- Product usage
- Relationship activity

The scoring model shall be documented and versioned.

---

## BANKOS-CRM-281 — Explainability

Users shall be able to understand the main factors contributing to a health score where the score affects operational decisions.

---

# 25. Next Best Action

## BANKOS-CRM-290 — Recommendation

**Priority:** Future

TOVARYN may recommend an appropriate next operational or relationship action.

Possible examples:

- Follow up on open complaint
- Request expiring document
- Schedule relationship review
- Surface eligible product opportunity

---

## BANKOS-CRM-291 — Recommendation Authority

Recommendations shall not bypass:

- Product eligibility
- Permissions
- Approval
- Compliance controls

---

# 26. AI Relationship Assistant

## BANKOS-CRM-300 — Customer Summary

AI may generate authorized summaries of customer relationship history.

---

## BANKOS-CRM-301 — Source Grounding

Material claims based on TOVARYN records should be traceable to source information where feasible.

---

## BANKOS-CRM-302 — AI Restriction

The AI assistant shall not independently:

- Approve requests
- Modify authoritative CBA records
- Override compliance controls
- Expose unauthorized customer information

---

# 27. Customer Journey View

## BANKOS-CRM-310 — Journey Timeline

TOVARYN may provide a higher-level representation of a customer's relationship journey.

Possible milestones:

- Lead created
- Customer onboarded
- First product
- Service interactions
- Complaints
- Relationship reviews
- Product expansion

---

# 28. Search & Filtering

CRM shall support permission-aware filtering across applicable records including:

- Customers
- Leads
- Opportunities
- Cases
- Complaints
- Appointments
- Relationship portfolios

---

# 29. Reporting

Candidate CRM metrics include:

- Active customers
- Customers by segment
- Lead conversion
- Opportunity conversion
- Complaint volume
- Complaint resolution time
- Service request volume
- Customer contact volume
- Retention activity
- Relationship-manager portfolio metrics

Definitions shall be documented centrally.

---

# 30. Audit Requirements

The CRM shall audit applicable:

- Customer-sensitive access
- Customer profile changes
- Relationship assignment
- Notes
- Complaint status changes
- Opportunity updates
- Service request creation
- Document actions
- Segment configuration

---

# 31. Security Requirements

The CRM shall:

- Enforce row and field access where required.
- Mask sensitive attributes.
- Restrict highly sensitive notes.
- Prevent exports from bypassing permissions.
- Respect tenant and institution boundaries.
- Avoid storing sensitive data without business purpose.

---

# 32. Data Ownership

TOVARYN CRM may be authoritative for:

- CRM notes
- Leads
- Opportunities
- Relationship assignments
- Appointments
- CRM-specific segmentation
- Customer interaction metadata
- Complaints where designated

The CBA may remain authoritative for:

- Customer banking account
- Account status
- Financial balances
- Loan contract
- Deposit contract
- Financial transaction history

Ownership shall be explicitly documented per data element in the Data Architecture specification.

---

# 33. MVP Scope

CRM MVP shall include:

- Customer search
- Customer 360
- Basic timeline
- Account/product overview
- Service requests
- Basic cases
- Customer documents
- Customer notes
- Relationship manager
- Source attribution

Deferred:

- Full sales pipeline
- Advanced segmentation
- Omnichannel inbox
- Customer Health Score
- Next Best Action
- AI relationship assistant
- Journey analytics

---

# 34. Success Metrics

Candidate measures include:

- Average customer lookup time
- First-contact resolution
- Service request resolution time
- Number of systems required per customer interaction
- Complaint resolution time
- Relationship-manager follow-up completion
- Customer data quality exceptions

---

# 35. Acceptance Criteria

CRM & Customer 360 is production-ready when:

1. Customer search is permission-aware.
2. CBA-owned data is clearly distinguishable from TOVARYN-owned data.
3. Customer 360 remains usable during partial non-critical source degradation.
4. Sensitive customer data is appropriately protected.
5. Service requests integrate with Workflow.
6. Customer documents use the shared document service.
7. Customer activity is traceable.
8. Customer exports enforce authorization.
9. Material customer changes are audited.
10. Critical customer journeys have automated tests.
