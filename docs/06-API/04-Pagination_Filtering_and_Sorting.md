---
id: BOS-API-QUERY-001
title: Pagination, Filtering and Sorting
version: 1.0.0
status: Draft
owner: API Platform
category: API
parent: TOVARYN API Documentation
last_updated: 2026-09-24
---

# TOVARYN API Pagination, Filtering and Sorting

## 1. Purpose

This document defines common query conventions for TOVARYN collection APIs.

It covers:

- Pagination
- Page size
- Cursors
- Filtering
- Sorting
- Search
- Date ranges
- Expansion
- Query limits

The objective is to make collection APIs predictable, scalable, and resistant to unbounded database queries.

---

# 2. Core Principles

## API-QUERY-PRN-001 — Collections Are Bounded

Collection endpoints shall never assume unlimited result sets.

## API-QUERY-PRN-002 — Query Capabilities Are Explicit

Clients may only filter and sort by documented fields.

## API-QUERY-PRN-003 — Stability

Pagination shall minimize duplicate or missing records while traversing changing datasets.

## API-QUERY-PRN-004 — Authorization Applies Before Results

Filtering and pagination shall never bypass resource-level authorization.

---

# 3. Pagination Requirement

Collection endpoints expected to exceed small bounded result sets shall support pagination.

---

# 4. Default Pagination Model

Cursor/keyset pagination is preferred for:

- Large datasets
- frequently changing datasets
- partner APIs
- timelines
- transaction-like history

Offset pagination may still be used for appropriate administrative or small datasets.

---

# 5. Cursor Request

Conceptual request:

```text id="apiquery1"
GET /api/v1/cases?limit=50&cursor=<cursor>
```

---

# 6. Cursor Response

Recommended:

```json id="apiquery2"
{
  "data": [],
  "page": {
    "next_cursor": "opaque-value",
    "has_more": true
  }
}
```

---

# 7. Cursor Opacity

Clients shall treat cursors as opaque.

They shall not parse or modify cursor values.

---

# 8. Cursor Security

Cursor contents shall not expose sensitive database implementation details.

If cursor state contains sensitive information, it should be signed, encrypted, or represented through an opaque token.

---

# 9. Cursor Stability

Cursor pagination shall use stable ordering.

Typical example:

```text id="apiquery3"
created_at DESC
+
id DESC
```

to disambiguate identical timestamps.

---

# 10. Next Cursor

`next_cursor` should be omitted or null when no further records exist.

---

# 11. Previous Cursor

Bidirectional pagination may expose:

```text id="apiquery4"
previous_cursor
```

when supported.

It is not mandatory for all APIs.

---

# 12. Page Size

Recommended parameter:

```text id="apiquery5"
limit
```

Each endpoint shall define:

- Default
- Minimum
- Maximum

---

# 13. Maximum Limits

Clients shall not bypass maximum page size with arbitrary large limits.

---

# 14. Offset Pagination

Offset pagination may use:

```text id="apiquery6"
page
page_size
```

or:

```text id="apiquery7"
offset
limit
```

One convention shall be selected per API family.

---

# 15. Offset Limitations

Offset pagination should be avoided on very large or rapidly changing datasets where:

- Performance degrades
- duplicate/missing items are likely

---

# 16. Total Count

`total_count` should not be assumed available for every endpoint.

Exact counts can be expensive on large datasets.

Where provided, documentation shall state whether the count is:

- Exact
- approximate
- filtered

---

# 17. Filtering

Simple filters should use query parameters.

Example:

```text id="apiquery8"
GET /cases?status=OPEN&priority=HIGH
```

---

# 18. Filter Naming

Filter field names should match resource field names where possible.

---

# 19. Repeated Filters

Multi-value filters may use a documented approach such as repeated query parameters:

```text id="apiquery9"
?status=OPEN&status=PENDING
```

or comma-separated values.

TOVARYN should standardize one convention for public API families.

---

# 20. Enum Filters

Enum filters shall reject unsupported values with a validation error.

---

# 21. Boolean Filters

Boolean filters shall use:

```text id="apiquery10"
true
false
```

rather than arbitrary equivalents such as:

```text id="apiquery11"
yes
1
y
```

unless explicitly supported.

---

# 22. Date Filtering

Date ranges should use clearly named parameters.

Example:

```text id="apiquery12"
?created_from=2026-09-01T00:00:00Z
&created_to=2026-09-30T23:59:59Z
```

---

# 23. Date-Only Filtering

Business-date filters should use date-only values.

Example:

```text id="apiquery13"
?business_date_from=2026-09-01
&business_date_to=2026-09-30
```

---

# 24. Inclusive / Exclusive Ranges

Every range filter shall document whether boundaries are:

- Inclusive
- Exclusive

Recommended:

```text id="apiquery14"
from = inclusive
to   = exclusive
```

for timestamp intervals where practical, but API contracts shall define the actual behavior explicitly.

---

# 25. Monetary Filtering

Where monetary ranges are supported, currency context shall be explicit.

Avoid comparing different currencies as though they were one numeric scale.

---

# 26. Identifier Filtering

Exact identifier lookups should normally use direct resource endpoints.

Preferred:

```text id="apiquery15"
GET /cases/{case_id}
```

rather than:

```text id="apiquery16"
GET /cases?id={case_id}
```

unless bulk lookup is intended.

---

# 27. Search vs Filter

TOVARYN shall distinguish:

## Filtering

Structured exact/range conditions.

## Search

Textual or relevance-ranked matching.

---

# 28. Search Parameter

Where simple full-text search is supported:

```text id="apiquery17"
?q=<search-text>
```

may be used.

---

# 29. Search Authorization

Search results shall still respect the user's:

- Tenant
- role
- resource permissions
- field visibility

---

# 30. Exact Search

Identifiers such as:

- Account number
- transaction reference
- customer ID

may have exact-search semantics separate from full-text search.

---

# 31. Sorting

Recommended conceptual parameter:

```text id="apiquery18"
sort
```

Example:

```text id="apiquery19"
?sort=-created_at
```

where:

```text id="apiquery20"
-created_at
```

means descending order.

---

# 32. Multiple Sort Fields

If supported:

```text id="apiquery21"
?sort=-priority,created_at
```

Exact syntax shall be documented.

---

# 33. Sort Allowlist

Only approved sort fields shall be accepted.

Clients shall not be allowed to inject arbitrary DB field or SQL sort expressions.

---

# 34. Default Sort

Every paginated endpoint shall define deterministic default ordering.

---

# 35. Stable Sorting

Sorting should include a deterministic tie-breaker.

Example:

```text id="apiquery22"
ORDER BY created_at DESC, id DESC
```

---

# 36. Null Sort Behavior

APIs supporting nullable sort fields shall define whether nulls appear:

- First
- Last

if relevant to consumers.

---

# 37. Case Sensitivity

Text-filter case-sensitivity shall be defined where it matters.

---

# 38. Partial Matching

Substring, prefix, or fuzzy search shall only be provided through explicitly supported filters.

Avoid silently interpreting all string filters as wildcard queries.

---

# 39. Wildcards

Do not allow arbitrary raw database wildcard syntax unless deliberately exposed and safely validated.

---

# 40. Advanced Query Languages

Public and partner APIs shall not expose raw SQL, database DSLs, or unbounded expression languages.

If advanced querying becomes necessary, it shall use a governed query model.

---

# 41. Resource Expansion

Related resource expansion may be supported:

```text id="apiquery23"
?expand=customer,documents
```

---

# 42. Expansion Allowlist

Only documented relations may be expanded.

---

# 43. Expansion Authorization

Expanded resources shall independently respect authorization.

---

# 44. Expansion Limits

APIs shall prevent unbounded recursive expansion.

Bad conceptual request:

```text id="apiquery24"
?expand=customer.cases.documents.owner.permissions...
```

---

# 45. Sparse Fieldsets

Selected APIs may support requesting a subset of fields.

Conceptual example:

```text id="apiquery25"
?fields=id,status,created_at
```

This is optional.

---

# 46. Field-Level Security

Sparse-field selection shall not allow retrieval of fields the caller is not authorized to view.

---

# 47. Query Complexity

APIs shall enforce limits to prevent expensive query combinations from exhausting backend resources.

Possible controls:

- Maximum date range
- maximum filters
- maximum expansion depth
- maximum page size
- search throttling

---

# 48. Historical Ranges

Very large historical queries may require:

- Async report
- export job
- analytical API

instead of transactional collection APIs.

---

# 49. Export vs Pagination

Pagination is for application interaction.

Large exports should use dedicated export/report operations.

---

# 50. Empty Results

An empty collection shall return a successful response with an empty `data` array.

Example:

```json id="apiquery26"
{
  "data": [],
  "page": {
    "has_more": false
  }
}
```

It shall not normally return `404`.

---

# 51. Invalid Cursor

Invalid or expired cursors shall return a clear validation/conflict error rather than silently restarting at page one.

---

# 52. Cursor Expiry

If cursors expire, API documentation shall state the expected lifetime or semantics.

---

# 53. Data Change During Pagination

Clients shall understand that mutable datasets can change while paging.

Where snapshot consistency is required, an API may introduce:

- Snapshot token
- as-of timestamp
- export job

rather than assuming ordinary cursor traversal is a historical snapshot.

---

# 54. API Response Metadata

Optional query metadata may include:

```json id="apiquery27"
{
  "page": {
    "next_cursor": "...",
    "has_more": true,
    "limit": 50
  }
}
```

---

# 55. Filter Echoing

APIs generally do not need to repeat all filter values in the response unless helpful for exported/report-like resources.

---

# 56. Performance

Query capabilities shall be supported by appropriate backend indexing or search infrastructure.

An API should not advertise filtering that cannot operate safely at expected volume.

---

# 57. Query Observability

Operational metrics should identify:

- Slow collection endpoints
- search latency
- excessive page sizes
- expensive filter usage

without creating high-cardinality telemetry.

---

# 58. Documentation

Every collection endpoint shall document:

- Pagination model
- default limit
- maximum limit
- default sort
- available filters
- available sort fields
- date range semantics
- search behavior

---

# 59. OpenAPI

Query parameters shall be explicitly represented in OpenAPI rather than described only in prose.

---

# 60. Acceptance Criteria

Pagination, Filtering and Sorting are acceptable when:

1. Large collections are bounded.
2. Default ordering is deterministic.
3. Cursors are opaque.
4. Maximum limits exist.
5. Filters are allowlisted.
6. Sorting is allowlisted.
7. Search remains authorization-aware.
8. Advanced querying cannot expose raw database behavior.
9. Large historical extraction uses export/report patterns where appropriate.
10. Query capabilities are represented in OpenAPI.
