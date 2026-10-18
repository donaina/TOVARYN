---
id: BOS-ENG-OBS-001
title: Observability Engineering Standards
version: 1.0.0
status: Draft
owner: Engineering & Platform Reliability
category: Engineering
parent: TOVARYN Observability Architecture
last_updated: 2026-09-24
---

# TOVARYN Observability Engineering Standards

## 1. Purpose

This document defines implementation standards for application and service observability across TOVARYN.

It covers:

- Structured logs
- Correlation
- Metrics
- Traces
- Health
- Alerts
- SLI/SLO instrumentation
- Queue monitoring
- External dependency monitoring
- Sensitive-data handling

---

# 2. Core Principle

> A production service is incomplete if operators cannot determine whether it is healthy, degraded, failing, or recovering.

---

# 3. Telemetry Types

Every critical service shall produce appropriate:

```text id="obseng1"
Logs
Metrics
Health
```

Distributed traces are required where they materially improve cross-service diagnosis.

---

# 4. Standard Service Metadata

Telemetry shall identify, where applicable:

- Service name
- Service version
- Environment
- Instance
- Tenant where safe/useful
- Correlation ID

---

# 5. Structured Logging

Logs shall use machine-readable structured fields.

Recommended conceptual example:

```json id="obseng2"
{
  "level": "error",
  "message": "Core banking request timed out",
  "service": "transfer-service",
  "operation": "create_transfer",
  "correlation_id": "...",
  "provider": "core-banking",
  "duration_ms": 5020,
  "error_category": "timeout"
}
```

---

# 6. Log Message Style

Messages should describe an event clearly.

Prefer:

```text id="obseng3"
"Webhook delivery failed"
```

with structured fields.

Avoid dynamically embedding every value into one unstructured sentence.

---

# 7. Log Levels

Recommended semantics:

## DEBUG

Detailed development/troubleshooting information.

## INFO

Normal significant application events.

## WARN

Unexpected or degraded condition that does not yet represent full failure.

## ERROR

Operation or component failure requiring attention or investigation.

---

# 8. Error Logging

An exception should generally be logged once at the layer responsible for handling/reporting it.

Avoid duplicated stack traces at every call layer.

---

# 9. Sensitive Data

Logs shall not contain:

- Passwords
- PIN
- CVV
- private keys
- full tokens
- API secrets

Sensitive business data shall be minimized.

---

# 10. Redaction

Known sensitive fields shall use centralized redaction where practical.

---

# 11. Correlation ID

Every material incoming request shall receive or propagate a correlation ID.

---

# 12. Correlation Propagation

Correlation shall propagate through:

- HTTP
- Queue messages
- Domain events
- Integration Hub
- scheduled jobs
- workflows

where appropriate.

---

# 13. Trace IDs

Where distributed tracing is used, logs should include trace identifiers to connect logs and traces.

---

# 14. Metrics Naming

Metric names shall be consistent and domain-readable.

Conceptual examples:

```text id="obseng4"
tovaryn_http_requests_total
tovaryn_http_request_duration_seconds
tovaryn_webhook_delivery_failures_total
tovaryn_queue_oldest_message_seconds
```

Final conventions depend on the selected telemetry backend.

---

# 15. Metric Labels

Labels/tags shall use bounded cardinality.

Avoid labels containing:

- Customer ID
- transaction ID
- correlation ID
- arbitrary URL
- arbitrary exception messages

in high-volume metrics.

---

# 16. Request Metrics

HTTP/API services should expose:

- Request count
- latency
- response status category
- active requests where useful

---

# 17. Dependency Metrics

For important dependencies record:

- Request count
- success
- failure category
- latency
- timeout

---

# 18. Database Metrics

Services/platforms should observe:

- Pool utilization
- acquisition delay
- query latency
- connection failure

Infrastructure should additionally observe database-level metrics.

---

# 19. Cache Metrics

Applicable metrics include:

- Hit
- miss
- error
- latency
- connection failure
- eviction

---

# 20. Queue Metrics

Every critical queue shall expose:

- Depth
- oldest-message age
- processing rate
- failure
- retry
- DLQ

---

# 21. Consumer Lag

Streaming/event consumers shall expose lag where supported.

---

# 22. Worker Metrics

Workers should expose:

- Jobs started
- jobs completed
- jobs failed
- duration
- retry
- concurrency

---

# 23. Scheduler Metrics

Scheduled jobs shall expose:

- Expected run
- start
- finish
- success/failure
- duration
- delay
- missed execution

---

# 24. Webhook Metrics

Webhook infrastructure shall expose:

- Delivery attempts
- success
- failure
- retries
- latency
- disabled endpoints

---

# 25. Integration Metrics

External integration metrics shall use normalized result categories.

Examples:

```text id="obseng5"
success
business_rejection
timeout
provider_unavailable
unknown_outcome
```

---

# 26. Financial Ambiguity Metric

Unknown financial outcomes shall have a dedicated metric or measurable state.

They shall not disappear into generic errors.

---

# 27. Health Endpoints

Every service shall expose standardized:

- Liveness
- readiness

---

# 28. Health Endpoint Security

Health endpoints shall not reveal:

- Credentials
- full connection strings
- sensitive infrastructure detail

---

# 29. Dependency Health

Readiness should only depend on dependencies required for safe processing.

Optional dependency outages should appear as degradation rather than unnecessarily making a service fully unavailable.

---

# 30. Distributed Tracing

Trace spans should exist around significant:

- Inbound requests
- database queries
- external calls
- queue operations
- integration operations

where tracing is supported.

---

# 31. Span Attributes

Useful attributes may include:

- Operation
- service
- provider
- environment
- result category

Avoid sensitive or unbounded values.

---

# 32. Sampling

Trace sampling policy shall not discard all failed or high-latency requests if the telemetry technology supports targeted retention.

---

# 33. SLI Definitions

Every critical production service shall identify suitable SLIs.

Examples:

- Availability
- success rate
- latency
- processing delay
- queue age

---

# 34. SLO Definitions

SLOs shall be documented with:

- Indicator
- target
- measurement period
- exclusions where applicable
- owner

---

# 35. Business SLIs

Some critical workflows may require end-to-end business indicators.

Example:

```text id="obseng6"
Percentage of approved transfer requests that obtain a final known outcome within X minutes.
```

Exact target values shall be defined from business requirements rather than invented.

---

# 36. Alert Rules

Alerts shall correspond to actionable operational conditions.

---

# 37. Alert Content

Alerts should include:

- Service
- environment
- condition
- severity
- duration
- dashboard
- runbook

---

# 38. Alert Thresholds

Thresholds shall be based on:

- SLO
- baseline
- capacity
- business impact

rather than arbitrary numbers.

---

# 39. Alert Noise

Teams shall monitor and reduce:

- Repeated non-actionable alerts
- Alerts that always self-resolve
- Duplicate alerts for one root cause

---

# 40. Alert Severity

Severity shall represent impact, not just technical error type.

---

# 41. Runbook Linkage

Critical alerts shall link to a corresponding runbook where possible.

---

# 42. Deployment Markers

Observability dashboards should show deployment/release events to help correlate regressions.

---

# 43. Version Metrics

Service version shall be queryable through telemetry or service metadata.

---

# 44. Dashboard Standards

A production service dashboard should normally include:

- Request rate
- errors
- latency
- resource pressure
- dependency status

plus domain-specific indicators.

---

# 45. Golden Signal Dashboard

For request services, at minimum monitor:

- Traffic
- errors
- latency
- saturation

where meaningful.

---

# 46. Business Dashboards

Operational business dashboards should use appropriately governed data sources rather than raw logs when accuracy/history matters.

---

# 47. Log Retention

Log retention shall be defined based on:

- Troubleshooting
- investigation
- cost
- data sensitivity

---

# 48. Audit Separation

Application logs shall not be treated as the sole durable audit record for regulated or controlled actions.

---

# 49. Telemetry Failure

Applications shall not normally fail a banking operation solely because telemetry export is temporarily unavailable.

Telemetry pipelines should buffer/drop according to controlled policy rather than blocking core processing indefinitely.

---

# 50. Telemetry Backpressure

Telemetry libraries shall have bounded resource usage.

An unavailable log collector shall not consume unlimited application memory.

---

# 51. Production Debug Logging

Temporary debug logging shall be:

- Time-bound
- approved
- monitored
- removed after investigation

---

# 52. PII Searchability

Sensitive customer values shall not be made broadly searchable in centralized logging without a defined support/security use case.

---

# 53. Synthetic Monitoring

Critical public/service entry points should have safe synthetic monitoring where useful.

---

# 54. External Dependency Monitoring

High-impact providers should have independent health visibility rather than relying only on customer error reports.

---

# 55. CBA Monitoring

Core Banking connectivity monitoring should distinguish:

- API unreachable
- elevated latency
- authentication failure
- business rejection increase
- partial capability failure

---

# 56. Command Center Integration

Summarized health information may feed the Bank Command Center.

The source observability platform remains authoritative for technical telemetry.

---

# 57. Observability Testing

Automated tests should verify critical instrumentation such as:

- Correlation propagation
- expected audit event
- health endpoint
- key metric emission

where practical.

---

# 58. Production Readiness

A service shall not be considered production-ready until:

```text id="obseng7"
[ ] Logs exist
[ ] Sensitive fields are redacted
[ ] Metrics exist
[ ] Correlation works
[ ] Health endpoints work
[ ] Critical alerts exist
[ ] Dashboard exists
[ ] Runbook exists
```

---

# 59. Acceptance Criteria

Observability Engineering Standards are adopted when:

1. Production logs are structured.
2. Critical flows are correlated.
3. Sensitive data is excluded or redacted.
4. Queue and worker backlog is measurable.
5. Dependency latency/failure is measurable.
6. Unknown outcomes are visible.
7. SLOs can be measured.
8. Alerts are actionable.
9. Critical services have dashboards and runbooks.
10. Telemetry failure cannot create uncontrolled application failure.
