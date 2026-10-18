---
id: BOS-IMPL-CHECK-001
title: Implementation Checklists
version: 1.0.0
status: Draft
owner: Engineering, Platform Engineering, Quality Engineering & Product
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-09-25
---

# TOVARYN Implementation Checklists

## 1. Purpose

This document provides implementation checklists for TOVARYN engineering teams.

These checklists complement—not replace—the detailed architecture, engineering, API, database, UX, security, and implementation specifications.

Items marked not applicable should be explicitly assessed rather than silently ignored for high-risk changes.

---

# 2. Feature Readiness Checklist

Before implementation:

- [ ] Requirement has an identifiable owner.
- [ ] Requirement/module ID exists.
- [ ] Business outcome is understood.
- [ ] Source-of-truth ownership is clear.
- [ ] CBA vs TOVARYN responsibility is clear.
- [ ] Required roles/personas are identified.
- [ ] Authorization requirements are defined.
- [ ] Tenant implications are assessed.
- [ ] Data classification is known.
- [ ] Audit requirements are identified.
- [ ] Integration dependencies are identified.
- [ ] Financial impact is assessed.
- [ ] Unknown-outcome handling is considered.
- [ ] UX states are defined.
- [ ] NFRs are identified.
- [ ] Required ADR exists for unresolved architectural choices.

---

# 3. Service Creation Checklist

For a new backend service:

- [ ] Stable service name/ID assigned.
- [ ] Owning team assigned.
- [ ] Service responsibility documented.
- [ ] Explicit non-responsibilities documented.
- [ ] Owned data identified.
- [ ] APIs documented.
- [ ] events produced documented.
- [ ] events consumed documented.
- [ ] dependencies documented.
- [ ] machine identity configured.
- [ ] least-privilege database access configured.
- [ ] configuration validated at startup.
- [ ] secrets externalized.
- [ ] health endpoints implemented.
- [ ] structured logging implemented.
- [ ] metrics implemented.
- [ ] tracing/correlation implemented.
- [ ] runbook created.
- [ ] dashboard/alerts defined according to criticality.

---

# 4. API Checklist

For every new/changed API:

- [ ] Resource/action naming follows API conventions.
- [ ] API versioning impact assessed.
- [ ] OpenAPI contract updated.
- [ ] Stable operation ID assigned.
- [ ] Request schema defined.
- [ ] response schema defined.
- [ ] error responses defined.
- [ ] authentication defined.
- [ ] authorization defined.
- [ ] object-level authorization tested.
- [ ] tenant scope enforced.
- [ ] validation implemented server-side.
- [ ] sensitive response fields minimized.
- [ ] pagination defined for collections.
- [ ] filtering/sorting bounded.
- [ ] idempotency assessed.
- [ ] asynchronous behavior defined where required.
- [ ] rate limiting assessed.
- [ ] correlation supported.
- [ ] audit behavior defined where material.
- [ ] backward compatibility checked.

---

# 5. Financial Operation Checklist

For any operation capable of creating or influencing financial movement:

- [ ] System of Record identified.
- [ ] Financial authority identified.
- [ ] Money representation exact.
- [ ] Currency explicit.
- [ ] rounding rule explicit.
- [ ] business date semantics explicit.
- [ ] idempotency required and implemented.
- [ ] stable operation ID generated.
- [ ] external/provider reference stored where available.
- [ ] timeout semantics documented.
- [ ] retry safety classified.
- [ ] blind retry prevented where unsafe.
- [ ] `UNKNOWN_OUTCOME` or equivalent supported.
- [ ] status enquiry supported where provider allows.
- [ ] reconciliation evidence available.
- [ ] duplicate submission tested.
- [ ] timeout-after-processing tested.
- [ ] audit evidence generated.
- [ ] operational investigation workflow documented.

---

# 6. CBA Integration Checklist

- [ ] Interaction occurs through approved integration/adapter boundary.
- [ ] No direct channel-to-CBA access.
- [ ] CBA ownership remains intact.
- [ ] CBA-specific model isolated.
- [ ] authentication secured.
- [ ] timeout configured.
- [ ] retry behavior classified.
- [ ] status enquiry implemented where available.
- [ ] CBA reference captured.
- [ ] errors mapped to TOVARYN model.
- [ ] raw CBA errors not exposed to users.
- [ ] payload logging redacted.
- [ ] sandbox/simulator tests exist.
- [ ] reconciliation requirements covered.
- [ ] runbook exists.

---

# 7. External Integration Checklist

- [ ] Integration registered.
- [ ] Business owner identified.
- [ ] Technical owner identified.
- [ ] environments separated.
- [ ] credentials stored securely.
- [ ] credential rotation supported.
- [ ] certificate expiry monitored where applicable.
- [ ] timeout configured.
- [ ] retry policy configured.
- [ ] provider rate limits understood.
- [ ] malformed response tested.
- [ ] outage behavior tested.
- [ ] monitoring/dashboard implemented.
- [ ] alert routing configured.
- [ ] runbook created.
- [ ] provider version/deprecation tracked.

---

# 8. Event Producer Checklist

- [ ] Event has documented business meaning.
- [ ] Event name follows conventions.
- [ ] schema version defined.
- [ ] event ID included.
- [ ] occurrence timestamp included.
- [ ] tenant context included where required.
- [ ] correlation included.
- [ ] sensitive data minimized.
- [ ] publication reliability assessed.
- [ ] transactional outbox used where required.
- [ ] compatibility rules checked.
- [ ] event catalog updated.

---

# 9. Event Consumer Checklist

- [ ] Consumer owner identified.
- [ ] duplicate delivery assumed.
- [ ] deduplication/idempotency implemented where needed.
- [ ] ordering assumptions documented.
- [ ] retry policy bounded.
- [ ] dead-letter behavior defined.
- [ ] replay behavior tested.
- [ ] schema compatibility tested.
- [ ] tenant context validated.
- [ ] consumer lag observable.
- [ ] failure runbook exists.

---

# 10. Database Table Checklist

- [ ] Owning domain identified.
- [ ] Table purpose documented.
- [ ] Primary key follows identifier strategy.
- [ ] tenant scope defined.
- [ ] data classification defined.
- [ ] authoritative vs derived status defined.
- [ ] money types exact.
- [ ] timestamp semantics explicit.
- [ ] constraints defined.
- [ ] uniqueness enforced where required.
- [ ] indexes justified by query patterns.
- [ ] retention requirements defined.
- [ ] audit requirements assessed.
- [ ] backup/recovery coverage confirmed.

---

# 11. Database Migration Checklist

- [ ] Migration version-controlled.
- [ ] Migration reviewed.
- [ ] Forward migration tested.
- [ ] Upgrade from representative prior schema tested.
- [ ] mixed-version compatibility assessed.
- [ ] lock risk assessed.
- [ ] data volume assessed.
- [ ] backfill bounded/resumable where required.
- [ ] backup/recovery prepared for high-risk migration.
- [ ] destructive change delayed until consumers removed.
- [ ] validation query/process defined.
- [ ] rollback or forward-fix plan documented.

---

# 12. Multi-Tenant Checklist

- [ ] Approved tenancy model followed.
- [ ] Tenant derived from trusted context.
- [ ] Tenant scope applied to persistence.
- [ ] Tenant scope applied to cache.
- [ ] Tenant scope applied to search.
- [ ] Tenant scope applied to object storage.
- [ ] Tenant scope applied to events where required.
- [ ] cross-tenant API tests exist.
- [ ] administrative cross-tenant access explicitly authorized.
- [ ] active tenant visible in privileged UX.
- [ ] tenant switch clears scoped client/cache state.

---

# 13. IAM Checklist

- [ ] Human/machine identity distinction preserved.
- [ ] Authentication uses approved IdP.
- [ ] MFA requirement assessed.
- [ ] permissions follow capability model.
- [ ] deny-by-default behavior verified.
- [ ] object-level authorization implemented.
- [ ] tenant authorization implemented.
- [ ] privileged actions identified.
- [ ] step-up authentication assessed.
- [ ] session expiry/revocation supported.
- [ ] security events logged.
- [ ] permission changes audited.

---

# 14. Secret Checklist

- [ ] No secret in source code.
- [ ] No secret in frontend bundle.
- [ ] No secret in committed `.env`.
- [ ] Secret stored in approved manager.
- [ ] Service receives only required secret.
- [ ] environment-specific secret used.
- [ ] rotation process exists.
- [ ] logs redact secret.
- [ ] CI does not expose secret.
- [ ] compromise/revocation process documented.

---

# 15. Frontend Feature Checklist

- [ ] UX specification followed.
- [ ] Design-system components used.
- [ ] responsive behavior defined.
- [ ] accessibility considered.
- [ ] loading state implemented.
- [ ] empty state implemented.
- [ ] validation state implemented.
- [ ] permission-denied state implemented.
- [ ] technical failure state implemented.
- [ ] unknown outcome implemented where applicable.
- [ ] user input preserved appropriately.
- [ ] server authorization remains authoritative.
- [ ] sensitive data not persisted unnecessarily.
- [ ] API errors mapped from structured model.
- [ ] telemetry excludes sensitive input.

---

# 16. Form Checklist

- [ ] Labels present.
- [ ] required fields identified.
- [ ] helper text meaningful.
- [ ] server-side validation exists.
- [ ] validation errors associated with fields.
- [ ] keyboard operation works.
- [ ] sensitive fields protected.
- [ ] money/currency inputs precise.
- [ ] date/business-date semantics correct.
- [ ] duplicate submission prevented.
- [ ] idempotency supported where required.
- [ ] confirmation used for high-risk action.
- [ ] dirty-state/navigation behavior defined.

---

# 17. Table/Data Grid Checklist

- [ ] Columns support actual user task.
- [ ] large data server-paginated.
- [ ] filtering bounded.
- [ ] deterministic sorting.
- [ ] status uses semantic component.
- [ ] money/date formatting consistent.
- [ ] sensitive fields masked.
- [ ] empty state distinct from error.
- [ ] refresh/freshness clear.
- [ ] keyboard/accessibility tested.
- [ ] bulk actions reviewed for safety.
- [ ] exports permission-controlled.

---

# 18. Workflow/Approval Checklist

- [ ] Maker identified.
- [ ] Checker/approver role identified.
- [ ] self-approval rule defined.
- [ ] workflow states explicit.
- [ ] transition rules explicit.
- [ ] approval consequence visible.
- [ ] before/after values shown where relevant.
- [ ] reject/return semantics distinct.
- [ ] reason captured where required.
- [ ] stale approval detected.
- [ ] delegation/escalation rules defined.
- [ ] SLA behavior defined.
- [ ] timeline/audit preserved.
- [ ] approval distinguished from execution.

---

# 19. Accessibility Checklist

- [ ] Semantic HTML used.
- [ ] Keyboard access tested.
- [ ] Focus visible.
- [ ] Focus management verified.
- [ ] Form labels/errors accessible.
- [ ] status not communicated by color alone.
- [ ] contrast checked.
- [ ] screen-reader names available.
- [ ] tables have appropriate semantics.
- [ ] zoom/reflow tested.
- [ ] reduced-motion preference respected where applicable.
- [ ] automated accessibility test passed.
- [ ] manual accessibility test performed for critical journeys.

---

# 20. Security Checklist

- [ ] Threat model reviewed for high-risk change.
- [ ] inputs validated.
- [ ] output encoded.
- [ ] authorization server-side.
- [ ] tenant isolation tested.
- [ ] sensitive data minimized.
- [ ] secrets externalized.
- [ ] logs redacted.
- [ ] dependencies scanned.
- [ ] security tests passed.
- [ ] file upload security applied where relevant.
- [ ] rate/abuse controls assessed.
- [ ] audit generated for material actions.

---

# 21. Observability Checklist

- [ ] Structured logs implemented.
- [ ] Correlation propagated.
- [ ] service/version metadata included.
- [ ] metrics implemented.
- [ ] traces implemented where required.
- [ ] health checks correct.
- [ ] dependency telemetry exists.
- [ ] unknown outcomes measurable.
- [ ] sensitive telemetry excluded.
- [ ] dashboard updated.
- [ ] actionable alerts configured.
- [ ] runbook linked.

---

# 22. Infrastructure Checklist

- [ ] Infrastructure declared as code where practical.
- [ ] public exposure minimized.
- [ ] database private.
- [ ] cache private.
- [ ] broker private.
- [ ] management interfaces restricted.
- [ ] service identity configured.
- [ ] least privilege configured.
- [ ] encryption in transit configured.
- [ ] encryption at rest configured.
- [ ] capacity monitoring configured.
- [ ] backup configured.
- [ ] restore tested.
- [ ] single points of failure assessed.

---

# 23. CI Checklist

- [ ] Formatting/linting passes.
- [ ] Type checks pass.
- [ ] Unit tests pass.
- [ ] contract tests pass where applicable.
- [ ] migration tests pass.
- [ ] security scans pass.
- [ ] secret scan passes.
- [ ] artifact built once.
- [ ] artifact immutable.
- [ ] SBOM generated where supported.
- [ ] artifact traceable to commit.

---

# 24. Pre-Production Checklist

- [ ] QA/integration testing complete.
- [ ] critical E2E journeys pass.
- [ ] performance requirements verified where applicable.
- [ ] resilience scenarios tested where applicable.
- [ ] accessibility checks complete.
- [ ] operational dashboards ready.
- [ ] alerts ready.
- [ ] runbooks ready.
- [ ] deployment plan ready.
- [ ] recovery plan ready.
- [ ] release evidence assembled.

---

# 25. Production Deployment Checklist

- [ ] Correct artifact selected.
- [ ] Production approval obtained where required.
- [ ] Environment confirmed.
- [ ] Configuration version confirmed.
- [ ] Secret references confirmed.
- [ ] Migration sequence confirmed.
- [ ] Dependency health confirmed.
- [ ] Deployment initiated through controlled pipeline.
- [ ] Deployment marker generated.
- [ ] readiness verified.
- [ ] smoke tests completed.
- [ ] critical business behavior verified.
- [ ] telemetry reviewed.

---

# 26. Financial Release Checklist

For releases touching financial flows:

- [ ] Duplicate processing monitored.
- [ ] unknown outcomes monitored.
- [ ] CBA/provider status verified.
- [ ] reconciliation verified.
- [ ] financial audit evidence verified.
- [ ] retry behavior verified.
- [ ] operations team aware of changed behavior.
- [ ] kill switch/containment mechanism understood where applicable.

---

# 27. Post-Deployment Checklist

- [ ] Error rate normal.
- [ ] latency normal.
- [ ] dependencies healthy.
- [ ] queues healthy.
- [ ] database healthy.
- [ ] integrations healthy.
- [ ] critical journeys operational.
- [ ] no unexpected security alerts.
- [ ] no abnormal unknown outcomes.
- [ ] release marked complete after required observation.

---

# 28. Rollback Checklist

- [ ] Rollback trigger confirmed.
- [ ] Incident owner identified.
- [ ] Previous artifact available.
- [ ] database compatibility checked.
- [ ] event compatibility checked.
- [ ] worker/message impact checked.
- [ ] external side effects assessed.
- [ ] rollback or roll-forward selected.
- [ ] traffic/feature containment applied where required.
- [ ] post-recovery verification completed.
- [ ] incident evidence preserved.

---

# 29. Definition of Done Checklist

A TOVARYN implementation is not Done until applicable:

- [ ] Requirement satisfied.
- [ ] Code reviewed.
- [ ] Tests passed.
- [ ] security requirements satisfied.
- [ ] UX/accessibility satisfied.
- [ ] API/event/database contracts updated.
- [ ] audit behavior verified.
- [ ] observability implemented.
- [ ] operational documentation complete.
- [ ] deployment/recovery validated.
- [ ] traceability maintained.

---

# 30. Production Readiness Sign-Off

For high-risk capabilities, sign-off should record applicable owners from:

```text id="check1"
Product
Engineering
Quality Engineering
Security
Platform / SRE
Operations
Compliance / Risk where required
```

Sign-off does not replace technical gates.

---

# 31. Checklist Governance

These checklists shall evolve as TOVARYN architecture and operational maturity evolve.

A recurring incident caused by a missing control should result in consideration of a new checklist/gate.

---

# 32. Acceptance Criteria

The checklist framework is acceptable when:

1. teams can use it during feature design, implementation, testing, and deployment.
2. financial changes receive stronger checks than ordinary low-risk UI changes.
3. security, tenancy, audit, accessibility, and observability are included in Definition of Done.
4. production readiness includes operational ownership.
5. rollback/recovery is considered before production.
6. checklists reference the authoritative detailed TOVARYN specifications rather than replacing them.
