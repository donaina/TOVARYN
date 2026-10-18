---
id: BOS-ARCH-OCI-REF-001
title: Oracle VPS Reference Architecture
version: 0.1.0
status: Draft
owner: Architecture
category: Architecture
parent: TOVARYN Architecture
last_updated: 2026-09-27
---

# Oracle VPS Reference Architecture

## Decision scope

This is the **reference MVP test environment** for a configurable bank profile and synthetic customer data. It runs TOVARYN and a Fineract test instance on the user's Oracle Ampere A1 Ubuntu VPS. It is a single host and a single failure domain. The TOVARYN product remains institution neutral; commercial banks and MFBs are its first target segments.

Sizing assumes an A1 VM with **2 OCPUs and 12 GB RAM** until the instance is checked. Oracle's Always Free resource page currently describes that allocation, while another Oracle Arm overview states a different free-hours figure. The tenancy console and actual VM configuration govern this deployment. No capacity claim is made for production traffic.

## Service topology

```mermaid
flowchart TB
    Staff["Test staff browser"] --> Caddy["Caddy TLS ingress"]
    Caddy --> Web["TOVARYN web"]
    Caddy --> API["TOVARYN API"]
    Caddy --> IdP["Keycloak OIDC"]
    API --> PG["PostgreSQL: TOVARYN DB"]
    IdP --> KCDB["PostgreSQL: Keycloak DB"]
    API --> Adapter["Fineract adapter"]
    Adapter --> Fineract["Fineract API"]
    Fineract --> CoreDB["Fineract database"]
    Worker["TOVARYN durable worker"] --> PG
    Worker --> Adapter
```

All components may share one physical host in the test environment, but the database roles, service credentials and container networks remain separate. `TOVARYN web` and `TOVARYN API` are planned services, not existing software in this repository.

## Platform choices

| Concern | Reference choice | Boundary |
|---|---|---|
| Institution isolation | One deployment per institution | One test profile now; a second bank receives a separate deployment and secrets. |
| Runtime | Docker Compose on Ubuntu ARM64 | Pin image digests and confirm architecture support before launch. |
| Ingress | Caddy TLS and routing | Only required web/auth/API paths exposed. |
| Staff identity | Keycloak OIDC | TOVARYN checks roles, object scope and maker-checker server-side. |
| TOVARYN backend | TypeScript Node.js API and worker | Build from the approved OpenAPI contract; no direct CBA access outside the adapter. |
| Staff interface | Next.js/TypeScript | Reads TOVARYN APIs; never calls Fineract directly. |
| TOVARYN persistence | PostgreSQL | Requests, approvals, idempotency, audit references and outbox. |
| Fineract persistence | Separate Fineract-supported database | CBA remains authoritative for its owned customer/account data. |
| Async work | PostgreSQL outbox and worker | No Redis or separate broker for this low-volume test. |
| Observability | Structured logs, health, metrics and OCI VM monitoring | Durable audit evidence lives separately in TOVARYN DB. |

## Provisional memory envelope

This is a starting **budget to measure**, not a guarantee: Fineract up to 2.5 GB; its database up to 1.5 GB; Keycloak 2 GB; shared PostgreSQL service up to 1 GB; TOVARYN API and worker together up to 1.25 GB; web up to 0.75 GB; host, Caddy and monitoring about 1.5 GB. That totals about 10.5 GB and leaves about 1.5 GB headroom on a 12 GB VM. CPU and storage I/O may become limiting before RAM. If actual measurements exceed this envelope, move Fineract, identity or database to another host instead of suppressing health checks or disabling durability.

Keycloak's container documentation recommends a 2 GB limit for smaller production-ready deployments. This reference limit is a sizing input, not a claim that the combined single-host stack is production-ready.

## Network and trust boundaries

- Public: Caddy on 80/443 for TLS and redirect; SSH restricted to approved administration paths.
- Private: PostgreSQL, Fineract database, Fineract API, worker and management ports have no public host-port mapping.
- Keycloak login is reachable through the controlled ingress; its administration path is restricted to trusted operators.
- TOVARYN API verifies token signature, issuer, audience and expiry, then evaluates institution, branch, customer and action permissions. The browser never supplies an authoritative tenant value.
- Caddy and Docker network isolation do not replace application authorization.

## Data and recovery

TOVARYN, Keycloak and Fineract have separate databases and service users. Take encrypted off-host backups of each using its supported procedure, retain the encryption key outside the VPS, and rehearse restores. A snapshot or dump on the same VPS is not a disaster-recovery copy. The single host cannot meet high-availability expectations for a production bank.

The phone-change worker writes the request, approval and outbox record durably before calling Fineract. A timeout leaves the operation `UNKNOWN` until enquiry/read-back or controlled investigation resolves it. No blind retry of an ambiguous CBA write.

## Deployment gates

1. Confirm actual VM CPU, RAM, disk, OS architecture and available headroom.
2. Verify ARM64 container images and deployed Fineract version, client `mobileNo` behavior and Fineract maker-checker settings.
3. Prove the baseline with synthetic data, restart/recovery tests and an encrypted off-host restore.
4. Review any real bank deployment separately for institution policy, security, availability, residency and support.

See [Oracle VPS Deployment Plan](../09-Implementation/14-Oracle_VPS_Deployment_Plan.md) and the accepted reference-scoped ADRs.
