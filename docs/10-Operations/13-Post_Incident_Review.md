---
id: BOS-OPS-PIR-001
title: Post-Incident Review
version: 1.0.0
status: Draft
owner: SRE, Engineering, Platform Operations & Incident Management
category: Operations
parent: TOVARYN Operations Documentation
last_updated: 2026-09-25
---

# TOVARYN Post-Incident Review

## 1. Purpose

This document defines the TOVARYN process for reviewing material incidents after stabilization.

The objective is to understand what happened, why the system allowed it to happen, how response performed, and what improvements are required.

---

# 2. Core Principle

> Post-Incident Review exists to improve TOVARYN systems and operational controls through evidence-based learning.

---

# 3. Review Objectives

A Post-Incident Review should determine:

1. What happened?
2. What was the impact?
3. How was it detected?
4. Why did it happen?
5. Why did existing controls not prevent or contain it?
6. How effective was the response?
7. What should change?

---

# 4. Review Trigger

A PIR should be considered for:

- Major incidents
- financial-integrity incidents
- security incidents
- significant customer impact
- repeated incidents
- major near misses
- failed disaster recovery
- material data-loss events

---

# 5. Near Miss

A near miss is an event that could reasonably have caused material impact but did not due to timing, luck, or an existing control.

Near misses can justify PIRs.

---

# 6. Review Timing

The review should begin after service stabilization and sufficient evidence collection.

Exact organizational timelines shall be governed by incident policy.

---

# 7. Review Owner

Every PIR shall have an owner responsible for completing the review and tracking corrective actions.

---

# 8. Participants

Participants may include:

```text id="pir1"
Incident Commander
Responders
Service Owners
SRE / Platform Operations
Security
Business Operations
Product
Finance / Reconciliation
Risk / Compliance
```

depending on incident type.

---

# 9. Evidence-Based Review

The PIR shall rely on evidence such as:

- Logs
- metrics
- traces
- audit records
- deployment history
- configuration changes
- incident timeline
- provider evidence
- reconciliation results

---

# 10. Fact vs Interpretation

The review shall distinguish:

```text id="pir2"
Observed Fact
Inference
Contributing Factor
Root Cause
Unresolved Question
```

---

# 11. Incident Summary

The summary should explain the incident in concise operational terms.

---

# 12. Impact

Document applicable:

- Customer impact
- tenant impact
- financial impact
- partner impact
- operational impact
- security/data impact

---

# 13. Impact Quantification

Use measured evidence where available.

Do not invent impact estimates merely to complete the document.

---

# 14. Timeline

Maintain a chronological incident timeline.

---

# 15. Timeline Example

```text id="pir3"
T0      Fault begins
T+5m    Alert generated
T+9m    Incident declared
T+18m   Root symptom isolated
T+30m   Mitigation applied
T+45m   Service restored
T+90m   Reconciliation completed
```

Actual values come from incident evidence.

---

# 16. Detection Analysis

Ask:

- What detected the issue?
- Was detection automatic?
- Did customers detect it first?
- Was the alert actionable?
- Could detection have occurred earlier?

---

# 17. Response Analysis

Evaluate:

- Incident declaration
- ownership
- communication
- escalation
- runbook quality
- access
- containment
- recovery

---

# 18. Recovery Analysis

Determine whether recovery:

- Restored technical health
- restored business processing
- preserved financial integrity
- required reconciliation
- introduced additional risk

---

# 19. Root Cause

Root cause describes the underlying condition(s) that enabled the incident.

---

# 20. Trigger vs Root Cause

Example:

```text id="pir4"
Trigger:
Server restarted unexpectedly.

Underlying Cause:
Critical queue state existed only in an unprotected container writable layer.

Contributing Control Gap:
No persistence-health monitoring or tested recovery procedure.
```

---

# 21. Human Error

"Human error" alone shall not be accepted as a sufficient root-cause analysis.

---

# 22. Human Action Analysis

If a human action contributed, investigate:

- Why was the action possible?
- Was the interface safe?
- Was approval required?
- Was the runbook clear?
- Could automation have prevented it?

---

# 23. Contributing Factors

Incidents often have multiple contributing factors.

---

# 24. Factor Categories

Potential categories include:

```text id="pir5"
Architecture
Code
Configuration
Infrastructure
Dependency
Monitoring
Testing
Documentation
Access Control
Process
Capacity
```

---

# 25. Five Whys

Five Whys may be used as an analytical technique but is not mandatory and should not force a single simplistic cause.

---

# 26. Control Analysis

For material incidents evaluate:

```text id="pir6"
Prevention
Detection
Containment
Recovery
```

---

# 27. Prevention

What control could have prevented the incident?

---

# 28. Detection

What control should have detected it earlier?

---

# 29. Containment

What could have reduced blast radius?

---

# 30. Recovery

What would have made restoration safer/faster?

---

# 31. Financial Incident Review

Financial incidents shall evaluate:

- Idempotency
- duplicate prevention
- timeout semantics
- unknown-outcome handling
- reconciliation
- CBA/provider evidence

---

# 32. Unknown Outcome

Determine whether TOVARYN correctly preserved ambiguous financial state.

---

# 33. Blind Retry

Any unsafe retry behavior shall be treated as a material control gap.

---

# 34. Reconciliation

Document whether reconciliation:

- detected the incident,
- supported recovery,
- identified residual exceptions.

---

# 35. Security Incident Review

Security PIRs should evaluate:

- Initial access
- privilege
- detection
- containment
- credential/key exposure
- data access
- evidence quality

---

# 36. Sensitive PIR

Security-sensitive PIR information may require restricted access.

---

# 37. Dependency Incident

Review provider:

- Failure behavior
- timeout handling
- retry behavior
- escalation
- fallback/degradation

---

# 38. Change-Related Incident

If triggered by change, review:

```text id="pir7"
Testing
Review
Approval
Deployment
Monitoring
Rollback
Post-Deployment Validation
```

---

# 39. Database Incident

Review:

- Backup
- restore capability
- migration behavior
- access
- locking
- capacity
- recovery

---

# 40. Queue Incident

Review:

- Persistence
- acknowledgement
- retry
- duplicate handling
- dead-letter behavior
- recovery

---

# 41. Monitoring Review

Ask:

1. Did monitoring detect the issue?
2. Was the signal actionable?
3. Did alert routing work?
4. Was there alert noise?
5. Was important telemetry missing?

---

# 42. Runbook Review

Determine whether:

- Correct runbook existed.
- responders found it.
- instructions worked.
- instructions were safe.
- it needs revision.

---

# 43. Access Review

Determine whether responders had appropriate access without requiring unsafe privilege escalation.

---

# 44. Communication Review

Evaluate internal and external communication for:

- Accuracy
- consistency
- timeliness
- clear distinction between fact and hypothesis

---

# 45. What Went Well

Capture controls or actions that reduced impact.

---

# 46. What Went Poorly

Capture specific system/process weaknesses.

---

# 47. Luck

If impact was limited primarily by luck, document that explicitly.

---

# 48. Corrective Actions

Corrective actions shall be:

```text id="pir8"
Specific
Owned
Prioritized
Trackable
Verifiable
```

---

# 49. Action Categories

Actions may target:

- Architecture
- code
- infrastructure
- monitoring
- security
- testing
- runbooks
- capacity
- process
- training

---

# 50. Action Priority

Priority shall reflect risk and business impact rather than arbitrary document severity.

---

# 51. Action Owner

Every corrective action shall have an accountable owner.

---

# 52. Action Tracking

Corrective actions shall remain visible until:

```text id="pir9"
Completed
Accepted as Risk
Superseded
```

according to governance.

---

# 53. Completion Evidence

An action is not complete merely because a ticket is closed.

Evidence should show the intended control exists.

---

# 54. Recurring Incident

Repeated recurrence should trigger review of whether previous actions addressed the actual cause.

---

# 55. Systemic Issue

A defect affecting multiple services should produce platform-level remediation rather than repeated local fixes.

---

# 56. Architecture Feedback

Architectural weaknesses shall feed the ADR/architecture process.

---

# 57. Engineering Feedback

Code/testing weaknesses shall feed engineering standards and implementation.

---

# 58. Operational Feedback

Monitoring/runbook/process gaps shall feed Operations documentation.

---

# 59. Product Feedback

Product/workflow design contributing to operational risk shall feed Product requirements.

---

# 60. Security Feedback

Security control gaps shall feed Security architecture and implementation.

---

# 61. Review Approval

PIR review/acknowledgement may be required from appropriate service/business/security owners depending on severity.

---

# 62. PIR Template

```markdown id="pir10"
# Incident <ID> Post-Incident Review

## Executive Summary

## Impact

## Detection

## Timeline

## Technical Details

## Root Cause

## Contributing Factors

## Response Analysis

## Financial / Security Analysis

## What Went Well

## What Went Poorly

## Corrective Actions

## Outstanding Questions

## References
```

---

# 63. PIR Metadata

```yaml id="pir11"
incident_id: INC-XXXX
service: <service>
owner: <team>
severity: <classification>
incident_start: <timestamp>
incident_end: <timestamp>
review_status: Draft
```

---

# 64. Blameless Does Not Mean Accountability-Free

A learning-oriented PIR may still identify:

- control violations
- unauthorized actions
- governance failures

where evidence supports them.

The goal is accurate system improvement, not avoidance of accountability.

---

# 65. Confidentiality

PIR distribution shall respect:

- Security sensitivity
- customer information
- legal privilege
- contractual restrictions

where applicable.

---

# 66. Metrics

PIR data may support trends such as:

- Recurring causes
- monitoring gaps
- failed changes
- dependency failures
- repeated operational debt

---

# 67. AI Assistance

AI may assist with:

- Timeline summarization
- evidence organization
- action-item extraction

but conclusions shall be reviewed by accountable humans.

---

# 68. Acceptance Criteria

Post-Incident Review is acceptable when:

1. material incidents are reviewed using evidence.
2. impact and timeline are documented.
3. triggers are distinguished from underlying causes.
4. human error is not used as a shallow final explanation.
5. prevention, detection, containment, and recovery are analyzed.
6. financial incidents examine idempotency, unknown outcomes, and reconciliation.
7. monitoring/runbook/access performance is reviewed.
8. corrective actions have owners.
9. recurring incidents trigger deeper review.
10. findings feed back into product, architecture, engineering, security, and operations.
