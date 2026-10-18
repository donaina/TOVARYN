---
id: BOS-API-CATALOG-PARTNER-001
title: Partner API Catalog
version: 1.0.0
status: Draft
owner: BaaS & API Platform
category: API
parent: TOVARYN API Documentation
last_updated: 2026-09-25
---

# TOVARYN Partner API Catalog

## 1. Purpose

This document defines the initial external API surface intended for Banking-as-a-Service partners and other approved third-party applications.

The catalog establishes:

- API families
- Partner-facing capabilities
- Authentication expectations
- Environment boundaries
- Idempotency requirements
- Webhook relationships
- Ownership
- Lifecycle status

Machine-readable endpoint definitions shall be maintained through OpenAPI contracts.

---

# 2. Partner API Principles

## PARTNER-API-PRN-001 — Explicit Exposure

Internal TOVARYN APIs are not automatically partner APIs.

Every externally exposed capability shall be deliberately approved for partner use.

---

## PARTNER-API-PRN-002 — Stable Contracts

Partner APIs require stronger compatibility guarantees than ordinary internal APIs.

---

## PARTNER-API-PRN-003 — Least Privilege

A partner application shall access only explicitly entitled:

- APIs
- products
- resources
- environments
- operations

---

## PARTNER-API-PRN-004 — Partner Isolation

One partner shall not access another partner's protected data or configuration.

---

## PARTNER-API-PRN-005 — CBA Independence

Partners shall integrate with stable TOVARYN contracts rather than vendor-specific Core Banking APIs.

---

# 3. API Environments

TOVARYN partner APIs shall distinguish environments.

Recommended minimum:

```text id="partnerapi1"
SANDBOX
PRODUCTION
```

Additional environments may exist internally.

---

# 4. Sandbox

Sandbox shall allow partners to:

- Integrate safely
- Test authentication
- Test APIs
- Test webhooks
- Simulate selected outcomes

Sandbox data shall not represent real production banking state.

---

# 5. Production

Production access shall require explicit activation and approved credentials.

Sandbox credentials shall not work in production.

---

# 6. Partner Application

API access shall be associated with a specific partner application.

Conceptual identity:

```text id="partnerapi2"
tenant
  ↓
partner
  ↓
application
  ↓
environment
```

---

# 7. Authentication

Preferred partner authentication may use:

- OAuth 2.0 client credentials
- mTLS where required
- other approved application authentication

API keys may be supported only where explicitly governed.

---

# 8. Authorization

Authentication shall be combined with:

- Application scopes
- Partner entitlement
- Product entitlement
- Environment
- Resource ownership

---

# 9. Partner Scopes

Conceptual scopes may include:

```text id="partnerapi3"
customers.read
customers.create

accounts.read
accounts.create

transfers.read
transfers.create

webhooks.manage
```

Exact scopes shall be defined by the approved partner API contracts.

---

# 10. API Categories

Initial partner-facing API families may include:

1. Partner Platform
2. Customer
3. Account
4. Transaction / Transfer
5. Product
6. Document
7. Identity / Verification
8. Webhook
9. Operation Status
10. Reporting / Usage

Availability shall depend on partner entitlement and deployment capability.

---

# 11. Partner Platform API

## API ID

`BOS-PARTNER-PLATFORM`

Purpose:

- Application metadata
- environment information
- credential metadata
- entitlement discovery

Potential endpoints:

```text id="partnerapi4"
GET /partner/v1/application
GET /partner/v1/capabilities
GET /partner/v1/products
```

Sensitive credential secret material shall not be returned through ordinary metadata endpoints.

---

# 12. Customer API

## API ID

`BOS-PARTNER-CUSTOMER`

Purpose:

- Customer creation where authorized
- customer retrieval
- status
- partner/customer mapping

Potential endpoints:

```text id="partnerapi5"
POST /partner/v1/customers
GET  /partner/v1/customers/{customer_id}
GET  /partner/v1/customers
```

---

# 13. Customer Creation Boundary

Customer creation may involve:

```text id="partnerapi6"
Partner Request
    ↓
TOVARYN Validation
    ↓
Identity/KYC Workflow
    ↓
Approval if required
    ↓
CBA Integration
    ↓
TOVARYN Customer Reference
```

The exact workflow depends on institution policy.

---

# 14. Partner Customer Reference

Partners may submit their own customer reference.

TOVARYN shall maintain its own immutable resource ID separately.

Example:

```json id="partnerapi7"
{
  "id": "cus_123",
  "partner_reference": "CUSTOMER-8821"
}
```

---

# 15. Account API

## API ID

`BOS-PARTNER-ACCOUNT`

Purpose:

- Account creation where entitled
- account retrieval
- account status
- account balance/reference retrieval where permitted

Potential endpoints:

```text id="partnerapi8"
POST /partner/v1/accounts
GET  /partner/v1/accounts/{account_id}
GET  /partner/v1/accounts
```

---

# 16. Account Source of Truth

Where the CBA owns the underlying account:

> The Core Banking Application remains authoritative for official account financial state.

TOVARYN may provide normalized partner representations.

---

# 17. Account Creation Idempotency

Partner account creation should support idempotency.

Repeated requests shall not create duplicate accounts for the same logical operation.

---

# 18. Balance API

Where permitted:

```text id="partnerapi9"
GET /partner/v1/accounts/{account_id}/balance
```

The response shall identify appropriate:

- Amount
- currency
- freshness/status where relevant

---

# 19. Transaction API

## API ID

`BOS-PARTNER-TRANSACTION`

Purpose:

- Transaction retrieval
- transaction status
- partner-facing transaction history

Potential:

```text id="partnerapi10"
GET /partner/v1/transactions/{transaction_id}
GET /partner/v1/transactions
```

---

# 20. Transfer API

## API ID

`BOS-PARTNER-TRANSFER`

Purpose:

- Initiate permitted money movement
- retrieve transfer
- retrieve final status

Potential endpoints:

```text id="partnerapi11"
POST /partner/v1/transfers
GET  /partner/v1/transfers/{transfer_id}
```

---

# 21. Transfer Idempotency

Transfer creation shall require or explicitly support an idempotency key.

For externally retryable financial APIs, requiring a key is strongly preferred.

---

# 22. Transfer Request

Conceptual:

```json id="partnerapi12"
{
  "source_account_id": "acc_123",
  "destination": {
    "bank_code": "...",
    "account_number": "..."
  },
  "amount": "50000.00",
  "currency": "NGN",
  "partner_reference": "PAY-100292"
}
```

---

# 23. Transfer Result States

Partner-facing transfer state may include:

```text id="partnerapi13"
PENDING
PROCESSING
SUCCEEDED
FAILED
UNKNOWN
```

Exact state vocabulary shall be defined by the transfer contract.

---

# 24. Unknown Outcome

A timeout shall not automatically produce:

```text id="partnerapi14"
FAILED
```

when TOVARYN cannot prove failure.

The partner shall be able to query the same transfer reference/resource for final resolution.

---

# 25. Duplicate Transfer Safety

A partner retrying the same idempotency key shall not create another financial instruction.

---

# 26. Beneficiary Validation

Where TOVARYN exposes beneficiary/name-enquiry capabilities, the API shall distinguish:

- Lookup result
- financial transaction

A successful beneficiary lookup does not guarantee a later transfer will succeed.

---

# 27. Product API

## API ID

`BOS-PARTNER-PRODUCT`

Purpose:

- Discover partner-entitled products
- retrieve product metadata
- eligibility metadata where applicable

Potential:

```text id="partnerapi15"
GET /partner/v1/products
GET /partner/v1/products/{product_id}
```

Only products explicitly available to the partner shall be returned.

---

# 28. Document API

## API ID

`BOS-PARTNER-DOCUMENT`

Purpose:

- Upload required documents
- retrieve document metadata
- inspect verification status

Potential:

```text id="partnerapi16"
POST /partner/v1/documents
GET  /partner/v1/documents/{document_id}
```

---

# 29. Document Security

Partner document APIs shall enforce:

- Tenant/partner isolation
- file limits
- file validation
- malware controls where required
- appropriate storage authorization

---

# 30. Identity Verification API

## API ID

`BOS-PARTNER-IDENTITY`

Purpose:

- Submit or initiate permitted identity verification
- retrieve verification status

Potential:

```text id="partnerapi17"
POST /partner/v1/identity-verifications
GET  /partner/v1/identity-verifications/{id}
```

---

# 31. Jurisdiction-Specific Identity

Verification methods such as:

- BVN
- NIN
- other national identifiers

are jurisdiction-specific connectors and shall not be treated as universal TOVARYN requirements.

---

# 32. Operation API

## API ID

`BOS-PARTNER-OPERATIONS`

Purpose:

- Query long-running API operations

Potential:

```text id="partnerapi18"
GET /partner/v1/operations/{operation_id}
```

---

# 33. Async Behavior

Partner APIs returning `202 Accepted` shall provide a queryable operation or resource reference.

`202` shall never mean final business success.

---

# 34. Webhook API

## API ID

`BOS-PARTNER-WEBHOOK`

Purpose:

- Configure webhook endpoint
- manage subscriptions
- test endpoint
- retrieve delivery history
- replay eligible deliveries

Potential:

```text id="partnerapi19"
POST /partner/v1/webhook-endpoints
GET  /partner/v1/webhook-endpoints
PATCH /partner/v1/webhook-endpoints/{id}
GET  /partner/v1/webhook-deliveries
POST /partner/v1/webhook-deliveries/{id}/replay
```

---

# 35. Webhook Event Families

Potential event families include:

```text id="partnerapi20"
customer.created
customer.updated
account.created
account.status_changed
transfer.pending
transfer.completed
transfer.failed
document.verified
```

Only approved events shall be externally exposed.

---

# 36. Internal vs External Events

Internal TOVARYN event schemas shall not automatically become partner webhook contracts.

Partner contracts require:

- Security review
- data minimization
- compatibility guarantees

---

# 37. Partner Usage API

## API ID

`BOS-PARTNER-USAGE`

Potentially exposes:

- API usage
- rate limit consumption
- billing usage where applicable

Potential:

```text id="partnerapi21"
GET /partner/v1/usage
```

---

# 38. Partner Billing API

Where Pricing & Billing is enabled:

```text id="partnerapi22"
GET /partner/v1/billing-statements
GET /partner/v1/billing-statements/{id}
```

may expose TOVARYN platform/BaaS charges.

It shall not be confused with customer account ledger balances owned by the CBA.

---

# 39. Partner Reporting

Large partner reports shall use async report/export patterns.

Potential:

```text id="partnerapi23"
POST /partner/v1/reports
GET  /partner/v1/reports/{id}
```

---

# 40. Pagination

Collection endpoints shall use the standard TOVARYN pagination contract.

---

# 41. Filtering

Only documented filters shall be supported.

Partners shall not access arbitrary internal query mechanisms.

---

# 42. Error Model

All partner APIs shall use the TOVARYN standard error contract.

---

# 43. Error Stability

Published partner error codes shall remain stable within the compatibility policy.

---

# 44. Rate Limiting

Partner API limits may be scoped by:

- Partner
- Application
- Environment
- endpoint
- product

---

# 45. Rate Limit Headers

TOVARYN may expose safe rate-limit metadata where useful.

Exact header conventions shall be standardized before public API release.

---

# 46. Quotas

Longer-period quotas may exist independently from request-per-second limits.

---

# 47. API Abuse Protection

Partner APIs shall protect against:

- Excessive requests
- credential abuse
- malformed payload floods
- duplicate transaction submission

---

# 48. Credential Rotation

Partners shall be able to rotate credentials using a controlled process.

Credential rotation shall preserve audit history.

---

# 49. Credential Compromise

TOVARYN shall support rapid:

- Application credential revocation
- application suspension
- partner suspension

without requiring platform-wide downtime.

---

# 50. IP Allowlisting

IP allowlisting may be an additional partner control.

It shall not substitute for application authentication.

---

# 51. Partner Entitlement

Each partner application shall have an entitlement matrix.

Conceptual:

| Capability | Sandbox | Production |
|---|---:|---:|
| Customer Create | Yes | Yes |
| Account Create | Yes | Yes |
| Transfer Initiate | Simulated | Yes |
| Card Issue | No | No |

Actual entitlements are institution-specific.

---

# 52. Capability Discovery

The partner platform may expose effective application capabilities.

This helps prevent partners relying on undocumented unavailable features.

---

# 53. Partner Reference

For operations where reconciliation matters, partners should provide a stable partner reference.

TOVARYN shall still generate its own internal reference.

---

# 54. Correlation

Partners may provide a correlation ID.

TOVARYN may accept and propagate it subject to validation/length controls.

---

# 55. Sensitive Data

Partner APIs shall follow data-minimization principles.

Partner entitlement to an account does not automatically grant access to all related customer information.

---

# 56. Audit

Material partner actions shall record:

- Partner
- application
- operation
- tenant
- resource
- result
- correlation

---

# 57. Observability

TOVARYN should measure partner-facing:

- Request rate
- latency
- error rate
- rate-limit events
- unknown outcomes
- webhook delivery health

---

# 58. Partner Portal Integration

The Partner Portal shall provide access to applicable:

- Documentation
- applications
- credentials
- sandbox
- webhooks
- usage
- support
- production promotion

---

# 59. API Documentation

Partner documentation shall include:

- Authentication
- endpoint contract
- examples
- errors
- idempotency
- pagination
- webhooks
- versioning
- rate limits

---

# 60. SDKs

TOVARYN may provide generated or maintained SDKs.

An SDK does not replace the documented API contract.

---

# 61. OpenAPI Publication

Only approved partner-facing paths shall appear in the external OpenAPI specification.

Internal administrative paths shall be excluded.

---

# 62. Production Promotion

Partner production activation may require:

- Technical testing
- contract validation
- webhook verification
- security review
- business approval
- compliance approval where applicable

The workflow is institution-configurable.

---

# 63. Partner API Lifecycle

Each partner API shall have:

- Owner
- major version
- lifecycle
- OpenAPI contract
- compatibility policy

---

# 64. Partner API Acceptance Criteria

The Partner API Catalog is acceptable when:

1. External APIs are explicitly separated from internal APIs.
2. Partner applications have unique identities.
3. Sandbox and production are isolated.
4. Partner entitlements restrict capability.
5. Financial APIs support safe idempotency.
6. Unknown outcomes remain queryable.
7. Webhooks use governed external contracts.
8. Partner isolation is enforced.
9. Published contracts use OpenAPI and standard error models.
10. Credential revocation can occur without affecting unrelated partners.
