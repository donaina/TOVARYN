---
id: BOS-PERSONAS-001
title: TOVARYN Personas
version: 1.0.0
status: Draft
owner: Product Management
category: Product
parent: TOVARYN Product
last_updated: 2026-09-14
---

# TOVARYN Personas

## Purpose

This document defines the representative personas used to guide TOVARYN product design, workflows, permissions, dashboards, and operational experiences.

Personas are not authorization roles.

A persona describes:

- Goals
- Responsibilities
- Friction points
- Typical workflows
- Decision context
- Information needs

Authorization is governed separately through the Identity & Access Management specification.

---

# Persona Groups

TOVARYN personas are grouped into:

1. Frontline Operations
2. Customer & Relationship Management
3. Control Functions
4. Finance & Treasury
5. Technology & Platform Operations
6. Executives
7. External Partners
8. Audit

---

# PER-001 — Customer Service Officer

## Profile

A frontline staff member responsible for resolving customer requests and answering operational questions.

## Primary Goals

- Find the correct customer quickly.
- Understand the customer's current relationship with the institution.
- Resolve routine servicing requests without navigating multiple systems.
- Escalate complex issues cleanly.
- Avoid giving customers incorrect information.

## Typical Activities

- Search for customers.
- Open Customer 360.
- View accounts and products.
- Check open service requests.
- View customer documents.
- Create cases.
- Add interaction notes.
- Submit servicing requests.
- Track request status.
- Communicate outcomes to customers.

## Current Pain Points TOVARYN Should Address

- Customer information exists across several applications.
- Staff may need to ask another team for simple information.
- Customers repeat information when cases move between teams.
- There may be no unified history of previous interactions.
- Failed downstream requests can be difficult to investigate.

## TOVARYN Needs

The Customer Service Officer needs:

- Fast search
- Customer 360
- Clear status indicators
- Unified case history
- Simple workflow initiation
- Permission-aware document access
- Clear error messages
- Request tracking
- Customer communication history

## Key Success Indicators

- Reduced customer handling time
- Reduced unnecessary escalations
- Higher first-contact resolution
- Fewer duplicate service requests
- Better visibility into request status

---

# PER-002 — Operations Officer

## Profile

An operations user responsible for processing requests, investigating exceptions, and ensuring operational transactions complete correctly.

## Primary Goals

- Process operational work efficiently.
- Identify failed or incomplete processes.
- Avoid duplicate financial actions.
- Resolve exceptions with sufficient evidence.
- Maintain operational SLAs.

## Typical Activities

- Review work queues.
- Process submitted requests.
- Investigate failed transactions.
- Reconcile ambiguous statuses.
- Review integration responses.
- Escalate unresolved issues.
- Complete operational tasks.

## Pain Points

- Manual tracking using spreadsheets.
- Limited visibility across services.
- Difficult correlation between frontend requests and CBA transactions.
- Unsafe retry practices.
- Poor distinction between failed and unknown outcomes.

## TOVARYN Needs

- Operational work queues
- End-to-end request timeline
- Correlation IDs
- Integration status
- Retry controls
- Reconciliation tools
- SLA indicators
- Audit history
- Exception classification

## Key Success Indicators

- Lower exception resolution time
- Fewer duplicate financial operations
- Reduced manual tracking
- Lower number of unresolved operational items

---

# PER-003 — Relationship Manager

## Profile

A user responsible for managing customer relationships and identifying opportunities to deepen engagement.

## Primary Goals

- Understand the customer's relationship with the institution.
- Track interactions.
- Identify opportunities.
- Follow up proactively.
- Reduce customer attrition.

## Typical Activities

- Review Customer 360.
- Track meetings.
- Record customer notes.
- Manage opportunities.
- View product holdings.
- Review service issues.
- Create follow-up tasks.
- Review portfolio performance.

## TOVARYN Needs

- Customer timeline
- Relationship notes
- Portfolio dashboard
- Opportunity tracking
- Customer health indicators
- Service-case visibility
- Next-action recommendations

## Key Success Indicators

- Increased product penetration
- Better follow-up completion
- Reduced customer churn
- Increased relationship visibility

---

# PER-004 — Branch Manager

## Profile

A supervisory user responsible for branch operational performance.

## Primary Goals

- Monitor branch workload.
- Approve requests within authority.
- Identify bottlenecks.
- Ensure staff operate within policy.
- Escalate material operational issues.

## Typical Activities

- Review approval queue.
- Monitor branch KPIs.
- Review SLA breaches.
- Approve or reject requests.
- Review staff workload.
- Investigate exceptions.

## TOVARYN Needs

- Branch dashboard
- Approval inbox
- SLA monitoring
- Staff workload visibility
- Audit visibility
- Escalation controls

---

# PER-005 — Compliance Officer

## Profile

A control-function user responsible for ensuring operations comply with applicable institutional and regulatory requirements.

## Primary Goals

- Detect policy violations.
- Review controlled activity.
- Investigate suspicious patterns.
- Preserve compliance evidence.
- Confirm required procedures were followed.

## Typical Activities

- Review flagged activities.
- Review customer and transaction cases.
- Inspect approval history.
- Review audit evidence.
- Monitor exceptions.
- Review configuration affecting compliance processes.

## TOVARYN Needs

- Searchable audit history
- Risk indicators
- Evidence preservation
- Controlled access
- Case management
- Exception dashboards
- Exportable review reports

## Important Constraint

TOVARYN shall not embed jurisdiction-specific compliance interpretations without an explicit approved specification.

---

# PER-006 — Risk Officer

## Profile

Responsible for monitoring and managing operational and technology-related risk.

## Primary Goals

- Understand operational exposure.
- Identify threshold breaches.
- Monitor fraud and exception patterns.
- Ensure controls are functioning.
- Escalate emerging risks.

## TOVARYN Needs

- Risk dashboard
- Exception trends
- Workflow breaches
- Fraud signals
- Historical analysis
- Control effectiveness visibility

---

# PER-007 — Finance Officer

## Profile

A user responsible for settlement, accounting support, reconciliation, and financial reporting.

## Primary Goals

- Confirm operational records reconcile to authoritative financial systems.
- Investigate breaks.
- Produce trustworthy reports.
- Track unresolved financial exceptions.

## TOVARYN Needs

- Reconciliation workspace
- Settlement views
- Financial exception queues
- Export tools
- Source-of-truth indicators
- Audit history

---

# PER-008 — Treasury Officer

## Profile

A treasury user responsible for liquidity and treasury-related operations.

## Primary Goals

- Understand current positions.
- Monitor settlement obligations.
- Identify liquidity risks.
- Process controlled treasury workflows.

## TOVARYN Needs

- Liquidity dashboard
- Position visibility
- Settlement status
- Approval workflows
- Alerting
- Historical trends

---

# PER-009 — Platform Administrator

## Profile

A technical or operational administrator responsible for configuration of the TOVARYN platform.

## Primary Goals

- Keep TOVARYN correctly configured.
- Manage users and roles.
- Control feature availability.
- Support institution-specific configuration.
- Avoid unsafe production changes.

## Typical Activities

- Manage users.
- Assign roles.
- Configure modules.
- Manage feature flags.
- Review health indicators.
- Manage environments.

## TOVARYN Needs

- Administrative console
- Configuration validation
- Change history
- Role management
- Feature controls
- Environment awareness

## Important Constraint

Platform administration shall not automatically grant unrestricted banking business authority.

---

# PER-010 — Security Administrator

## Profile

Responsible for identity, authentication, authorization, and security configuration.

## Primary Goals

- Maintain secure access.
- Reduce excessive privileges.
- Investigate suspicious access.
- Manage authentication policy.
- Revoke compromised credentials quickly.

## TOVARYN Needs

- Identity administration
- Role and permission review
- Authentication policy
- Session management
- API credential controls
- Security audit views

---

# PER-011 — Integration Engineer

## Profile

A technical user responsible for configuring and supporting integrations between TOVARYN and external systems.

## Primary Goals

- Integrate systems reliably.
- Diagnose failures quickly.
- Test mappings safely.
- Monitor integration health.
- Avoid platform-specific custom code where configuration is sufficient.

## Typical Activities

- Configure connectors.
- Manage endpoints.
- Review failed messages.
- Test transformations.
- Replay eligible integrations.
- Review traces.

## TOVARYN Needs

- Integration catalog
- Connector configuration
- Message inspection
- Contract testing
- Retry center
- Dead-letter handling
- Integration flight recorder
- Sandbox tools

---

# PER-012 — API / Partner Manager

## Profile

An internal staff member responsible for onboarding and managing BaaS partners.

## Primary Goals

- Onboard partners securely.
- Control partner entitlements.
- Monitor usage.
- Coordinate technical onboarding.
- Suspend or revoke access when necessary.

## TOVARYN Needs

- Partner records
- Credential lifecycle
- API usage analytics
- Rate-limit controls
- Product entitlement
- Webhook configuration
- Partner status management

---

# PER-013 — Partner Administrator

## Profile

An administrator working for an external BaaS partner.

## Primary Goals

- Access approved services.
- Manage technical integration settings.
- Monitor usage.
- Manage credentials.
- Troubleshoot webhook delivery.

## TOVARYN Needs

- Partner portal
- Environment-specific credentials
- API documentation
- Usage metrics
- Webhook management
- Sandbox access

---

# PER-014 — Executive

## Profile

A senior decision-maker who needs high-level operational visibility.

## Primary Goals

- Understand organizational performance.
- Identify major operational risks.
- Track strategic KPIs.
- Monitor customer and digital growth.
- Understand major exceptions.

## TOVARYN Needs

- Executive dashboard
- KPI trends
- Operational summaries
- Drill-down where authorized
- Scheduled reporting

## Design Consideration

Executive experiences should prioritize:

- Clarity
- Trend visibility
- Material exceptions
- Reduced operational detail

---

# PER-015 — Internal Auditor

## Profile

An independent reviewer responsible for validating controls and reconstructing historical activity.

## Primary Goals

- Establish what happened.
- Determine who performed an action.
- Confirm authorization.
- Validate policy adherence.
- Export evidence.

## TOVARYN Needs

- Read-only access
- Searchable audit records
- Historical configuration
- Approval evidence
- Access-history reports
- Exportable evidence packages

---

# Persona Design Principles

TOVARYN user experiences shall follow these principles:

1. Show each persona information relevant to their responsibility.
2. Avoid exposing technical implementation details unless required by the persona.
3. Preserve authorization boundaries regardless of persona.
4. Reduce unnecessary switching between applications.
5. Surface actionable exceptions rather than only raw data.
6. Clearly distinguish authoritative, replicated, and derived information.
7. Make workflow state visible.
8. Preserve contextual history.

---

# Persona-to-Capability Matrix

| Persona | Primary Capabilities |
|---|---|
| Customer Service Officer | CRM, Customer 360, Cases, Documents, Workflow |
| Operations Officer | Operations, Workflow, Reconciliation, Integration |
| Relationship Manager | CRM, Analytics, Customer Intelligence |
| Branch Manager | Workflow, Operations, Reporting |
| Compliance Officer | Audit, Cases, Risk, Reporting |
| Risk Officer | Risk, Fraud, Analytics |
| Finance Officer | Reconciliation, Reporting, Settlement |
| Treasury Officer | Treasury, Reporting, Workflow |
| Platform Administrator | Administration, Configuration, IAM |
| Security Administrator | IAM, Audit, Security |
| Integration Engineer | Enterprise Integration Hub, API Management |
| API / Partner Manager | BaaS, APIs, Webhooks |
| Partner Administrator | Partner Portal, APIs, Webhooks |
| Executive | Dashboards, Analytics |
| Internal Auditor | Audit, Reporting, Evidence |

---

# Persona Acceptance Criteria

This specification is complete when:

- Every major TOVARYN user group maps to a documented persona.
- Module PRDs reference applicable personas.
- Persona descriptions do not substitute for permission definitions.
- User journeys can be traced to one or more personas.
- Personas are reviewed as new modules are introduced.
