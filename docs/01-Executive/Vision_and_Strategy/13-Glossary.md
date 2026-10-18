---
id: BOS-VISION-014
title: TOVARYN Glossary
version: 1.1.0
status: Draft
owner: Product Management
category: Executive
parent: TOVARYN Vision and Strategy
last_updated: 2026-09-27
---

# Glossary

| Term | Definition |
|---|---|
| TOVARYN | Banking operating platform for engagement, orchestration, and intelligence around existing systems of record. |
| CBA | Core Banking Application; authoritative for financial domains assigned to it. |
| System of record | The approved authoritative source for a specific data or financial domain. Ownership is domain-specific. |
| Adapter | Controlled boundary translating TOVARYN contracts to a CBA or provider-specific interface. |
| Enterprise Integration Hub | Governed integration capability that routes, transforms, observes, and controls interactions with external systems. |
| Module | Product capability area with defined responsibilities, data ownership, and contracts. |
| Platform service | Reusable technical or business service consumed by multiple modules. |
| Channel | Staff, customer, or partner interface through which an authorized actor uses capabilities. |
| Workflow | Defined sequence of system and human tasks with states, ownership, rules, and evidence. |
| Maker-checker | Separation of initiation and approval for a controlled action. |
| Idempotency | Treatment of repeated equivalent commands so duplicate delivery does not create duplicate effects within a defined scope. |
| Unknown outcome | A state in which a request's final financial effect has not been established; a timeout alone is insufficient proof of failure. |
| Reconciliation | Comparison of records across systems to identify, investigate, and resolve differences. |
| Tenant | Institution or logical customer boundary whose access and data scope must be enforced. The default isolation model remains an ADR decision. |
| ADR | Architecture Decision Record documenting a significant technical decision, alternatives, and consequences. |
| Draft capability | Documented proposal that has not itself been approved, implemented, or deployed. |

The Master PRD, module specifications, and architecture documents may define narrower terms. When definitions conflict, the responsible owners should reconcile them and update this glossary.
