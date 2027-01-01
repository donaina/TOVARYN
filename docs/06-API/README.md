---
id: BOS-API-README-001
title: TOVARYN API Documentation & Core Conventions
version: 1.5.0-draft
status: Draft
owner: API Platform & Architecture
category: API
parent: TOVARYN Engineering Standards
last_updated: 2026-10-21
---

# TOVARYN API Documentation & Core Conventions

## 1. Purpose

This directory defines the common contract model for TOVARYN APIs.

It governs APIs consumed by:

- Staff applications
- Customer channels
- Internal services
- BaaS partners
- Platform administrators
- Approved external systems

This layer focuses on API contracts rather than implementation details.

---

# 2. API Directory

```text id="apiindex1"
docs/
└── 06-API/
    ├── README.md
    ├── 01-API_Conventions.md
    ├── 02-Authentication_and_Authorization.md
    ├── 03-Error_Model.md
    ├── 04-Pagination_Filtering_and_Sorting.md
    ├── 05-Idempotency.md
    ├── 06-Async_Operations.md
    ├── 07-Webhooks.md
    ├── 08-API_Versioning_and_Deprecation.md
    ├── 09-OpenAPI_Governance.md
    ├── 10-Internal_API_Catalog.md
    ├── 11-Partner_API_Catalog.md
    ├── 12-MVP_Contract_Baseline.md
    ├── 13-Phone_Change_Contract.md
    ├── 14-Request_Workflow_State_Machine.md
    ├── 15-Audit_Event_Query.md
    ├── 16-Case_Management.md
    ├── 17-Case_Annotations.md
    ├── 18-Notifications.md
    ├── 19-Documents.md
    ├── 20-Customer_Relationships.md
    └── CHANGELOG.md
```

Machine-readable specifications should be stored under:

```text id="apiindex2"
schemas/
└── openapi/
```

or an equivalent governed contract location.

---

# 3. API Categories

TOVARYN APIs shall be classified into one of the following categories.

## Internal Domain API

Used between TOVARYN services.

## Staff API

Used by TOVARYN staff-facing applications.

## Customer Channel API

Used by approved banking channels.

## Partner API

Exposed to approved BaaS/integration partners.

## Administrative API

Used for platform administration.

## Provider Callback API

Receives controlled callbacks from external providers.

Each category may have additional security and compatibility requirements.

---
