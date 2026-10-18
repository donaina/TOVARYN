---
id: BOS-IMPL-OCI-001
title: Oracle VPS Reference Deployment Plan
version: 0.2.0
status: Draft
owner: Platform Engineering, DevOps & Security
category: Implementation
parent: TOVARYN Implementation Documentation
last_updated: 2026-09-28
---

# Oracle VPS Reference Deployment Plan

This plan implements the [reference architecture](../04-Architecture/13-Oracle_VPS_Reference_Architecture.md) on the user's Oracle A1 Ubuntu VPS for synthetic-data testing. It is a deployment plan, not a claim that TOVARYN containers already exist.

## Inventory first

Record `uname -m`, `nproc`, `free -h`, filesystem size and free space, Docker/Compose versions, running containers, reserved ports, domain/DNS, Fineract version and database configuration. The assumed 2 OCPU/12 GB shape must be verified. Preserve existing containers and volumes; do not overwrite an active Fineract environment while assembling the new stack.

## Build sequence

1. Establish a separate test namespace, Docker networks, persistent volumes and encrypted secret files with restricted access. Pin images to tested versions/digests; validate ARM64 support.
2. Bring up the Fineract-supported database and Fineract test API. Verify health, tenant routing and `GET`/`PUT` client behavior using synthetic records only.
3. Start PostgreSQL with distinct TOVARYN and Keycloak databases, roles, backup procedures and migration ownership.
4. Start Keycloak in a production-style container configuration behind Caddy; create the reference realm, staff identities and separate maker/checker users. Require MFA for administrative access.
5. Build and deploy TOVARYN API, worker and web after their code and migrations exist. API and worker share TOVARYN data contracts but use distinct process roles. No public DB, broker, Fineract or container management ports.
6. Configure Caddy TLS, DNS, rate and body-size limits; expose only approved paths. Restrict Keycloak administration and SSH.
7. Run the synthetic phone-change control journey first, then onboarding, savings application, case and oversight journeys from the [expanded reference MVP](../02-Product/08-Expanded_Reference_MVP.md). Include duplicate submission, self-approval denial, rejection, Fineract timeout, read-back, `UNKNOWN` outcome and restart recovery. Client/account writes require the G0 contract probes in the [engineering backlog](15-Practical_Engineering_Backlog.md).
8. Verify off-host encrypted backups and restore into a clean test environment before calling the test deployment ready.

## Release gate

A release must carry a versioned image set, migration plan, rollback procedure, configuration diff, smoke-test results, audit check, capacity snapshot and named operator. `docker compose up` by itself is not an acceptance test.

## Capacity gate

Measure actual idle and peak memory/CPU during Fineract, Keycloak and TOVARYN startup. If the same-host stack exceeds safe headroom, move a component or use a larger paid host; do not reduce database durability or disable audit to fit. A one-VM test environment has no production HA claim.

## Decisions not yet verified

The actual VM size, storage, deployed Fineract version, ARM64 image support, domain, backup destination and real institution identity policy are unknown. The reference ADRs select architecture; these runtime facts require measurement before deployment.
