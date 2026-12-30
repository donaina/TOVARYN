---
id: BOS-DOC-INDEX-001
title: TOVARYN Master Documentation Index
version: 1.0.1
status: Draft
owner: Architecture & Documentation Governance
category: Repository Governance
parent: TOVARYN
last_updated: 2026-10-23
---

# TOVARYN Master Documentation Index

## 1. Purpose

This document provides the authoritative structural index for the TOVARYN specification repository.

It defines:

- Documentation layers
- document identifiers
- principal ownership
- cross-layer relationships
- repository navigation
- baseline completeness expectations

This index describes the documentation baseline. It does not imply that every documented TOVARYN capability has already been implemented.

---

# 2. TOVARYN Documentation Model

The repository is organized as a progression from strategy to production operation.

```text
Executive
↓
Product
↓
Modules
↓
Architecture
↓
Engineering
↓
API / Database / UX
↓
Implementation
↓
Operations
```

Supporting Architecture Decision Records, schemas, templates, diagrams, examples, and release artifacts exist alongside these layers.

---

# 3. Repository Structure

```text
TOVARYN/
├── README.md
├── LICENSE
├── CHANGELOG.md
├── CONTRIBUTING.md
├── CODEOWNERS
│
├── docs/
│   ├── 01-Executive/
│   ├── 02-Product/
│   ├── 03-Modules/
│   ├── 04-Architecture/
│   ├── 05-Engineering/
│   ├── 06-API/
│   ├── 07-Database/
│   ├── 08-UX/
│   ├── 09-Implementation/
│   └── 10-Operations/
│
├── adr/
├── diagrams/
├── schemas/
├── templates/
├── assets/
├── branding/
└── examples/
```

---

# 4. Executive Layer

Directory:

```text
docs/01-Executive/
```

The Executive layer establishes TOVARYN strategy, product positioning, principles, value proposition, and governance context.

The authoritative file inventory for this layer shall be reconciled against the actual repository before final release packaging because earlier working versions of the repository did not consistently include every Executive document.

No release shall claim Executive-layer completeness unless that inventory has been verified.

---

# 5. Product Layer

Directory:

```text
docs/02-Product/
```

## 5.1 Documents

| File | Document ID | Purpose |
|---|---|---|
| `README.md` | `BOS-PRODUCT-README-001` | Product layer overview |
| `01-Master_PRD.md` | Product master PRD | Product scope and requirements |
| `02-Personas.md` | `BOS-PERSONAS-001` | User/persona definitions |
| `03-User_Journeys.md` | `BOS-JOURNEYS-001` | Cross-capability journeys |
| `04-Product_Roadmap.md` | `BOS-ROADMAP-001` | Product sequencing |
| `05-MVP_Definition.md` | `BOS-MVP-001` | Initial production scope |
| `06-Scope_Traceability.md` | `BOS-MVP-TRACE-001` | MVP ownership, dependencies, and pilot evidence |
| `07-Reference_Pilot.md` | `BOS-PILOT-001` | Market focus, first adapter and reference journey |
| `08-Expanded_Reference_MVP.md` | `BOS-PILOT-EXP-001` | Six synthetic reference journeys and release boundary |
| `CHANGELOG.md` | Product changelog | Product documentation history |

---

# 6. Module Layer

Directory:

```text
docs/03-Modules/
```

## 6.1 Capability PRDs

The module catalog contains specifications for:

- Operations
- Workflow & Approvals
- CRM & Customer 360
- Enterprise Integration Hub
- Enterprise Document & Content Management
- Banking-as-a-Service
- Identity & Access Management
- Platform Administration & Configuration
- Notification Platform
- Reporting & Analytics
- Reconciliation
- Treasury Operations
- Digital Channels
- Card Services
- Enterprise AI Banking Platform
- Audit & Compliance
- Risk & Financial Crime Foundation
- Case & Complaint Management
- Enterprise Search
- Developer Platform
- Testing Platform
- Business Continuity
- Enterprise Scheduler
- Product Factory
- Marketplace & Internal App Store
- White-Label Platform
- Pricing & Billing Engine
- Digital Identity
- Enterprise Security
- Observability & Monitoring
- Enterprise Data Platform
- DevOps Platform
- Bank Command Center

---

# 7. Module Governance Documents

| File | Document ID |
|---|---|
| `README.md` | `BOS-MODULES-README-001` |
| `Module_Dependency_Map.md` | `BOS-MODULE-DEP-001` |
| `Traceability_Framework.md` | `BOS-MODULE-TRACE-001` |
| `CHANGELOG.md` | Module changelog |

---

# 8. Architecture Layer

Directory:

```text
docs/04-Architecture/
```

| File | Document ID |
|---|---|
| `README.md` | `BOS-ARCH-README-001` |
| `01-System_Context.md` | `BOS-ARCH-CTX-001` |
| `02-Logical_Architecture.md` | `BOS-ARCH-LOG-001` |
| `03-Service_Architecture.md` | `BOS-ARCH-SVC-001` |
| `04-Integration_Architecture.md` | `BOS-ARCH-INT-001` |
| `05-Data_Architecture.md` | `BOS-ARCH-DATA-001` |
| `06-Security_Architecture.md` | `BOS-ARCH-SEC-001` |
| `07-Event_Architecture.md` | `BOS-ARCH-EVT-001` |
| `08-Deployment_Architecture.md` | `BOS-ARCH-DEPLOY-001` |
| `09-Multi_Tenancy_Architecture.md` | `BOS-ARCH-TEN-001` |
| `10-Resilience_Architecture.md` | `BOS-ARCH-RES-001` |
| `11-Observability_Architecture.md` | `BOS-ARCH-OBS-001` |
| `12-AI_Architecture.md` | `BOS-ARCH-AI-001` |
| `13-Oracle_VPS_Reference_Architecture.md` | `BOS-ARCH-OCI-REF-001` |
| `CHANGELOG.md` | Architecture changelog |

---

# 9. Architecture Decision Records

Directory:

```text
adr/
```

The ADR backlog includes:

| ADR | Decision Area |
|---|---|
| ADR-0001 | Default multi-tenancy model |
| ADR-0002 | Initial deployment model |
| ADR-0003 | CBA adapter boundary |
| ADR-0004 | Primary transactional database |
| ADR-0005 | Event broker |
| ADR-0006 | Redis/cache responsibility |
| ADR-0007 | API gateway |
| ADR-0008 | Identity provider strategy |
| ADR-0009 | Document storage |
| ADR-0010 | Search platform |
| ADR-0011 | Observability stack |
| ADR-0012 | AI gateway strategy |
| ADR-0013 | Audit retention deletion boundary |

ADR-0001 through ADR-0008 and ADR-0011 are accepted only for the reference MVP. ADR-0009 is accepted only for the reference build with synthetic data. ADR-0010, ADR-0012 and ADR-0013 remain proposed. Production bank deployments require separate review.

Documentation shall not silently substitute technology assumptions for unresolved ADRs.

---

# 10. Engineering Layer

Directory:

```text
docs/05-Engineering/
```

| File | Document ID |
|---|---|
| `README.md` | `BOS-ENG-README-001` |
| `01-Engineering_Principles.md` | `BOS-ENG-PRN-001` |
| `02-Coding_Standards.md` | `BOS-ENG-CODE-001` |
| `03-API_Engineering_Standards.md` | `BOS-ENG-API-001` |
| `04-Service_Development_Standards.md` | `BOS-ENG-SVC-001` |
| `05-Database_Engineering_Standards.md` | `BOS-ENG-DB-001` |
| `06-Event_Engineering_Standards.md` | `BOS-ENG-EVT-001` |
| `07-Security_Engineering_Standards.md` | `BOS-ENG-SEC-001` |
| `08-Testing_Standards.md` | `BOS-ENG-TEST-001` |
| `09-Observability_Standards.md` | `BOS-ENG-OBS-001` |
| `10-Git_and_Branching_Strategy.md` | `BOS-ENG-GIT-001` |
| `11-CI_CD_Standards.md` | `BOS-ENG-CICD-001` |
| `12-Code_Review_Standards.md` | `BOS-ENG-REVIEW-001` |
| `13-Dependency_Management.md` | `BOS-ENG-DEP-001` |
| `14-Error_Handling_Standards.md` | `BOS-ENG-ERR-001` |
| `15-Configuration_Standards.md` | `BOS-ENG-CONF-001` |
| `CHANGELOG.md` | Engineering changelog |

---

# 11. API Layer

Directory:

```text
docs/06-API/
```

| File | Document ID |
|---|---|
| `README.md` | `BOS-API-README-001` |
| `01-API_Conventions.md` | API conventions |
| `02-Authentication_and_Authorization.md` | `BOS-API-AUTH-001` |
| `03-Error_Model.md` | `BOS-API-ERR-001` |
| `04-Pagination_Filtering_and_Sorting.md` | `BOS-API-QUERY-001` |
| `05-Idempotency.md` | `BOS-API-IDEM-001` |
| `06-Async_Operations.md` | `BOS-API-ASYNC-001` |
| `07-Webhooks.md` | `BOS-API-WEBHOOK-001` |
| `08-API_Versioning_and_Deprecation.md` | `BOS-API-VERSION-001` |
| `09-OpenAPI_Governance.md` | `BOS-API-OAS-001` |
| `10-Internal_API_Catalog.md` | `BOS-API-CATALOG-INT-001` |
| `11-Partner_API_Catalog.md` | `BOS-API-CATALOG-PARTNER-001` |
| `12-MVP_Contract_Baseline.md` | `BOS-API-MVP-CONTRACT-001` |
| `13-Phone_Change_Contract.md` | `BOS-API-PHONE-001` |
| `CHANGELOG.md` | API changelog |

---

# 12. API Contract Repository

Machine-readable API contracts should reside under:

```text
schemas/openapi/
```

Documented catalog entries shall not be interpreted as implemented endpoints until corresponding OpenAPI contracts and implementation evidence exist.

---

# 13. Database Layer

Directory:

```text
docs/07-Database/
```

| File | Document ID |
|---|---|
| `README.md` | `BOS-DB-README-001` |
| `01-Database_Architecture.md` | `BOS-DB-ARCH-001` |
| `02-Data_Ownership_Model.md` | `BOS-DB-OWN-001` |
| `03-Logical_Data_Model.md` | `BOS-DB-LDM-001` |
| `04-Naming_Conventions.md` | `BOS-DB-NAME-001` |
| `05-Primary_Key_and_Identifier_Strategy.md` | `BOS-DB-ID-001` |
| `06-Multi_Tenant_Data_Model.md` | `BOS-DB-TENANT-001` |
| `07-Migration_Strategy.md` | `BOS-DB-MIG-001` |
| `08-Indexing_and_Query_Strategy.md` | `BOS-DB-QUERY-001` |
| `09-Data_Retention_and_Archival.md` | `BOS-DB-RET-001` |
| `10-Backup_and_Recovery.md` | `BOS-DB-BACKUP-001` |
| `11-Audit_Data_Model.md` | `BOS-DB-AUDIT-001` |
| `12-Reference_Data_Model.md` | `BOS-DB-REF-001` |
| `13-Data_Classification.md` | `BOS-DB-CLASS-001` |
| `14-Schema_Governance.md` | `BOS-DB-GOV-001` |
| `CHANGELOG.md` | Database changelog |

---

# 14. UX Layer

Directory:

```text
docs/08-UX/
```

| File | Document ID |
|---|---|
| `README.md` | `BOS-UX-README-001` |
| `01-UX_Principles.md` | `BOS-UX-PRN-001` |
| `02-Information_Architecture.md` | `BOS-UX-IA-001` |
| `03-Navigation_Standards.md` | `BOS-UX-NAV-001` |
| `04-Design_System.md` | `BOS-UX-DS-001` |
| `05-Forms_and_Data_Entry.md` | `BOS-UX-FORM-001` |
| `06-Tables_and_Data_Grids.md` | `BOS-UX-TABLE-001` |
| `07-Workflow_and_Approval_UX.md` | `BOS-UX-WF-001` |
| `08-Error_and_Status_UX.md` | `BOS-UX-STATUS-001` |
| `09-Accessibility.md` | `BOS-UX-A11Y-001` |
| `10-Responsive_Design.md` | `BOS-UX-RESP-001` |
| `11-Staff_Portal_UX.md` | `BOS-UX-STAFF-001` |
| `12-Partner_Portal_UX.md` | `BOS-UX-PARTNER-001` |
| `13-Digital_Channel_UX.md` | `BOS-UX-DCH-001` |
| `CHANGELOG.md` | `BOS-UX-CHANGELOG-001` |

---

# 15. Implementation Layer

Directory:

```text
docs/09-Implementation/
```

The canonical implementation structure is:

```text
README.md
01-Implementation_Strategy.md
02-Environment_Strategy.md
03-Infrastructure_Baseline.md
04-Service_Implementation_Guide.md
05-Frontend_Implementation_Guide.md
06-Database_Implementation_Guide.md
07-Integration_Implementation_Guide.md
08-Security_Implementation_Guide.md
09-Observability_Implementation_Guide.md
10-CI_CD_Implementation_Guide.md
11-Testing_and_Release_Gates.md
12-Deployment_and_Rollback.md
13-Implementation_Checklists.md
CHANGELOG.md
```

---

# 16. Implementation Document IDs

| File | Document ID |
|---|---|
| `README.md` | `BOS-IMPL-README-001` |
| `01-Implementation_Strategy.md` | `BOS-IMPL-STRAT-001` |
| `02-Environment_Strategy.md` | `BOS-IMPL-ENV-001` |
| `03-Infrastructure_Baseline.md` | `BOS-IMPL-INFRA-001` |
| `04-Service_Implementation_Guide.md` | `BOS-IMPL-SVC-001` |
| `05-Frontend_Implementation_Guide.md` | `BOS-IMPL-FE-001` |
| `06-Database_Implementation_Guide.md` | `BOS-IMPL-DB-001` |
| `07-Integration_Implementation_Guide.md` | `BOS-IMPL-INT-001` |
| `08-Security_Implementation_Guide.md` | `BOS-IMPL-SEC-001` |
| `09-Observability_Implementation_Guide.md` | `BOS-IMPL-OBS-001` |
| `10-CI_CD_Implementation_Guide.md` | `BOS-IMPL-CICD-001` |
| `11-Testing_and_Release_Gates.md` | `BOS-IMPL-GATES-001` |
| `12-Deployment_and_Rollback.md` | `BOS-IMPL-DEPLOY-001` |
| `13-Implementation_Checklists.md` | `BOS-IMPL-CHECK-001` |
| `14-Oracle_VPS_Deployment_Plan.md` | `BOS-IMPL-OCI-001` |
| `15-Practical_Engineering_Backlog.md` | `BOS-IMPL-BACKLOG-001` |
| `16-IDE_Build_Handoff.md` | `BOS-IMPL-IDE-001` |
| `17-Full_Platform_Build_Program.md` | `BOS-IMPL-FULL-001` |
| `18-Module_Engineering_Catalog.md` | `BOS-IMPL-CATALOG-001` |
| `19-Module_Contract_Pack.md` | `BOS-IMPL-CONTRACT-PACK-001` |
| `20-Full_Build_Decision_Register.md` | `BOS-IMPL-DECISIONS-001` |
| `21-GitHub_Delivery_Workflow.md` | `BOS-IMPL-GITHUB-001` |
| `CHANGELOG.md` | `BOS-IMPL-CHANGELOG-001` |

---

# 17. Implementation Naming Correction

Any earlier working draft that represented the Implementation layer as beginning directly with `01-Environment_Strategy.md` shall be normalized to the canonical structure above.

`01-Implementation_Strategy.md` is part of the baseline and shall not be omitted.

---

# 18. Operations Layer

Directory:

```text
docs/10-Operations/
```

| File | Document ID |
|---|---|
| `README.md` | `BOS-OPS-README-001` |
| `01-Production_Operations_Model.md` | `BOS-OPS-PROD-001` |
| `02-Incident_Management.md` | `BOS-OPS-INC-001` |
| `03-Monitoring_and_Alerting.md` | `BOS-OPS-MON-001` |
| `04-Service_Ownership_and_On_Call.md` | `BOS-OPS-OWN-001` |
| `05-Production_Access_Management.md` | `BOS-OPS-ACCESS-001` |
| `06-Change_and_Maintenance_Management.md` | `BOS-OPS-CHANGE-001` |
| `07-Backup_and_Restore_Operations.md` | `BOS-OPS-BACKUP-001` |
| `08-Disaster_Recovery.md` | `BOS-OPS-DR-001` |
| `09-Capacity_and_Performance_Management.md` | `BOS-OPS-CAP-001` |
| `10-Dependency_and_Integration_Operations.md` | `BOS-OPS-INT-001` |
| `11-Security_Operations.md` | `BOS-OPS-SEC-001` |
| `12-Operational_Runbook_Standards.md` | `BOS-OPS-RUNBOOK-001` |
| `13-Post_Incident_Review.md` | `BOS-OPS-PIR-001` |
| `14-Operational_Readiness_Review.md` | `BOS-OPS-ORR-001` |
| `CHANGELOG.md` | `BOS-OPS-CHANGELOG-001` |

---

# 19. Supporting Directories

## `schemas/`

Expected subdirectories may include:

```text
schemas/
├── openapi/
├── events/
├── configuration/
└── data/
```

These shall contain machine-readable contracts only when corresponding implementation decisions exist.

---

# 20. `diagrams/`

The diagrams directory may contain:

- C4 diagrams
- data flows
- sequence diagrams
- deployment diagrams
- dependency diagrams
- workflow diagrams

Source formats should be preferred over image-only artifacts where practical.

---

# 21. `templates/`

Recommended governed templates include:

- ADR template
- module PRD template
- runbook template
- post-incident review template
- operational readiness template
- change record template

---

# 22. `examples/`

Examples shall be clearly identified as non-production examples.

Examples must not contain:

- Real secrets
- production customer data
- live private keys
- actual privileged credentials

---

# 23. Documentation Source of Truth

The Git repository is the preferred source of truth for versioned TOVARYN documentation.

Generated:

- DOCX
- PDF
- static website
- release ZIP

artifacts shall be treated as renderings/packages of the repository baseline rather than independent authoritative copies.

---

# 24. Document Identification

Every governed document should have:

```text
ID
Title
Version
Status
Owner
Category
Parent
Last Updated
```

---

# 25. Document Status

Recommended statuses:

```text
Draft
Review
Approved
Deprecated
Retired
```

`Active` may be used for operational documents where appropriate, provided repository governance defines its relationship with `Approved`.

---

# 26. Ownership

Every governed document shall have a named team/function as owner.

Personal names should not be required for long-lived ownership metadata.

---

# 27. Cross-Layer Navigation

Documents should link upward and downward where useful.

Example:

```text
Module Requirement
↕
Architecture
↕
Engineering Standard
↕
API / Data / UX Contract
↕
Implementation
↕
Operations
```

---

# 28. Documentation Integrity

A repository release shall not be marked structurally complete if:

- required indexed files are missing,
- duplicate IDs exist,
- document paths conflict,
- unresolved ADRs are silently represented as settled,
- generated release artifacts omit indexed documents.

---

# 29. Baseline Completion

The repository can be considered documentation-baseline complete when:

1. Every indexed document exists.
2. metadata is valid.
3. cross-layer terminology is consistent.
4. document identifiers are unique.
5. repository navigation works.
6. unresolved decisions are visible.
7. changelogs are current.
8. packaged releases match the repository tree.

---

# 30. Implementation Status vs Documentation Status

The following must remain distinct:

```text
Documented Capability
≠
Approved Capability
≠
Implemented Capability
≠
Deployed Capability
```

No catalog or PRD entry alone proves implementation.

---

# 31. Release Index

A release manifest should enumerate all documents included in each documentation release.

---

# 32. Acceptance Criteria

This master index is complete when:

1. every major repository layer is represented.
2. canonical paths are defined.
3. known structural inconsistencies are explicitly identified.
4. unresolved ADRs remain visible.
5. machine-readable artifacts have defined locations.
6. documentation and implementation status remain distinct.
7. release packaging can be validated against this index.
