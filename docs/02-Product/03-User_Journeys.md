---
id: BOS-JOURNEYS-001
title: TOVARYN User Journeys
version: 1.0.0
status: Draft
owner: Product Management
category: Product
parent: TOVARYN Product
last_updated: 2026-09-14
---

# TOVARYN User Journeys

## Purpose

This document defines representative end-to-end journeys that cross TOVARYN modules.

These journeys are not exhaustive process specifications.

Their purpose is to expose:

- Cross-module dependencies
- User experience expectations
- Integration boundaries
- Approval points
- Audit requirements
- Failure conditions
- Required operational visibility

Detailed state machines and API behavior are defined in module-level specifications.

---

# JRN-001 — Customer Service Request

## Primary Persona

Customer Service Officer

## Supporting Personas

- Operations Officer
- Approver
- Customer

## Goal

Resolve a customer service request without losing context as work moves between teams.

## Example Flow

```text
Customer Contacts Institution
        ↓
Staff Searches Customer
        ↓
Customer 360 Opens
        ↓
Staff Selects Service Request
        ↓
TOVARYN Validates Required Information
        ↓
Request Created
        ↓
Workflow Determines Routing
        ↓
Approval if Required
        ↓
Operational Processing
        ↓
CBA / External Integration if Required
        ↓
Result Captured
        ↓
Customer Notification
        ↓
Request Closed
```

## Requirements

The journey shall:

- Preserve customer context.
- Assign a unique request identifier.
- Record the initiating user.
- Validate required fields.
- Apply applicable workflow.
- Preserve approval history.
- Track downstream execution.
- Distinguish failure from unknown outcome.
- Maintain audit history.
- expose current request status to authorized users.

## Failure Scenarios

### CBA unavailable before submission

The request shall remain uncompleted and enter the appropriate pending or failure state.

### Timeout after CBA request submission

The request shall not automatically be classified as failed.

It shall enter an outcome-investigation state.

### Notification failure

Notification failure shall not automatically reverse a completed service operation.

---

# JRN-002 — Maker-Checker Approval

## Primary Personas

- Maker
- Approver

## Goal

Process a controlled operational request using separation of duties.

## Journey

```text
Maker Creates Request
      ↓
Validation
      ↓
Request Submitted
      ↓
Approval Rule Evaluated
      ↓
Approver Queue
      ↓
Approver Reviews Evidence
      ├── Reject
      │      ↓
      │   Request Closed / Returned
      │
      └── Approve
             ↓
          Execution
             ↓
          Result
```

## Mandatory Controls

- Initiator identity retained.
- Eligible approver calculated.
- Self-approval blocked where configured.
- Approval comments supported where required.
- Material changes after approval invalidate approval according to policy.
- Approval timestamp recorded.
- Final execution correlated with approved request.

---

# JRN-003 — Failed Transaction Investigation

## Primary Persona

Operations Officer

## Goal

Determine the true outcome of a customer-affecting transaction without creating duplicate financial effects.

## Journey

```text
Operational Alert / Customer Complaint
            ↓
Search Request / Transaction Reference
            ↓
Open Execution Timeline
            ↓
Review TOVARYN Processing
            ↓
Review Integration Attempt
            ↓
Review CBA / Network Reference
            ↓
Determine State
       ┌────┼───────────┐
       ↓    ↓           ↓
    Failed Success   Unknown
       │    │           │
       ↓    ↓           ↓
 Resolve Close    Reconciliation
```

## Required Information

- TOVARYN request ID
- Correlation ID
- External reference
- Timestamps
- Request status
- Response status
- Retry attempts
- CBA status where available
- Event history
- Audit history

## Critical Rule

The officer shall not be encouraged to blindly retry an operation whose outcome is unknown.

---

# JRN-004 — BaaS Partner Onboarding

## Primary Persona

API / Partner Manager

## Supporting Personas

- Security
- Compliance
- Partner Administrator
- Integration Engineer

## Journey

```text
Partner Created
      ↓
Due Diligence / Internal Review
      ↓
Products Assigned
      ↓
Technical Environment Created
      ↓
Sandbox Credentials Issued
      ↓
Integration Testing
      ↓
Webhook Configuration
      ↓
Production Approval
      ↓
Production Credentials
      ↓
Partner Active
```

## Mandatory Controls

- Partner lifecycle status.
- Environment separation.
- Product entitlement.
- Credential audit.
- Technical onboarding evidence.
- Production activation approval.
- Suspension capability.

---

# JRN-005 — Partner Credential Compromise

## Primary Personas

- Security Administrator
- Partner Administrator

## Goal

Contain a compromised credential without disabling unrelated partners.

## Journey

```text
Compromise Detected
       ↓
Credential Located
       ↓
Credential Revoked
       ↓
Active Sessions / Tokens Addressed
       ↓
Replacement Credential Issued
       ↓
Partner Updates Integration
       ↓
Security Review
```

## Requirements

- Revocation shall be immediate or as close to immediate as the underlying authentication mechanism permits.
- Revocation shall not affect unrelated partners.
- The event shall be audited.
- Historical credential usage shall remain investigable.

---

# JRN-006 — Webhook Failure & Replay

## Primary Persona

Partner Administrator or Integration Engineer

## Journey

```text
Business Event Occurs
       ↓
Webhook Delivery Attempt
       ↓
Partner Endpoint Fails
       ↓
Retry Policy
       ↓
Retry Exhausted
       ↓
Failure Visible
       ↓
Issue Resolved
       ↓
Authorized Replay
       ↓
New Delivery Attempt
```

## Critical Rules

- Business event remains immutable.
- Replay creates a delivery attempt, not a new business event.
- Replay is audited.
- Original event ID remains traceable.

---

# JRN-007 — Document Collection

## Primary Personas

- Customer Service Officer
- Operations Officer

## Goal

Collect and validate documents required for a business process.

## Journey

```text
Process Started
      ↓
Required Document Rules Evaluated
      ↓
Existing Documents Checked
      ↓
Missing Documents Identified
      ↓
Document Uploaded
      ↓
Security Scan / Processing
      ↓
Classification
      ↓
Verification
      ↓
Requirement Satisfied
```

## Requirements

- Required document set is configurable.
- Existing valid documents may be reused where policy permits.
- Document versions remain traceable.
- Expired documents are distinguishable from missing documents.
- Access is permission-aware.

---

# JRN-008 — Workflow SLA Escalation

## Primary Personas

- Operations Officer
- Team Lead
- Branch Manager

## Journey

```text
Task Created
    ↓
SLA Timer Starts
    ↓
Task Awaiting Action
    ↓
Warning Threshold
    ↓
Notification
    ↓
SLA Breach
    ↓
Escalation
    ↓
Manager Review
```

## Requirements

- SLA target configurable.
- Business calendar support considered in workflow design.
- Warning and breach are separate states/events.
- Escalation is auditable.

---

# JRN-009 — Configuration Change

## Primary Persona

Platform Administrator

## Goal

Safely modify production behavior.

## Journey

```text
Configuration Change Proposed
        ↓
Validation
        ↓
Risk Classification
        ↓
Approval if Required
        ↓
Scheduled / Immediate Activation
        ↓
Configuration Version Created
        ↓
Monitoring
        ↓
Rollback if Necessary
```

## Requirements

- Previous value retained where appropriate.
- Secrets excluded from normal audit records.
- Invalid configuration cannot activate.
- High-risk changes may require maker-checker.
- Activation result is visible.

---

# JRN-010 — Customer Complaint

## Primary Persona

Customer Service Officer

## Supporting Personas

- Complaints Team
- Operations
- Compliance

## Journey

```text
Complaint Received
      ↓
Customer Identified
      ↓
Complaint Logged
      ↓
Category / Severity Assigned
      ↓
SLA Started
      ↓
Investigation
      ↓
Supporting Records Linked
      ↓
Resolution Proposed
      ↓
Approval if Required
      ↓
Customer Response
      ↓
Closure
```

## Requirements

- Complaint remains linked to customer.
- Supporting transaction references may be attached.
- Communications remain visible.
- SLA breaches can be escalated.
- Complaint closure requires documented resolution.

---

# JRN-011 — Auditor Reconstructs an Action

## Primary Persona

Internal Auditor

## Goal

Determine exactly how a controlled action occurred.

## Journey

```text
Audit Inquiry
     ↓
Search Business Record
     ↓
Open Audit Timeline
     ↓
Identify Initiator
     ↓
Review Approval
     ↓
Review Configuration in Effect
     ↓
Review Execution
     ↓
Review Result
     ↓
Export Evidence
```

## Required Evidence

Where applicable:

- Initiator
- Approver
- Timestamp
- Permission context
- Request details
- Workflow version
- Configuration version
- Integration reference
- Final outcome

---

# JRN-012 — Executive Operational Review

## Primary Persona

Executive

## Goal

Understand platform and business operations without navigating low-level systems.

## Journey

```text
Open Executive Dashboard
        ↓
Review KPIs
        ↓
Identify Material Exception
        ↓
Drill Down
        ↓
Review Trend / Business Unit
        ↓
Assign Follow-Up
```

## Design Requirements

- Default view emphasizes material trends.
- Technical noise is minimized.
- Data freshness is visible.
- Derived metrics can be traced to their source definition.

---

# JRN-013 — New Core Banking Adapter

## Primary Personas

- Integration Engineer
- Architect
- QA Engineer

## Goal

Connect TOVARYN to a new CBA without modifying unrelated TOVARYN modules.

## Journey

```text
CBA Capability Assessment
       ↓
Canonical Mapping
       ↓
Adapter Implementation
       ↓
Contract Tests
       ↓
Sandbox Validation
       ↓
Operational Testing
       ↓
Production Configuration
```

## Success Condition

Existing TOVARYN modules continue to operate against the canonical TOVARYN contract rather than being rewritten for the new CBA vendor.

---

# Journey Design Principles

Every TOVARYN journey shall:

- Identify an initiating actor.
- Maintain traceability.
- Have defined completion criteria.
- Define failure states.
- Respect system-of-record boundaries.
- Respect authorization.
- Preserve material audit evidence.
- Avoid ambiguous success states.
- Support operational investigation.

---

# User Journey Acceptance Criteria

The journey specification is complete when:

- Critical cross-module flows are documented.
- Failure and exception paths are represented.
- Journeys reference authoritative systems correctly.
- Module PRDs can derive detailed process flows from these journeys.
- Key personas map to at least one representative journey.
