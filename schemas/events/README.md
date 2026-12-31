---
id: BOS-SCHEMA-EVT-README-001
title: TOVARYN Event Schema Index
version: 0.1.0
status: Draft
owner: API Platform & Architecture
category: Schema Governance
parent: TOVARYN API Documentation
last_updated: 2026-09-27
---

# Draft event schemas

`operational-request-outcome.v0.1.schema.json` is a proposed JSON Schema Draft 2020-12 event payload. The reference MVP uses a PostgreSQL outbox under ADR-0005; delivery and replay behavior must be tested.

`case-status.v0.1.schema.json` is published when a case is opened or changes status, except for a restricted case (W5.1). It has no consumer yet.

Governance and decision gates: [MVP Contract Baseline](../../docs/06-API/12-MVP_Contract_Baseline.md).
