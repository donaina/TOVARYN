---
id: BOS-OPS-OWN-001
title: Service Ownership and On-Call
version: 1.0.0
status: Draft
owner: Engineering Leadership, SRE & Platform Operations
category: Operations
parent: TOVARYN Operations Documentation
last_updated: 2026-09-25
---

# TOVARYN Service Ownership and On-Call

## 1. Purpose

This document defines production service ownership, support responsibilities, on-call expectations, escalation, handover, and ownership lifecycle for TOVARYN.

---

# 2. Core Principle

> Every production TOVARYN capability shall have an accountable owner and a known path to a qualified responder.

---

# 3. Service Ownership

Ownership means responsibility for the safe operational lifecycle of a service.

It does not mean the owning team performs every supporting function alone.

---

# 4. Ownership Scope

Owners are accountable for applicable:

- Architecture
- implementation
- deployment
- security
- monitoring
- alerts
- runbooks
- incident response
- recovery
- capacity
- maintenance
- technical debt

---

# 5. Service Catalog

Every production service should be registered in the service catalog.

---

# 6. Minimum Catalog Entry

```text id="own1"
Service ID
Service Name
Description
Business Capability
Owning Team
Technical Owner
Repository
Deployment
Runtime
Criticality
Dependencies
Dashboard
Alerts
Runbook
Escalation Path
```

---

# 7. Service ID

Service IDs should remain stable even when display names evolve.

---

# 8. Business Ownership

Where appropriate, services should also identify the business/product capability owner.

---

# 9. Technical Ownership

Technical ownership should map to an actual accountable engineering/platform team.

---

# 10. Operational Ownership

Some capabilities may require an operational owner distinct from the engineering owner.

Example:

```text id="own2"
Technical Owner → Engineering
Operational Queue Owner → Banking Operations
```

---

# 11. Shared Platforms

Shared infrastructure such as:

- API gateway
- identity platform
- broker
- observability
- CI/CD
- database platform

should have dedicated platform ownership.

---

# 12. CBA Ownership

TOVARYN ownership shall not imply ownership of the external CBA itself unless the institution explicitly assigns that responsibility.

The TOVARYN CBA adapter remains a TOVARYN responsibility.

---

# 13. Integration Ownership

Every critical external integration should identify:

```text id="own3"
Business Owner
Technical Owner
Provider
Escalation Path
Credential Owner
Runbook
```

---

# 14. No Ownerless Component

A production service without an owner shall not be treated as normal operational debt.

It requires remediation.

---

# 15. Ownership Transfer

When ownership changes:

1. Update service catalog.
2. transfer documentation.
3. transfer runbooks.
4. transfer alerts.
5. transfer access.
6. review open risks/incidents.
7. verify new team readiness.

---

# 16. Ownership Retirement

A retired service shall have:

- Traffic removed.
- dependencies removed.
- alerts removed.
- credentials revoked.
- infrastructure retired.
- data handled according to retention policy.

---

# 17. Criticality

Service criticality should reflect business impact.

---

# 18. Criticality Factors

Consider:

```text id="own4"
Financial Processing
Customer Access
Security
Operational Dependency
Recovery Complexity
Data Sensitivity
Blast Radius
```

---

# 19. On-Call Requirement

Services requiring urgent out-of-hours intervention should have an appropriate on-call model.

---

# 20. No Universal 24/7 Requirement

Not every TOVARYN component necessarily requires 24/7 paging.

Support coverage depends on institutional operating requirements and service criticality.

---

# 21. On-Call Objectives

On-call exists to:

- Receive actionable alerts.
- assess impact.
- contain incidents.
- restore safe service.
- escalate when needed.

---

# 22. On-Call Is Not Monitoring

The monitoring platform detects conditions.

The on-call responder interprets and acts.

---

# 23. Primary On-Call

The primary responder receives initial pages for the assigned service/domain.

---

# 24. Secondary On-Call

A secondary responder provides escalation when the primary:

- Does not acknowledge.
- requires additional expertise.
- becomes unavailable.

---

# 25. Specialist Escalation

Incidents may require escalation to:

- Database engineering
- security
- networking
- CBA specialists
- financial operations
- reconciliation
- provider support

---

# 26. Escalation Matrix

The escalation matrix should be maintained separately from source code where personnel details change frequently.

---

# 27. Alert Routing

Alerts shall route according to service ownership.

---

# 28. Unknown Alert Ownership

Monitoring configuration shall not default critical alerts into an unmonitored mailbox or channel.

---

# 29. On-Call Readiness

A responder should have:

- Required access
- runbooks
- dashboards
- service knowledge
- escalation contacts

before joining the rotation.

---

# 30. Access Before Incident

Do not wait for a major incident to discover that the on-call responder cannot access required operational systems.

---

# 31. Least Privilege

On-call access shall still follow least privilege.

---

# 32. Emergency Privilege

Additional emergency privileges may use break-glass procedures.

---

# 33. Runbooks

Every paging alert should reference a relevant runbook where practical.

---

# 34. Runbook Minimum

Runbook should explain:

```text id="own5"
Symptoms
Impact
Checks
Containment
Recovery
Verification
Escalation
```

---

# 35. Financial Runbook

Financial runbooks shall explicitly document:

- Duplicate risk
- unknown outcome
- safe status enquiry
- reconciliation
- prohibited unsafe retries

where relevant.

---

# 36. On-Call Handover

Rotation handover should include:

- Active incidents
- degraded systems
- temporary mitigations
- planned maintenance
- known provider issues
- unresolved financial exceptions

---

# 37. Handover Record

Material handover information should remain written rather than relying only on verbal transfer.

---

# 38. Incident Commander

For major incidents, the on-call responder may initiate response but does not necessarily remain Incident Commander.

---

# 39. Escalate Early

Responders should escalate when the incident exceeds their expertise or authority.

---

# 40. Avoid Hero Culture

TOVARYN operations should not depend on one individual knowing undocumented recovery procedures.

---

# 41. Documentation Distribution

Critical operational knowledge shall be shared through controlled documentation and runbooks.

---

# 42. On-Call Training

Training should include:

- Service architecture
- dashboards
- alerts
- runbooks
- deployment history
- incident process
- financial safety

---

# 43. Shadow Rotation

New responders may shadow experienced responders before independent duty.

---

# 44. Game Days

Controlled operational exercises may test readiness for:

- Provider outage
- CBA outage
- database failure
- queue failure
- credential compromise

---

# 45. Financial Simulation

Exercises shall use safe test/simulation environments unless a specifically approved production exercise is designed.

---

# 46. On-Call Fatigue

On-call design should consider sustainable workload.

---

# 47. Alert Noise

Excessive non-actionable pages are an operational quality problem.

---

# 48. Repeated Alerts

Recurring pages for the same defect should generate engineering follow-up rather than becoming accepted background noise.

---

# 49. Follow-the-Sun

Organizations operating across regions may use follow-the-sun support.

TOVARYN does not require this model.

---

# 50. Business Operations Escalation

Some incidents require business operations rather than only engineering.

Examples:

- Reconciliation exception
- customer complaint surge
- pending approval backlog
- settlement discrepancy

---

# 51. Finance Escalation

Finance/reconciliation teams should be involved when accounting or settlement integrity is affected.

---

# 52. Risk and Compliance Escalation

Risk/Compliance involvement depends on:

- Incident nature
- institutional policy
- applicable jurisdiction

---

# 53. Security Escalation

Suspected security incidents shall follow security incident procedures.

---

# 54. External Provider Escalation

Provider escalation information should include:

```text id="own6"
Provider
Service
Support Channel
Contract / Account Reference
Escalation Route
Internal Owner
```

without exposing credentials.

---

# 55. Escalation Evidence

Provider tickets and responses should be linked to the TOVARYN incident where relevant.

---

# 56. Ownership of Temporary Fix

A temporary mitigation shall have an owner responsible for permanent remediation or formal acceptance.

---

# 57. Temporary Configuration

Temporary configuration changes shall not silently become permanent.

---

# 58. Technical Debt

Recurring operational work caused by design deficiencies should enter engineering backlog/risk management.

---

# 59. Service Review

Critical services should periodically review:

- Ownership
- alert quality
- runbooks
- capacity
- dependency changes
- recovery procedures

---

# 60. Operational Scorecards

Service reviews may use operational indicators, but they shall not become simplistic individual engineer rankings.

---

# 61. Service Health Review

Review should ask:

1. What incidents occurred?
2. What degraded?
3. What nearly failed?
4. What recurring alerts exist?
5. Are recovery procedures current?
6. Has architecture changed?

---

# 62. Ownership and Releases

Owning teams remain accountable for operational readiness of new releases.

---

# 63. Ownership and Security

Owners shall remediate security issues according to risk and security governance.

---

# 64. Ownership and Dependencies

A service owner shall know critical upstream/downstream dependencies.

---

# 65. Dependency Change

Material dependency changes shall trigger review of:

- Runbooks
- dashboards
- alerts
- recovery assumptions

---

# 66. Ownership and Data

Owners shall understand the classification and ownership of data handled by the service.

---

# 67. Ownership and Tenancy

Multi-tenant service owners shall understand tenant-isolation controls.

---

# 68. Machine-Owned Work

Automated workers/schedulers still require human/team ownership.

---

# 69. AI Services

AI-based services shall have normal operational ownership despite probabilistic behavior.

---

# 70. Degraded AI

Where AI is nonessential, owners should design graceful degradation rather than paging as though core banking has stopped.

---

# 71. On-Call Metrics

Potential operational indicators include:

- Page volume
- actionable-page ratio
- recurring alert rate
- acknowledgement delay
- escalation frequency

These should improve the system rather than punish responders.

---

# 72. Post-Incident Ownership

Corrective actions shall have explicit owners.

---

# 73. Ownership Audit

Periodic review should detect:

- Services with no owner
- stale escalation contacts
- dead runbook links
- alerts routing to former teams
- retired services still running

---

# 74. Acceptance Criteria

Service Ownership and On-Call is acceptable when:

1. every production service has an accountable owner.
2. operational and technical ownership are distinguishable where needed.
3. critical integrations have internal owners and escalation paths.
4. alerts route to qualified responders.
5. responders have required access and runbooks before joining rotation.
6. financial runbooks document unknown-outcome and duplicate risk.
7. ownership transfer includes operational artifacts.
8. recurring pages generate corrective work.
9. escalation does not depend on undocumented personal knowledge.
10. ownership remains current throughout the service lifecycle.
