---
id: BOS-API-AUDIT-001
title: Audit Event Query
version: 1.1.0-draft
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN API Documentation
last_updated: 2026-10-19
---

# TOVARYN Audit Event Query

## 1. Purpose

This document defines the first implemented contract for reading durable audit
evidence. It is the API surface for
`docs/07-Database/11-Audit_Data_Model.md` §43–§54 and
`docs/03-Modules/Audit_and_Compliance_PRD.md` BANKOS-AUD-130/131.

It does not define how evidence is produced. That is the writer contract in
`docs/07-Database/11-Audit_Data_Model.md` §57 and
`apps/api/src/persistence/audit-store.ts`.

---

## 2. Authorization

Audit access is deny-by-default (`docs/06-API/02` §2):

| Rule | Enforcement |
|---|---|
| Authentication | A valid bearer token is required (401 otherwise). |
| Capability | `audit.view` is required (403 otherwise). |
| Tenant | The `{tenantId}` in the path must equal the caller's tenant (403 otherwise). |
| Cross-tenant | Only a tenant-less principal holding `platform.cross_tenant` may name another tenant. |
| Object scope | The query is always restricted to the tenant in the path; filters cannot widen it. |

Holding an administrative role does not imply audit access. The provisional role
catalog grants `audit.view` to `staff.compliance_officer` and the platform
administrator; the final role matrix remains subject to institutional review.

`audit.export` is deliberately **not** used here. This endpoint returns a bounded
page, not an evidence package (§49/§50).

---

## 3. Endpoint

```http
GET /api/v1/tenants/{tenantId}/audit-events
Authorization: Bearer <token>
X-Correlation-ID: <optional>
```

---

## 4. Parameters

| Name | In | Required | Rules |
|---|---|---|---|
| `tenantId` | path | yes | UUID, must match the caller (see §2). |
| `limit` | query | no | Integer 1–200. Default **50**. |
| `cursor` | query | no | Opaque value from `page.next_cursor`. |
| `occurred_from` | query | no | ISO-8601 UTC. Inclusive. Default: 30 days before `occurred_to`. |
| `occurred_to` | query | no | ISO-8601 UTC. Exclusive. Default: now. |
| `action` | query | no | Lowercase dotted verb, e.g. `request.approved`. |
| `actor_id` | query | no | 1–200 characters. |
| `resource_type` | query | no | Uppercase type, e.g. `OPERATIONAL_REQUEST`. |
| `resource_id` | query | no | 1–200 characters. **Requires `resource_type`.** |
| `outcome` | query | no | `SUCCEEDED`, `FAILED`, `DENIED` or `PARTIAL`. |
| `correlation_id` | query | no | Platform identifier shape, 1–80 characters. |

Unknown parameters are rejected rather than ignored
(`docs/06-API/04` API-QUERY-PRN-002). Repeated parameters are rejected: a filter
must name exactly one value.

### 4.1 Date range

The range is always half-open `[occurred_from, occurred_to)` and never unbounded
(`docs/06-API/04` §24, §44):

- The default window is **30 days**.
- The maximum window is **90 days**.
- `occurred_from >= occurred_to` is a validation error.

These are reviewed operational values chosen so the endpoint has an explicit
bound, not an institutional retention decision. Retention is an open institutional
decision owned by the bank (see §12 and `docs/07-Database/11-Audit_Data_Model.md`
§57.7). The effective window is echoed in every response (§5), so a caller can
never mistake a bounded window for "no evidence at all".

### 4.2 Page size

`limit` defaults to 50 and cannot exceed 200. A value outside 1–200 is rejected;
it is not silently clamped, so a client cannot believe it received more than it
did. The effective `limit` is echoed in the response `page` object.

---

## 5. Response

```json
{
  "data": [
    {
      "id": "uuid",
      "scope": "TENANT",
      "tenant_id": "uuid",
      "event_type": "BUSINESS_CONTROL",
      "action": "request.approved",
      "outcome": "SUCCEEDED",
      "actor": { "type": "USER", "id": "subject", "effective_id": null },
      "resource_type": "OPERATIONAL_REQUEST",
      "resource_id": "uuid",
      "correlation_id": "corr-1",
      "request_id": "uuid",
      "source_module": "tovaryn-api",
      "channel": null,
      "reason": null,
      "workflow_instance_id": null,
      "before_state": null,
      "after_state": null,
      "metadata": {},
      "occurred_at": "2026-10-19T10:00:00.000Z",
      "recorded_at": "2026-10-19T10:00:00.042Z"
    }
  ],
  "page": {
    "limit": 50,
    "occurred_from": "2026-10-19T09:00:00.000Z",
    "occurred_to": "2026-10-19T10:00:00.000Z",
    "filters": {},
    "next_cursor": null,
    "has_more": false
  }
}
```

`before_state`, `after_state` and `metadata` are returned as stored. They have
already been redacted by the writer (§8); this endpoint does not re-redact and
must never be the only thing standing between a secret and a reader.

### 5.1 Effective query context

`page.limit`, `page.occurred_from`, `page.occurred_to` and `page.filters` describe
what the server actually applied, after defaults. They exist because `docs/06-API/04`
§50 returns `200` with `data: []` for an empty collection: without the window, a
client cannot tell "nothing in the last 30 days" from "nothing ever". Evidence is
report-like, which §55 names as the case where a filter echo is justified. `filters`
contains only the filters that were supplied, keyed by query-parameter name.

---

## 6. Pagination

Ordering is `occurred_at DESC, id DESC`. The id is the stable tiebreaker required
by `docs/06-API/04` §9, so events recorded in the same instant cannot be skipped
or repeated.

The cursor contains only the last row's sort key, is base64url-encoded and is
opaque to clients. It is not signed: forging one can only move a caller within
the tenant-scoped result set that caller is already authorized to read. A
malformed cursor is a `400`, never a silent restart from page one.

Following `docs/06-API/04` §54, the response also carries the effective query
metadata (`limit`, window, filters) described in §5.1.

---

## 7. Self-audit

Reading audit evidence writes a `DATA_ACCESS` event with action `audit.queried`
before the response is sent (`docs/07-Database/11-Audit_Data_Model.md` §54).

- Actor: the authenticated subject, mapped to `USER`, `SERVICE`,
  `PARTNER_APPLICATION` or `CUSTOMER`.
- Tenant and resource: the tenant whose evidence was read (`AUDIT_LOG`).
- Correlation and request ids: the ids of the reading request.
- Metadata: the filters, the effective range and the number of rows returned.

If the self-audit cannot be written, the request fails with `500`. Returning the
evidence would make the read untraceable, which is the failure the self-audit
exists to prevent.

---

## 8. Redaction

The writer removes secrets before storage; see `docs/07-Database/11-Audit_Data_Model.md`
§57. In summary:

- Values under a sensitive key (password, PIN, CVV/CVC, private key, token,
  client secret, API key, authorization header, card number/PAN) are replaced
  with `[REDACTED]`, at any nesting depth.
- Key matching is case- and punctuation-insensitive.
- Structured values nested deeper than 8 levels, larger than 16 KiB serialized,
  circular, or not unambiguously representable as JSON are **refused**. They are
  never truncated silently.
- The caller's object is copied, not mutated.

Audit events are evidence of an action, not a copy of the request payload. A
producer that needs to record a payload should record the reviewed fields it
needs, not the whole body.

---

## 9. Append-only enforcement

The database rejects `UPDATE`, `DELETE` and `TRUNCATE` on `audit_event`. This is
mutation resistance, not cryptographic tamper-evidence: a table owner can disable
a trigger. Deployment must therefore also withhold `UPDATE`, `DELETE` and
`TRUNCATE` from the application role, and only a controlled operator role may
perform maintenance that requires disabling a trigger.

Corrections are new events (`correction`/annotation), never rewrites (§39).

---

## 10. Errors

| Status | Condition |
|---|---|
| 400 | Invalid filter, outcome, date, range, `limit`, cursor, or unknown parameter. |
| 401 | Missing or invalid bearer token. |
| 403 | Missing `audit.view`, tenant mismatch, or out-of-scope cross-tenant access. |
| 500 | The query failed, or the self-audit could not be written. |
| 503 | A required dependency (key set) is unavailable. |

Errors use the standard envelope (`docs/06-API/03`).

---

## 11. Implementation notes

- The route is mounted only when `createApp` receives an audit dependency
  (`verifier`, `query`, `record`). Production wiring needs the B08b identity
  provider and a database pool; until then the route is exercised against
  PostgreSQL in the database test suite.
- `occurred_at` is the producer's statement of when the fact happened;
  `recorded_at` is the database's stamp. They are separate on purpose (§7, §52).
- `event_type` is the PRD category; `action` is the machine-readable verb. The
  action vocabulary is open but shape-validated, so a new module does not need a
  migration to record a new verb.

---

## 12. Known gaps

1. **Retention and legal hold** (§47/§48) are not implemented, and deliberately so:
   `docs/07-Database/09-Data_Retention_and_Archival.md` §65 forbids inventing a
   period, and audit retention is decision register **D15** (bank DPO/Security,
   gate R4), still open. There is no deletion job, so evidence is retained
   indefinitely — the only non-invented behaviour. The mechanism is tracked as
   B12.2.
2. **Cryptographic integrity** (§51): no hash chain, checksum or signed export.
   The data model requires an architecture review before choosing a mechanism.
3. **Secondary resource references** (§12) are not modelled. One primary resource
   per event.
4. **Export and evidence packages** (§49/§50) are not implemented; this endpoint
   is not an export.
5. **Platform-scope query** is not exposed. Platform events (`scope = PLATFORM`)
   exist in the table but are not returned by a tenant route.
6. **Network context** (§19: source IP, user agent, device) is not stored,
   pending a privacy and retention decision.
7. **Partitioning** (§46) is not applied; the indexes follow the query patterns.
8. **Sensitive customer-read auditing** (AUD-113) becomes possible when B10
   exists. The writer is ready; no read endpoint calls it yet.

---

## 13. Acceptance criteria

1. Only `audit.view` holders within the tenant can read evidence.
2. Filters cannot widen the authorized tenant.
3. Every response is bounded by a date range and a page size.
4. A read is only reported as successful if its own evidence was written.
5. Actor, tenant, resource, outcome, correlation and both timestamps are
   reconstructable from a returned event.
6. No value under a sensitive key is returned, because none was stored.
7. History cannot be rewritten, deleted or truncated through the application.
8. Every response states the window, page size and filters it actually applied.

---

## 14. Reviewed decisions (2026-10-19)

Two questions raised while implementing B12 were answered, both against existing
authority rather than preference:

1. **Audit retention is not invented here.** `docs/07-Database/09-Data_Retention_and_Archival.md`
   §65 forbids universal invented periods, §34 defers to compliance/legal policy,
   and decision register **D15** owns it (bank DPO/Security, gate R4). Enforcement
   is therefore off and evidence is retained indefinitely until D15 is answered.
2. **The query bounds are ours and stand.** `docs/06-API/04` §12/§44 require each
   endpoint to define defaults and maxima, so 50/200 and 30/90-day are reviewed
   operational values. The effective window and filters are echoed (§5.1) so the
   bound is never invisible to a caller.
