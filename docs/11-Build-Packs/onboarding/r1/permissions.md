# Onboarding permissions — r1

Actor-action-resource-tenant-branch matrix for the J2 onboarding policy slice. Enforcement lives in the durable request/approval workflow store and the HTTP boundary (B13/B04a/B08a); the onboarding policy config itself is read-only and enforces no actor rule.

| Actor | Action | Resource | Tenant | Branch | Condition / notes |
|---|---|---|---|---|---|
| maker (staff) | `request.create` | onboarding client request | scoped to caller | scoped to caller | Creates `PENDING_APPROVAL` request; must differ from checker |
| checker (staff) | `workflow.approve` | onboarding client request | scoped to caller | scoped to caller | Approve/reject; denied when actor is the request's maker |
| checker (staff) | `workflow.reject` | onboarding client request | scoped to caller | scoped to caller | Same permission as approve; self-rejection forbidden |
| any staff | `request.assign` | onboarding client request | scoped to caller | scoped to caller | Assign/reassign checker while `PENDING_APPROVAL` only |
| any staff | `request.view` | onboarding client request / queue | scoped to caller | scoped to caller | Read-only detail and queue |
| any staff | `operation.view` | operation | scoped to caller | scoped to caller | Read operation status for UNKNOWN enquiry (B17) |

**Maker/checker separation.** Approve and reject require `workflow.approve` and are denied with 409 when the actor is the maker of the underlying request. The checker who approves must not also resolve the resulting operation (B17 dual control).

**Denial behavior.** Validation and authorization failures return the standard `ErrorEnvelope` without leaking object existence. Denials on the durable request path are audited (B13c).

**Idempotency.** Every mutating action requires `Idempotency-Key` (8–255 chars) scoped to `(tenant, actor, operation, key)` plus payload fingerprint; identical replay returns the same result, changed payload conflicts.

**Optimistic locking.** Mutating actions require `expected_version`; a stale version is a 409, not an overwrite.

**Service identity / delegated access.** None used in this slice.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
