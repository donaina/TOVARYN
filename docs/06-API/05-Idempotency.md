---
id: BOS-API-IDEM-001
title: API Idempotency
version: 1.1.2-draft
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-10-22
---

# TOVARYN API Idempotency

## 1. Purpose

This document defines how TOVARYN APIs prevent unsafe duplicate effects when the same operation is submitted more than once.

Idempotency is especially important for:

- Transfers
- Payment initiation
- Account creation
- Card issuance
- Partner operations
- Webhook-triggered commands
- Any command that may be retried by clients, gateways, workers, or infrastructure

The objective is to ensure that duplicate delivery does not create duplicate business effects.

---

# 2. Core Principle

> The same logical command, submitted repeatedly with the same valid idempotency key, shall not create repeated business side effects.

---

# 3. Idempotency vs Retry

Idempotency enables safer retries.

It does not mean every failed or timed-out request should be retried automatically.

Particularly:

```text id="idem1"
Timeout
≠
Confirmed Failure
```

---

# 4. Eligible Endpoints

Idempotency should be considered for state-changing endpoints where duplicates are unsafe.

Examples:

```text id="idem2"
POST /transfers
POST /accounts
POST /cards
POST /partners
POST /payouts
```

---

# 5. Idempotency Header

Recommended header:

```text id="idem3"
Idempotency-Key: <client-generated-key>
```

---

# 6. Key Requirements

An idempotency key shall be:

- Unique within its defined scope
- Stable for retries of the same logical request
- Generated before the request is sent

---

# 7. Key Scope

The effective key scope shall include enough context to avoid collisions.

Conceptually:

```text id="idem4"
tenant
+
client/application
+
operation
+
idempotency_key
```

---

# 8. Same Key, Same Request

When a client repeats the same eligible operation using:

- Same idempotency key
- Semantically same request

TOVARYN should return the same effective operation result or current operation reference.

---

# 9. Same Key, Different Request

Reusing an existing key with materially different request data shall fail.

Recommended error:

```text id="idem5"
409 Conflict
BANKOS_IDEMPOTENCY_KEY_REUSED
```

---

# 10. Request Fingerprint

TOVARYN may calculate a request fingerprint from canonicalized relevant request fields.

Conceptual record:

```text id="idem6"
key
operation
scope
request_hash
status
response_reference
created_at
expires_at
```

---

# 11. Canonicalization

Request fingerprinting shall avoid accidental mismatch caused only by irrelevant serialization differences.

For example:

```text id="idem7"
{
  "amount": "100.00",
  "currency": "NGN"
}
```

and an equivalent representation may require canonical normalization before hashing if the contract permits both.

---

# 12. In-Progress Request

When the same key is received while the original request is still processing, TOVARYN shall not start another independent execution.

Possible response:

```text id="idem8"
202 Accepted
```

with the original operation reference.

---

# 13. Successful Original Request

A repeated request after successful completion should return:

- Original result
- original resource
- or stable operation reference

according to endpoint contract.

---

# 14. Failed Original Request

Idempotency behavior after failure depends on failure finality.

TOVARYN shall distinguish:

- Definitive failure
- retryable technical failure
- unknown outcome

---

# 15. Definitive Failure

Where an operation definitely did not execute, the API may permit controlled retry according to contract.

---

# 16. Unknown Outcome

If the original operation outcome is unknown, the idempotency record shall preserve that ambiguity.

The same key shall not start a fresh financial operation.

Instead:

```text id="idem9"
Original Operation
→ UNKNOWN
→ Status Enquiry
→ Reconciliation
→ Final Resolution
```

---

# 17. External Provider Idempotency

If an external provider supports its own idempotency/reference mechanism, TOVARYN should propagate a stable external operation reference where appropriate.

Internal and provider idempotency shall not be assumed identical.

---

# 18. Provider Without Idempotency

Where a provider lacks idempotency support, TOVARYN shall use additional controls such as:

- Stable transaction reference
- status enquiry
- deduplication
- reconciliation

---

# 19. Idempotency Persistence

Idempotency state shall use durable persistence where losing it could permit duplicate material effects.

A volatile cache alone is insufficient for high-risk financial idempotency.

---

# 20. Retention

Idempotency records shall have a retention window appropriate to:

- Client retry behavior
- financial settlement period
- provider behavior
- dispute/investigation needs

No universal duration is imposed.

---

# 21. Expired Key

Once a key has expired, reuse behavior shall be documented.

For high-risk operations, clients should generate a new key for a genuinely new request.

---

# 22. Key Format

TOVARYN should treat idempotency keys as opaque strings.

Recommended characteristics:

- High uniqueness
- bounded length
- safe character set

UUID-style keys are suitable but not mandatory.

---

# 23. Key Length

The API shall enforce maximum length.

Unbounded arbitrary key values are prohibited.

---

# 24. Key Logging

Idempotency keys may be logged if they are not treated as secrets.

They should still be handled as operational identifiers and not used to expose sensitive context.

---

# 25. Idempotency Response Metadata

The API may return a header or field indicating a replayed request.

Conceptual:

```text id="idem10"
Idempotency-Replayed: true
```

if the convention is adopted.

---

# 26. Resource Creation

For resource creation:

```text id="idem11"
POST /customers
```

repeated execution with the same key shall not create multiple customers.

---

# 27. Transfer Example

First request:

```http id="idem12"
POST /api/v1/transfers
Idempotency-Key: 36f4...

{
  "source_account_id": "acc_1",
  "destination_account": "0123456789",
  "amount": "10000.00",
  "currency": "NGN"
}
```

Possible first response:

```json id="idem13"
{
  "id": "trf_123",
  "status": "PENDING"
}
```

A repeat with the same key and request shall refer to `trf_123`, not create `trf_124`.

---

# 28. Client Responsibility

Clients shall reuse the same key when retrying the same logical operation.

Clients shall use a new key for a genuinely new operation.

---

# 29. Gateway Responsibility

API gateways shall not generate new idempotency keys during transparent retries of client requests if doing so would defeat deduplication.

---

# 30. Service Responsibility

The domain service responsible for the business effect should own or reliably participate in the final idempotency decision.

Gateway-only deduplication is insufficient for critical business operations.

---

# 31. Concurrent Duplicate Requests

TOVARYN shall safely handle two requests with the same key arriving simultaneously.

This normally requires:

- Unique constraint
- atomic claim
- lock
- transactional state

---

# 32. Idempotency and Database Transactions

Creation of the idempotency record and local business state should be coordinated atomically where necessary.

---

# 33. Idempotency and Async Operations

An idempotent async request should map duplicate submissions to the same operation resource.

---

# 34. Idempotency and Webhooks

Inbound webhook consumers should deduplicate based on:

- Delivery ID
- event ID
- provider reference

depending on provider contract.

---

# 35. Bulk Operations

Bulk idempotency shall define whether the key applies to:

- Entire batch
- individual items
- both

---

# 36. Partial Bulk Retry

If a batch partially succeeds, retry behavior shall avoid repeating already successful items.

---

# 37. Security

Idempotency keys do not authenticate requests.

Possession of a key shall not grant access to the underlying operation.

---

# 38. Tenant Isolation

A key used by Tenant A shall not collide with or expose the operation of Tenant B.

---

# 39. Partner Isolation

The same principle applies between BaaS partner applications.

---

# 40. Observability

Metrics should include:

- Idempotent requests
- replay hits
- key conflicts
- in-progress duplicates
- unknown-outcome records

---

# 41. Audit

Material idempotent operations should preserve:

- Key/reference
- original request time
- original result
- replay attempt

where useful for investigation.

---

# 42. Error Codes

Recommended codes may include:

```text id="idem14"
BANKOS_IDEMPOTENCY_KEY_REQUIRED
BANKOS_IDEMPOTENCY_KEY_INVALID
BANKOS_IDEMPOTENCY_KEY_REUSED
BANKOS_IDEMPOTENCY_OPERATION_IN_PROGRESS
BANKOS_IDEMPOTENCY_RECORD_EXPIRED
```

---

# 43. OpenAPI

Endpoints requiring idempotency shall document the header explicitly in OpenAPI.

---

# 44. Testing

Tests shall cover:

1. Original request
2. exact retry
3. same key/different payload
4. concurrent duplicates
5. unknown outcome
6. expired key
7. tenant isolation

---

# 45. Acceptance Criteria

API idempotency is acceptable when:

1. Duplicate-sensitive endpoints identify idempotency requirements.
2. Key scope prevents tenant/client collisions.
3. Same key/same request does not duplicate effects.
4. Same key/different request fails.
5. Concurrent duplicates are safe.
6. Unknown outcomes are preserved.
7. High-risk idempotency state is durable.
8. External provider behavior is accounted for.
9. APIs document idempotency semantics.
10. Automated tests cover duplicate and ambiguous scenarios.

---

# 46. Implementation Notes (B14a, 2026-10-19)

This document is authoritative for idempotency. The decisions the implementation
had to make are recorded here rather than being left implicit in code. Section
numbers above are referenced so each decision is traceable to its requirement.

## 46.1 Status of this section

Recorded 2026-10-19 for ticket B14a. These notes do not change §§1–45; they fix
the choices those sections left open, and list what is deliberately still open.
Where a note and a numbered section could be read as conflicting, the numbered
section governs and the note is a defect to be corrected.

## 46.2 Record lifecycle

Only three statuses are stored, because only three are distinguishable in the
record itself:

| Status | Written when | Repeat behaviour |
|---|---|---|
| `IN_PROGRESS` | on claiming the key | §12 — do not start another execution |
| `COMPLETED` | before the claim's transaction commits | §13 — return the original reference |
| `UNKNOWN` | the outcome is genuinely unconfirmed | §16 — preserve the ambiguity |

§14's three-way distinction between a definitive failure, a retryable technical
failure and an unknown outcome is honoured in the **operation and error model**,
not in the idempotency record. Because the claim and the business state are
written in a single transaction (§32), a failed attempt rolls back and leaves no
record at all: there is nothing to replay, and a retry is simply a fresh claim,
which §15 permits and which cannot duplicate an effect because nothing was
committed. Only the genuinely ambiguous case has to survive a rollback, which is
why `UNKNOWN` is a stored status and the two failure kinds are not.

## 46.3 Expired keys are never silently re-claimed (§21)

> Once a key has expired, reuse behavior shall be documented.

Reusing a key whose record exists but is past `expires_at` returns
`BANKOS_IDEMPOTENCY_RECORD_EXPIRED`. It is **not** treated as a new request. The
record may describe an effect that already happened, and starting fresh under the
same key is precisely the duplicate the header exists to prevent—the original
could be a settled funds movement.

## 46.4 Payload mismatch is reported ahead of expiry (§9 before §21)

Both are client errors that require a new key, so the ordering only affects which
message is returned. A fingerprint mismatch is timing-independent and therefore
the more useful signal, so it is reported consistently even for an aged record.

## 46.5 The fingerprint covers the payload only (§10)

§10 lists `operation` and `request_hash` as separate record fields, and §7 places
the operation in the key **scope**. So the hash is `sha256(canonicalize(payload))`
with the operation excluded; the scope keeps the records apart, not the hash.

Canonicalization sorts object keys recursively so that §11's "irrelevant
serialization differences" cannot cause a false *mismatch*. It never drops or
coerces a value, because the opposite error is worse: if two materially different
payloads hashed the same, a genuinely new request would be mistaken for a replay
and silently swallowed as §9's "same key, same request". Values with no
unambiguous JSON form (`undefined`, non-finite numbers, `bigint`) and non-plain
objects (`Date`, `Map`, class instances) are rejected rather than serialized:
`JSON.stringify` would reduce `{ "note": undefined }` to `{}` and every `Date` to
`{}`, either of which is exactly that dangerous collision.

## 46.6 The key scope requires a client/application identity (§7, §39)

The stored uniqueness boundary is the documented four-part tuple
`(tenant, scope, operation, key)`. `scope` carries the client/application
component.

**Decided 2026-10-19 (reviewed): the OIDC `client_id` claim.** `scope` carries the
authenticated client application, taken from the token's `client_id` (or `azp`)
claim; `Principal` gains a `clientId` field when claim mapping is wired. The local
development verifier supplies a synthetic client id, so endpoint work is not blocked
on an identity provider.

Why not the alternatives: a partner-programme identifier would be more precise for
partners but needs institution policy that does not exist yet, and the principal
`kind` (staff/partner) is too coarse — two partner applications in one tenant would
then collide on a key, which is exactly what §39 forbids.

**Still open:** the field is not on `Principal` yet, so no endpoint may claim the
scope is derived until the verifier supplies it. The store is unaffected, because it
takes the scope as an input.

## 46.7 Key validation is bounds-only (§22, §23)

`Idempotency-Key` is required, 8–255 characters (the governed contract's
`minLength`/`maxLength`). Nothing else is enforced. §22's "safe character set" is
a recommendation to clients and the contract declares no `pattern`, so rejecting
characters here would refuse input the contract accepts. Keys are compared
byte-for-byte and are never trimmed or normalized.

## 46.8 `unknown_outcome` has no fixed code or status yet

§16 requires the ambiguity to be preserved and the same key not to start a fresh
financial operation; the store does that. But §22 and §23 require the API
specification to fix the exact code and status **per endpoint**, and the error
model offers `BANKOS_TRANSFER_OUTCOME_UNKNOWN` only as a naming example. No
endpoint here defines an unknown-outcome response, so none is invented. The
mapping deliberately returns no error for it, leaving the decision to the
endpoint contract.

## 46.9 Not yet implemented

- `BANKOS_IDEMPOTENCY_OPERATION_IN_PROGRESS` has no factory. §12's response to a
  duplicate while the original runs is `202 Accepted` **with the original
  reference**, which is not an error envelope; the code is for a contract that
  chooses to reject instead. B04a.2's withdrawal route rejects an in-progress
  duplicate as `409 BANKOS_INVALID_STATE` because its endpoint contract defines no
  `202` response; the difference is recorded as an open contract note in
  `docs/06-API/14-Request_Workflow_State_Machine.md` §11.
- The retention sweep itself (§20). No process deletes expired records yet, so
  an expired record stays. When one is added it must not delete a record that a
  concurrent request is claiming; `IdempotencyClaimContentionError` exists so that
  interaction has to be confronted deliberately.
- §41's "replay attempt" retention. The natural home is the audit record (B12),
  not the idempotency row, so no replay counter was added here.
- §25's `Idempotency-Replayed: true` header. Optional in the document ("if the
  convention is adopted"); the store returns the `replayed` outcome so the
  endpoint can emit it.
- §34 (inbound webhook deduplication) and §35/§36 (bulk idempotency): separate
  contracts, not covered by B14a.
- §17/§18 (external provider idempotency): CBA-derived, and gated behind the
  contract probes. Internal and provider idempotency are not assumed identical.

## 46.10 First request-workflow endpoint (B04a.2, 2026-10-22)

`POST /api/v1/phone-change-requests/{requestId}/withdraw` is the first endpoint
to use the B14a store for a request workflow command.

- Operation name is `request.withdraw`; the scope is the authenticated client id
  (or subject when no client id is present), so `(tenant, scope, operation, key)`
  remains the uniqueness boundary.
- The fingerprint covers `tenant_id`, `request_id`, `expected_version` and the
  normalized optional `reason` (`null` when absent or blank). Trimming avoids a
  false conflict on a human-entered reason that differs only by surrounding
  whitespace.
- The state change, audit event, outbox event and completed idempotency record
  are written through one client and one transaction. A domain refusal throws
  inside `withIdempotency`, so the claim rolls back and the same key can be used
  for a corrected retry with a genuinely fresh attempt.
- A replay reloads the terminal request and returns the same `CANCELLED` receipt;
  it does not emit a second audit or outbox event.
- The endpoint has no external effect and creates no operation, so the stored
  `UNKNOWN` status is not produced by this path. If the store ever returns
  `unknown_outcome`, the route refuses with `409 BANKOS_INVALID_STATE` rather than
  inventing an unknown-outcome envelope.
- No retention window is invented (**D11/D15**), and no `Idempotency-Replayed`
  header is emitted (§25 remains optional and unused).

