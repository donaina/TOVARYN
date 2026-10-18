---
id: BOS-MODULE-DEP-001
title: Module Dependency Map
version: 1.0.0
status: Draft
owner: Architecture & Product Management
category: Module
parent: TOVARYN Module Documentation
last_updated: 2026-09-21
---

# TOVARYN Module Dependency Map

## Purpose

This document identifies logical dependencies between TOVARYN modules.

A dependency means one capability relies on another capability's contract or service.

It does not necessarily imply:

- Direct synchronous network communication
- Shared database ownership
- Mandatory microservice separation
- Deployment coupling

Those implementation decisions belong to Architecture.

---

# Dependency Principles

## DEP-PRN-001

Dependencies shall flow through documented contracts.

## DEP-PRN-002

A consuming module shall not read another module's private database tables as its normal integration mechanism.

## DEP-PRN-003

Shared capabilities should be consumed rather than duplicated.

## DEP-PRN-004

Dependencies shall be observable.

## DEP-PRN-005

Failure of an optional dependency shall not unnecessarily disable unrelated functionality.

---

# Foundational Dependencies

The following capabilities are foundational to most TOVARYN modules:

```text id="hqq96z"
IAM
Configuration
Audit
Observability
Integration Hub
Notification Platform
```

Not every request requires synchronous invocation of all six.

---

# Core Dependency Graph

```text id="lr308m"
                           ┌──────────────┐
                           │     IAM      │
                           └──────┬───────┘
                                  │
        ┌─────────────────────────┼──────────────────────────┐
        ↓                         ↓                          ↓
┌──────────────┐         ┌────────────────┐        ┌─────────────────┐
│ Operations   │         │ CRM / Customer │        │     BaaS        │
└──────┬───────┘         └───────┬────────┘        └────────┬────────┘
       │                          │                          │
       ├────────────┐             ├────────────┐             │
       ↓            ↓             ↓            ↓             ↓
┌────────────┐ ┌─────────┐  ┌──────────┐ ┌─────────┐  ┌─────────────┐
│ Workflow   │ │  Cases  │  │   ECM    │ │ Search  │  │ Integration │
└─────┬──────┘ └────┬────┘  └──────────┘ └─────────┘  │    Hub      │
      │             │                                  └──────┬──────┘
      └─────────────┼─────────────────────────────────────────┤
                    ↓                                         ↓
              ┌───────────┐                           ┌─────────────┐
              │   Audit   │                           │ CBA / Other │
              └───────────┘                           │  Systems    │
                                                      └─────────────┘
```

---

# Operations Portal Dependencies

Operations consumes:

- IAM
- Workflow
- Case Management
- ECM
- Notification Platform
- Enterprise Search
- EIH
- Audit
- Reporting
- Configuration

Optional dependencies may include:

- Risk
- Reconciliation
- AI

---

# CRM Dependencies

CRM consumes:

- IAM
- ECM
- Case Management
- Workflow
- Notifications
- Search
- Reporting
- EIH
- Audit

Future optional dependencies:

- AI
- Risk
- Product Factory
- Digital Identity

---

# Workflow Dependencies

Workflow consumes:

- IAM
- Configuration
- Notification Platform
- Audit
- Scheduler
- Observability

Workflow may invoke approved module actions but shall not take ownership of those modules' domain logic.

---

# Case Management Dependencies

Case Management consumes:

- IAM
- Workflow
- ECM
- Notifications
- Search
- Audit
- Reporting

---

# EIH Dependencies

EIH consumes:

- IAM for administrative access
- Configuration
- Security
- Observability
- Audit
- Scheduler where polling or scheduled integrations exist

External dependencies include:

- CBA
- Payment providers
- Identity providers
- Notification providers
- Partners
- Enterprise systems

---

# BaaS Dependencies

BaaS consumes:

- IAM
- EIH
- Workflow
- Notifications
- Security
- Audit
- Reporting
- Pricing & Billing
- Developer Platform
- Case Management

Optional:

- Digital Identity
- Product Factory
- Marketplace

---

# ECM Dependencies

ECM consumes:

- IAM
- Security
- Audit
- Search
- Workflow
- Notifications
- Configuration

Future:

- AI

---

# Reporting Dependencies

Reporting consumes:

- Enterprise Data Platform
- IAM
- Audit
- Configuration

Some operational dashboards may consume module APIs directly where near-real-time behavior is required.

---

# Data Platform Dependencies

Data Platform consumes data from participating modules and external sources.

It depends on:

- IAM
- Security
- Configuration
- Observability
- Audit
- EIH where integration-mediated ingestion is used

---

# Digital Channels Dependencies

Digital Channels consumes:

- IAM / Digital Identity
- EIH
- Product Factory
- Notification Platform
- Card Services
- Risk
- Audit
- Configuration
- Observability

---

# Card Services Dependencies

Card Services consumes:

- IAM
- EIH
- Workflow
- Notifications
- Risk
- Cases
- Audit
- Configuration

External dependency:

- Card processor or authoritative card system

---

# Treasury Dependencies

Treasury consumes:

- EIH
- Workflow
- Reconciliation
- Reporting
- Notifications
- Audit
- Cases
- Configuration
- IAM

---

# Reconciliation Dependencies

Reconciliation consumes:

- EIH
- Scheduler
- Workflow
- Cases
- Reporting
- ECM
- Audit
- IAM

---

# Risk Dependencies

Risk consumes:

- EIH
- Cases
- Workflow
- Notifications
- Audit
- Search
- Data Platform
- IAM

---

# AI Dependencies

Enterprise AI consumes governed interfaces from:

- IAM
- Search
- Data Platform
- ECM
- CRM
- Operations
- Reporting
- Risk
- Treasury
- Developer Platform
- Audit

AI shall not obtain unrestricted direct database access merely for convenience.

---

# Product Factory Dependencies

Product Factory consumes:

- Configuration
- Workflow
- ECM
- EIH
- Pricing & Billing
- IAM
- Audit

---

# Pricing & Billing Dependencies

Pricing & Billing consumes:

- BaaS
- Product Factory
- EIH
- Reconciliation
- Reporting
- IAM
- Audit

External integration may include:

- ERP
- Accounting platform
- CBA

---

# Enterprise Search Dependencies

Search consumes authorized index feeds from participating modules.

It depends on:

- IAM
- Configuration
- Security
- Observability

---

# Security Dependencies

Security consumes:

- IAM
- Audit
- Observability
- DevOps
- Developer Platform
- Configuration

and may integrate with:

- SIEM
- vulnerability scanners
- secret-management systems
- certificate systems

---

# Observability Dependencies

Observability receives telemetry from all production services.

It shall avoid becoming a hard synchronous dependency for normal business processing.

---

# Scheduler Dependencies

Scheduler depends on:

- IAM for administration
- Configuration
- Audit
- Observability

Scheduled business work executes through approved module contracts.

---

# Developer Platform Dependencies

Developer Platform consumes:

- API specifications
- Event specifications
- Architecture documentation
- Testing Platform
- DevOps
- Security

---

# Testing Platform Dependencies

Testing consumes:

- Developer Platform
- CBA simulator
- EIH contracts
- Module APIs
- DevOps pipelines
- Security tooling

---

# DevOps Dependencies

DevOps integrates:

- Testing
- Security scanning
- Observability
- Configuration
- artifact repositories
- deployment environments

---

# Command Center Dependencies

The Command Center aggregates from:

- Observability
- Operations
- Digital Channels
- EIH
- Reconciliation
- Treasury
- Risk
- BaaS
- Security
- Incident-management systems

The Command Center should generally consume summarized interfaces rather than private module data stores.

---

# Dependency Criticality

Dependencies should eventually be classified as:

- Critical synchronous
- Critical asynchronous
- Optional synchronous
- Optional asynchronous
- Administrative
- Analytical

This classification belongs to detailed Architecture documentation.

---

# Circular Dependency Rule

Module design shall minimize circular runtime dependencies.

Where two domains require bidirectional information exchange, preferred patterns include:

- Events
- Shared contract
- Orchestration service
- Dedicated domain API

rather than direct database sharing.

---

# Dependency Failure Rule

For every critical dependency, the consuming module shall define:

- Timeout behavior
- Retry behavior
- Degraded behavior
- User-facing status
- Observability
- Recovery strategy

---

# Acceptance Criteria

This dependency map is complete when:

1. Every major module has documented upstream dependencies.
2. Shared services are identifiable.
3. Direct CBA dependencies are mediated appropriately.
4. Optional and critical dependencies can be classified in Architecture.
5. No module requires undocumented direct database access to another domain.
6. Failure behavior can be derived from dependency relationships.
