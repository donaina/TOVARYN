---
id: BOS-DB-LDM-001
title: Logical Data Model
version: 1.1.0
status: Draft
owner: Data Architecture
category: Database
parent: TOVARYN Database Documentation
last_updated: 2026-10-21
---

# TOVARYN Logical Data Model

## 1. Purpose

This document defines the high-level logical entities and relationships required by TOVARYN.

It is not a physical SQL schema.

Its purpose is to:

- Establish domain concepts
- clarify ownership
- define important relationships
- prevent accidental duplication
- guide physical schema design

---

# 2. Modeling Principles

## LDM-PRN-001 — Domain-Oriented

Entities are grouped by business ownership.

## LDM-PRN-002 — Stable Identity

Each persistent entity shall have an immutable technical identifier.

## LDM-PRN-003 — Explicit External References

External system IDs are stored separately.

## LDM-PRN-004 — Tenant Context

Tenant-owned entities carry tenant context where required.

## LDM-PRN-005 — Historical State

Versioned or auditable entities preserve necessary historical context.

---

# 3. Platform-Level Entities

Core shared conceptual entities include:

```text id="ldm1"
Tenant
Institution
BusinessUnit
Branch
User
ServiceIdentity
Configuration
ReferenceData
```

Not every deployment requires all entities physically.

---

# 4. Tenant

Conceptual fields:

```text id="ldm2"
Tenant
- id
- code
- display_name
- status
- created_at
- updated_at
```

Tenant is the primary organizational isolation boundary in multi-tenant deployments.

---

# 5. Institution

Where institution and tenant differ, Institution may represent the regulated/business entity under a platform tenant.

Conceptual:

```text id="ldm3"
Tenant
  ↓
Institution
```

This distinction shall only be implemented if required by the deployment model.

---

# 6. Business Unit

Potential hierarchy:

```text id="ldm4"
Tenant
  └── BusinessUnit
        └── Branch
```

The hierarchy shall remain flexible enough for institutions without traditional branch structures.

---

# 7. Staff Identity

Conceptual:

```text id="ldm5"
User
- id
- tenant_id
- external_identity_id
- status
- display_name
- created_at
```

Authentication secrets do not belong directly in this logical entity when an external IdP owns them.

---

# 8. Role Model

```text id="ldm6"
User
  ↓
RoleAssignment
  ↓
Role
  ↓
RolePermission
  ↓
Permission
```

Scope may be attached to assignment.

---

# 9. Machine Identity

Conceptual:

```text id="ldm7"
ServiceIdentity
- id
- service_name
- tenant_id nullable
- status
- credential_reference
```

Credential secrets remain external.

---

# 10. Customer Domain

Logical customer-related entities may include:

```text id="ldm8"
CustomerReference
CustomerRelationship
RelationshipManagerAssignment
CustomerNote
Interaction
Lead
Opportunity
Appointment
```

The CBA or another customer master may remain authoritative for legal customer identity.

---

# 11. Customer Reference

TOVARYN should maintain a stable cross-domain customer reference.

Conceptual:

```text id="ldm9"
CustomerReference
- id
- tenant_id
- source_system
- source_customer_id
- status
```

---

# 12. Customer External Identity

Additional external identifiers may be modeled separately:

```text id="ldm10"
CustomerExternalIdentifier
- id
- customer_id
- system
- identifier_type
- identifier_value
```

Sensitive national identifiers may require stronger handling than this simple conceptual model implies.

---

# 13. Account Reference

TOVARYN may maintain an account reference without owning the financial account.

Conceptual:

```text id="ldm11"
AccountReference
- id
- tenant_id
- customer_id
- source_system
- source_account_id
- account_number_masked
- currency
- product_reference
- status_copy
- source_updated_at
```

---

# 14. Account Balance Copy

If operational balance caching is required:

```text id="ldm12"
AccountBalanceSnapshot
- account_id
- ledger_balance
- available_balance
- currency
- source_timestamp
- copied_at
```

This is explicitly a copy, not necessarily authoritative.

---

# 15. Transaction Reference

Conceptual:

```text id="ldm13"
TransactionReference
- id
- tenant_id
- source_system
- source_transaction_id
- partner_reference
- correlation_id
- transaction_type
- status
```

Official transaction accounting remains with the authoritative financial system.

---

# 16. Operations Domain

Potential entities:

```text id="ldm14"
OperationalRequest
OperationalQueue
OperationalAssignment
OperationalException
Investigation
```

---

# 17. Operational Request

Conceptual:

```text id="ldm15"
OperationalRequest
- id
- tenant_id
- request_type
- customer_id
- account_id
- status
- priority
- workflow_instance_id
- case_id
- created_by
- created_at
```

---

# 18. Workflow Domain

Logical entities:

```text id="ldm16"
WorkflowDefinition
WorkflowDefinitionVersion
WorkflowInstance
WorkflowStepInstance
WorkflowTask
WorkflowApproval
WorkflowDelegation
WorkflowEscalation
```

---

# 19. Workflow Definition

```text id="ldm17"
WorkflowDefinition
  └── WorkflowDefinitionVersion
```

Published instances should reference the exact definition version used.

---

# 20. Workflow Instance

Conceptual:

```text id="ldm18"
WorkflowInstance
- id
- tenant_id
- definition_version_id
- business_reference_type
- business_reference_id
- status
- started_by
- started_at
- completed_at
```

---

# 21. Workflow Task

```text id="ldm19"
WorkflowTask
- id
- workflow_instance_id
- step_key
- assignee_type
- assignee_id
- status
- due_at
```

---

# 22. Workflow Approval

```text id="ldm20"
WorkflowApproval
- id
- task_id
- actor_id
- decision
- comment
- decided_at
```

Maker/checker rules remain in Workflow/domain logic.

---

# 23. Case Domain

Entities:

```text id="ldm21"
Case
CaseAssignment
CaseComment
CaseTask
CaseTimelineEntry
CaseAssociation
ComplaintDetails
CaseResolution
```

---

# 24. Case

Conceptual:

```text id="ldm22"
Case
- id
- tenant_id
- case_type
- customer_id nullable
- status
- priority
- owner_type
- owner_id
- opened_at
- closed_at
```

## 24.1 Implemented reference-MVP subset (B25a/B25b)

The reference MVP implements `case_record` plus the two annotation tables, not
the full conceptual entity. The mapping is deliberate and recorded here so the
difference is not mistaken for the intended end state:

| Conceptual | MVP implementation | Note |
| --- | --- | --- |
| `customer_id` | `customer_reference` | A CBA-side reference, not an authoritative key (`02-Data_Ownership_Model.md` §3). |
| `owner_type` / `owner_id` | `assignee_subject` | One identity-provider subject. Team/queue ownership needs a directory that does not exist yet. |
| status | `status` | Closed MVP vocabulary; see `docs/06-API/16-Case_Management.md` §3. |
| priority | `priority` | `LOW`/`NORMAL`/`HIGH`. |
| — | `sla_due_at`, `resolved_at`, `updated_at`, `version` | Policy-supplied SLA, resolution time and the optimistic lock. |
| — | `branch_code`, `kind`, `restricted` | W5.1. Decide who can see the case. The lists are `branch` and `case_type`, loaded per institution. |
| — | `team_id`, `escalated_at` | W5.2. The team whose list the case waits in, and its latest escalation. Teams are `staff_team` and `staff_team_member`, loaded per institution. |
| — | `first_due_at`, `paused_at`, `warning_hours`, `pause_allowed` | W5.3. The deadline rules are copied from `case_type` when the case opens. |
| — | `second_person_closes`, `evidence_required`, `acknowledgement_required`, `resolved_by`, `first_resolved_at`, `first_closed_at`, `reopen_count` | W5.4. Closing rules copied from `case_type`, and what they and the summary need. |
| `Complaint` | `case_complaint`, `case_contact` | W5.4. One per complaint; what arrived cannot be changed. Each contact with the customer is a new row. Codes are in `case_code`, loaded per institution. |
| `CaseTask` | `case_task` | W5.3. Finished once, never deleted. |
| `CaseAssociation` | `case_link` | W5.3. Another case, or an account or transaction reference typed by staff. Requests use `operational_request.case_id`; documents use `document_link`. |
| `CaseTimelineEntry` | *(no table)* | W5.3. Read from `audit_event`, with text from comments, evidence and tasks. |
| `CaseAssignment` | *(not modelled)* | Reassignment is an audited field change, not a separate entity, in B25a. |
| `CaseComment` | `case_comment` | B25b. Internal only (`visibility = INTERNAL`); append-only. Customer-facing communication is B27. |
| Evidence association (BANKOS-CASE-180/181) | `case_evidence` | B25b. A governed document reference with a title and note, unique per case. TOVARYN stores no bytes; both annotation tables reject `UPDATE`/`DELETE`/`TRUNCATE`. |
| `ComplaintDetails`, `CaseResolution` | *(not modelled)* | W5.4. |

---

# 25. Case Associations

A case may link to:

- Customer
- Account
- Transaction
- Partner
- Card
- Reconciliation exception
- Document

Use an explicit association model rather than adding unlimited nullable columns where flexibility is required.

---

# 26. Complaint

Complaint-specific data may extend Case:

```text id="ldm23"
Case
  ↓
ComplaintDetails
```

with fields such as:

- complaint category
- received channel
- acknowledgement date
- response due date

---

# 27. CRM Domain

Potential entities:

```text id="ldm24"
CustomerRelationship
RelationshipManagerAssignment
Interaction
Lead
Opportunity
Appointment
CustomerSegmentMembership
SurveyResponse
```

Built so far (W5, CRM steps 1 to 3), by the [design](../11-Build-Packs/crm/r1/data.md):

| Table | Holds |
| --- | --- |
| `crm_customer` | One row per institution, source system and customer number: who looks after them now, and a dated copy of the name. No account. |
| `crm_assignment` | Each period a branch and relationship manager looked after a customer, and why. Only ending it is possible. |
| `crm_note` | A note, its level and branch. Its words cannot change; it can be withdrawn once. |
| `crm_contact` | What staff say happened in a call, visit or letter. Its words cannot change; it can be withdrawn once. |
| `crm_planned_contact` | Who should contact the customer, when and why, and how that ended. Final once ended. |
| `crm_code` | The institution's lists. So far `NOTE_CATEGORY` and `CONTACT_METHOD`. |

---

# 28. Interaction

Conceptual:

```text id="ldm25"
Interaction
- id
- tenant_id
- customer_id
- channel
- interaction_type
- occurred_at
- owner_id
- summary
```

---

# 29. Document Domain

Entities:

```text id="ldm26"
Document
DocumentVersion
DocumentAssociation
DocumentVerification
DocumentRetentionState
DocumentRequirement
DocumentPackage
```

---

# 30. Document

Conceptual:

```text id="ldm27"
Document
- id
- tenant_id
- document_type
- classification
- status
- current_version_id
- created_by
- created_at
```

---

# 31. Document Version

```text id="ldm28"
DocumentVersion
- id
- document_id
- version_number
- object_key
- checksum
- mime_type
- size_bytes
- created_at
```

---

# 32. BaaS Domain

Entities:

```text id="ldm29"
Partner
PartnerApplication
PartnerEnvironment
PartnerEntitlement
PartnerCredentialMetadata
PartnerRateLimitPolicy
WebhookEndpoint
WebhookSubscription
WebhookDelivery
```

---

# 33. Partner

```text id="ldm30"
Partner
- id
- tenant_id
- name
- status
- onboarding_status
- created_at
```

---

# 34. Partner Application

```text id="ldm31"
PartnerApplication
- id
- partner_id
- name
- environment
- status
```

---

# 35. Credential Metadata

Conceptual:

```text id="ldm32"
PartnerCredentialMetadata
- id
- application_id
- credential_type
- secret_reference
- status
- expires_at
```

Actual secret value remains in the approved secret store.

---

# 36. Webhook Endpoint

```text id="ldm33"
WebhookEndpoint
- id
- application_id
- url
- status
- signing_secret_reference
- created_at
```

---

# 37. Webhook Delivery

```text id="ldm34"
WebhookDelivery
- id
- endpoint_id
- event_id
- status
- attempt_count
- next_attempt_at
- delivered_at
```

Delivery attempts may be stored separately if detailed history is required.

---

# 38. Integration Domain

Entities may include:

```text id="ldm35"
Connector
ConnectorVersion
ConnectorConfiguration
IntegrationMapping
IntegrationRequest
IntegrationAttempt
ExternalReference
DeadLetterRecord
```

---

# 39. Connector

```text id="ldm36"
Connector
- id
- connector_type
- provider
- status
```

Tenant-specific configuration should be separated from reusable connector definition.

---

# 40. Integration Request

Conceptual:

```text id="ldm37"
IntegrationRequest
- id
- tenant_id
- connector_id
- operation
- correlation_id
- external_reference
- status
- requested_at
- completed_at
```

Payload persistence shall be minimized/redacted based on sensitivity.

---

# 41. Notification Domain

Entities:

```text id="ldm38"
NotificationRequest
NotificationTemplate
NotificationTemplateVersion
NotificationDelivery
NotificationReceipt
NotificationPreference
```

`NotificationPreference` is not implemented in B27a. Consent, opt-out and channel
eligibility depend on decision register **D16**; modelling them before the
decision would invent a policy. Templates are platform-global reference content in
B27a; a tenant override is an additive change when tenant template administration
is contracted.

---

# 42. Notification Request

```text id="ldm39"
NotificationRequest
- id
- tenant_id
- channel                 (EMAIL in the B27a sandbox)
- audience                (CUSTOMER | STAFF)
- outcome_basis           (KNOWN | PROVISIONAL)
- recipient_reference     (synthetic .test address in B27a)
- template_version_id     (pinned; the exact version rendered)
- template_key            (requested key, kept for lookup)
- status                  (QUEUED | SENDING | PROVIDER_ACCEPTED | DELIVERED |
                           FAILED | EXPIRED | CANCELLED)
- priority                (LOW | NORMAL | HIGH)
- business_reference_type
- business_reference_id
- variables               (jsonb object; exactly the template's declared set)
- scheduled_at            (deferred; the API refuses a value in B27a)
- expires_at
- attempt_count
- last_error
- correlation_id
- created_by              (staff_user)
- created_at
- updated_at
- accepted_at
- delivered_at
- failed_at
- expired_at
- cancelled_at
```

The rendered subject and body are not stored a second time. They are re-rendered
from the pinned template version and the stored variables. The raw recipient is
stored because the provider adapter needs it; it is masked at every API boundary.

`NotificationTemplate` holds the governed key, channel, audience, outcome basis,
locale, status and current version. `NotificationTemplateVersion` holds the
immutable content (`subject`, `body`, declared `variables`) and its publication
state. A published version's content cannot be updated; a correction is a new
version.

---

# 43. Notification Delivery

```text id="ldm40"
NotificationDelivery
- id
- notification_id
- attempt_number          (1-based; unique per notification)
- provider
- provider_reference      (on acceptance)
- status                  (ACCEPTED | FAILED)
- error_code
- error_message
- accepted_at
- failed_at
- created_at
```

`NotificationReceipt` is a separate append-only record of a provider's later
statement:

```text id="ldm40a"
NotificationReceipt
- id
- notification_id
- provider_reference
- status                  (DELIVERED | FAILED)
- received_at
- recorded_at
```

Keeping the receipt separate makes BANKOS-NOT-171 structural: provider acceptance
cannot be read as recipient delivery. `notification_delivery`,
`notification_receipt` and published template-version content reject `UPDATE`,
`DELETE` and `TRUNCATE`.

---

# 44. Reconciliation Domain

Entities:

```text id="ldm41"
ReconciliationDefinition
ReconciliationDefinitionVersion
ReconciliationRun
ReconciliationSourceRecord
ReconciliationMatch
ReconciliationException
ReconciliationResolution
SettlementPosition
```

---

# 45. Reconciliation Run

```text id="ldm42"
ReconciliationRun
- id
- tenant_id
- definition_version_id
- business_date
- status
- started_at
- completed_at
```

---

# 46. Reconciliation Match

A match relates multiple normalized source records.

```text id="ldm43"
ReconciliationMatch
- id
- run_id
- match_type
- confidence_or_rule
- status
```

For deterministic MVP matching, `confidence_or_rule` would normally reference a rule rather than probabilistic confidence.

---

# 47. Reconciliation Exception

```text id="ldm44"
ReconciliationException
- id
- run_id
- exception_type
- status
- assigned_to
- resolved_at
```

---

# 48. Treasury Domain

Entities may include:

```text id="ldm45"
TreasuryAccountReference
SettlementObligation
FundingPosition
TreasuryLimit
Counterparty
TreasuryAlert
```

Financial balances may remain derived from CBA/provider sources.

---

# 49. Risk Domain

Entities:

```text id="ldm46"
RiskAlert
RiskIndicator
RiskCaseAssociation
RiskRule
RiskRuleVersion
RiskDisposition
OperationalRiskEvent
```

---

# 50. Risk Alert

```text id="ldm47"
RiskAlert
- id
- tenant_id
- source
- severity
- status
- entity_type
- entity_id
- created_at
```

---

# 51. Product Factory Domain

Entities:

```text id="ldm48"
ProductDefinition
ProductVersion
ProductCBAMapping
ProductEligibilityRule
ProductDocumentRequirement
ProductWorkflowMapping
ProductAvailability
```

---

# 52. Product Version

A customer/product application should be able to reference the exact published product version relevant at creation time where required.

---

# 53. Pricing & Billing Domain

Entities:

```text id="ldm49"
PricingPlan
PricingPlanVersion
PricingComponent
UsageRecord
BillingPeriod
BillingStatement
BillingAdjustment
```

---

# 54. Usage Record

Usage records should support deduplication.

Conceptual:

```text id="ldm50"
UsageRecord
- id
- tenant_id
- partner_id
- usage_type
- quantity
- occurred_at
- source_reference
```

---

# 55. Configuration Domain

Entities:

```text id="ldm51"
ConfigurationDefinition
ConfigurationVersion
ConfigurationScope
FeatureFlag
FeatureFlagVersion
ReferenceDataSet
ReferenceDataVersion
BusinessCalendar
```

---

# 56. Configuration Version

```text id="ldm52"
ConfigurationVersion
- id
- configuration_definition_id
- scope_type
- scope_id
- value
- status
- effective_from
- created_by
```

Sensitive configuration values should hold secret references rather than plaintext secrets.

---

# 57. Audit Domain

Entities:

```text id="ldm53"
AuditEvent
AuditActor
AuditResourceReference
AuditEvidencePackage
```

---

# 58. Audit Event

Conceptual:

```text id="ldm54"
AuditEvent
- id
- tenant_id
- actor_type
- actor_id
- action
- resource_type
- resource_id
- outcome
- correlation_id
- occurred_at
```

---

# 59. Search Domain

Search owns derived documents/index records rather than primary business entities.

Logical model may include:

```text id="ldm55"
SearchIndexDefinition
SearchIndexingCheckpoint
SearchDocumentProjection
```

---

# 60. Reporting Domain

Entities:

```text id="ldm56"
ReportDefinition
ReportVersion
ReportExecution
ReportArtifact
ReportSchedule
```

---

# 61. Scheduler Domain

Entities:

```text id="ldm57"
ScheduledJobDefinition
ScheduledJobVersion
ScheduledJobExecution
```

---

# 62. AI Domain

Entities:

```text id="ldm58"
AIUseCase
PromptDefinition
PromptVersion
ModelConfiguration
AIExecution
AIToolInvocation
AIEvaluation
```

Sensitive prompt/response storage shall follow AI/security policy.

---

# 63. Async Operation

A shared logical `Operation` concept may support long-running APIs.

```text id="ldm59"
Operation
- id
- tenant_id
- operation_type
- resource_type
- resource_id
- status
- error_code
- created_at
- completed_at
```

Domains may instead maintain their own job/run entities where clearer.

---

# 64. Idempotency Record

Conceptual shared pattern:

```text id="ldm60"
IdempotencyRecord
- scope
- key
- operation
- request_hash
- status
- resource_reference
- created_at
- expires_at
```

This may be implemented per domain rather than one global table.

---

# 65. Outbox Event

Conceptual:

```text id="ldm61"
OutboxEvent
- id
- aggregate_type
- aggregate_id
- event_type
- event_version
- payload
- created_at
- published_at
```

Outbox belongs to the publishing domain.

---

# 66. Processed Event

Conceptual consumer inbox:

```text id="ldm62"
ProcessedEvent
- consumer
- event_id
- processed_at
```

where deduplication is required.

---

# 67. Entity Relationship Summary

High-level conceptual relationships:

```text id="ldm63"
Tenant
├── Users
├── Customers
├── Partners
├── Workflows
├── Cases
├── Documents
├── Configuration
└── Operational Domains

Customer
├── Account References
├── Cases
├── Documents
├── CRM Interactions
└── Operational Requests

Partner
├── Applications
│   ├── Credentials
│   ├── Entitlements
│   └── Webhook Endpoints
└── Billing / Usage

Workflow Instance
├── Tasks
├── Approvals
└── Business Resource Reference

Case
├── Tasks
├── Comments
├── Documents
└── Business Associations
```

---

# 68. Polymorphic Associations

Generic `resource_type/resource_id` relationships may be used when flexibility is required.

They shall be used carefully because databases cannot always enforce cross-domain referential integrity.

---

# 69. Historical Versioning

Versioned entities should normally preserve immutable published versions.

Examples:

- Workflow definitions
- Product definitions
- Notification templates
- Pricing plans
- configuration versions

---

# 70. Status History

For domains requiring historical reconstruction, use:

- immutable events
- history tables
- timeline entries

rather than relying only on the current status column.

---

# 71. Logical Data Model Acceptance Criteria

The logical model is acceptable when:

1. Major TOVARYN domains have defined entities.
2. Core Banking financial entities remain references/copies where appropriate.
3. Domain ownership is clear.
4. External IDs are separated from internal IDs.
5. Tenant context can be represented.
6. Versioned business definitions preserve historical versions.
7. Workflow, Case, ECM, BaaS, IAM, Reconciliation, Risk, and configuration concepts are modeled.
8. Shared patterns for idempotency/outbox can be implemented without creating one universal shared database.
9. Search/analytics/AI remain derived layers.
10. The model can be translated into physical schemas without changing the core system-of-record boundaries.
