---
id: BOS-PILOT-001
title: TOVARYN Reference Pilot Decision
version: 0.2.0
status: Draft
owner: Product Management
category: Product
parent: TOVARYN MVP Definition
last_updated: 2026-09-28
---

# Reference Pilot Decision

## Product market

TOVARYN shall serve financial institutions through configurable institution and CBA boundaries, with **commercial banks and microfinance banks** as the initial target segments. A Fineract adapter is the **first implementation**, not a product dependency or a limit on future CBA adapters.

## Reference environment

The first end-to-end journey shall run against a **Fineract test instance with synthetic customers**. The reference institution is a configurable test profile representing a deposit-taking bank. It shall exercise both MFB and commercial-bank policy variations where they materially differ. No real institution or production tenant has been selected for deployment.

## First controlled journey

**Customer phone number change**, initiated by a maker and approved by a different authorized checker.

1. Staff searches and opens a customer profile with source attribution.
2. Maker initiates a phone-change request, records reason and approved evidence reference, and sees the proposed value masked thereafter.
3. TOVARYN validates identity, object scope, institution policy, duplicate request conditions and phone format.
4. A different authorized checker reviews evidence and approves or rejects the request.
5. After approval, the Fineract adapter reads current client data, checks the expected prior state and sends the approved update to the configured Fineract tenant.
6. TOVARYN confirms the outcome by Fineract response and, when needed, a read-back. A timeout or contradictory evidence produces `UNKNOWN`, not `FAILED` or an automatic replay.
7. Audit records actors, decisions, references, timestamps and outcome without putting the full phone number in ordinary logs.
8. Notification is sent according to the institution's approved policy only after the status is known or with explicit provisional wording.

This is the first thin control test within the [expanded reference MVP](08-Expanded_Reference_MVP.md). The full synthetic reference release also includes controlled client onboarding, savings account application, case and exception work, and daily oversight.

This is a **customer-data change**, not a financial posting. It still requires identity verification, privacy controls, maker-checker, and a controlled recovery path. The proof-of-identity and notification rules are institution-configured and require bank approval before a real pilot.

## Fineract boundary

[Apache Fineract's published legacy API](https://fineract.apache.org/docs/legacy/) describes client retrieval and `PUT /api/v1/clients/{clientId}` for basic client updates. It lists `mobileNo` among client attributes. The exact field behavior, maker-checker configuration and response semantics must be verified against the selected deployed Fineract version before coding the adapter. TOVARYN exposes its own stable contract and translates through the adapter. See [MVP Phone Change Contract](../06-API/13-Phone_Change_Contract.md).

## Acceptance evidence

- Synthetic customer can be found and read without exposing unauthorized records.
- Maker cannot approve their own request; checker cannot bypass evidence and permissions.
- The selected test instance accepts the update and read-back matches the approved value.
- Duplicate submission and duplicate approval do not produce repeated changes.
- Timeout before finality remains `UNKNOWN` until a controlled enquiry resolves it.
- Audit can reconstruct the request and decision without leaking sensitive phone data.
- The same TOVARYN journey works with an MFB and commercial-bank policy profile while differences remain configuration, not hardcoded CBA logic.

## Open before a real institution pilot

- Name the institution and its production approval owners.
- Verify its deployed CBA version, fields, maker-checker settings and tenant routing.
- Approve customer verification, phone normalization, privacy, notification and retention policy.
- Verify the reference-scoped ADRs against actual VPS capacity and the institution’s production requirements.
