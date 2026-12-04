# B03 Contract Probe Results — Deployed Fineract Test Core

**Probe date:** 2026-12-04
**Deployed Fineract version:** 1.17.0-SNAPSHOT (commit `bfdc70c39d3c6c85927d68f316eb3d565894f729`, closest tag `1.16.1`, branch `develop`)
**Container image:** `apache/fineract:bfdc70c39d3c6c85927d68f316eb3d565894f729` (arm64)
**VPS host:** Oracle A1 ARM64, Ubuntu 24.04.4 LTS
**Container name:** `tovaryn-fineract` (Docker Compose, internal network)
**Base URL:** `https://<container-ip>:8443/fineract-provider` (HTTPS, port 8443 — not 8080)
**API path prefix:** `/api/v1`
**Tenant header:** `Fineract-Platform-TenantId: default`
**Authentication:** Basic auth (redacted in fixtures)
**Tenant identifier:** `default`

All data below is synthetic. No production customer records, credentials, or real banking data are included.

---

## Environment notes

- Tomcat listens on **port 8443 (HTTPS)**, context path `/fineract-provider`. Port 8080 is **not** used.
- The actuator health endpoint is at `https://localhost:8443/fineract-provider/actuator/health` and returns `{"groups":["liveness","readiness"],"status":"UP"}`.
- The previous healthcheck used `curl` on port 8080 path `/fineract-actuator/health`; `curl` is not installed in the image. Fixed to use `wget --no-check-certificate` on `https://localhost:8443/fineract-provider/actuator/health` (see `b02/docker-compose.yml`).
- The container healthcheck now passes (`healthy`).

---

## Probe 1: Client Create (POST /api/v1/clients)

**Request (sanitized):**
```json
{
  "firstname": "Synthetic",
  "lastname": "Client",
  "active": true,
  "officeId": 1,
  "dateFormat": "dd MMMM yyyy",
  "activationDate": "04 December 2026",
  "locale": "en",
  "legalFormId": 1
}
```

**Response (200 OK):**
```json
{
  "officeId": 1,
  "clientId": 1,
  "resourceId": 1
}
```

**Mandatory fields discovered:** `firstname`, `lastname`, `active`, `officeId`, `dateFormat`, `activationDate` (requires `locale`), `legalFormId`. The `email` parameter is not supported.

---

## Probe 2: Client Read (GET /api/v1/clients/{clientId})

**Request (sanitized):** `GET /api/v1/clients/1`

**Response (200 OK):**
```json
{
  "id": 1,
  "accountNo": "000000001",
  "status": {
    "id": 300,
    "code": "clientStatusType.active",
    "value": "Active"
  },
  "active": true,
  "activationDate": [2026, 12, 4],
  "firstname": "Synthetic",
  "lastname": "Client",
  "displayName": "Synthetic Client",
  "isStaff": false,
  "officeId": 1,
  "officeName": "Head Office",
  "timeline": {
    "submittedOnDate": [2026, 12, 4],
    "activatedOnDate": [2026, 12, 4],
    "activatedByUsername": "mifos",
    "activatedByFirstname": "App",
    "activatedByLastname": "Administrator"
  },
  "savingsProductName": "1",
  "legalForm": {
    "id": 1,
    "code": "legalFormType.person",
    "value": "Person"
  },
  "clientCollateralManagements": [],
  "groups": []
}
```

**Observation:** Clients are created in `Active` status immediately — no separate approval step for client creation.

---

## Probe 3: Client Search (GET /api/v1/clients)

**Request (sanitized):** `GET /api/v1/clients`

**Response (200 OK):**
```json
{
  "pageItems": [
    {
      "id": 1,
      "accountNo": "000000001",
      "status": {
        "id": 300,
        "code": "clientStatusType.active",
        "value": "Active"
      },
      "subStatus": { "active": false, "mandatory": false },
      "active": true,
      "activationDate": [2026, 12, 4],
      "firstname": "Synthetic",
      "lastname": "Client",
      "displayName": "Synthetic Client",
      "gender": {},
      "clientType": {},
      "clientClassification": {},
      "isStaff": false,
      "officeId": 1,
      "officeName": "Head Office",
      "timeline": {
        "submittedOnDate": [2026, 12, 4],
        "submittedByUsername": "mifos",
        "submittedByFirstname": "App",
        "submittedByLastname": "Administrator",
        "activatedOnDate": [2026, 12, 4],
        "activatedByUsername": "mifos",
        "activatedByFirstname": "App",
        "activatedByLastname": "Administrator"
      },
      "legalForm": { "id": 1, "code": "legalFormType.person", "value": "Person" },
      "clientNonPersonDetails": { "constitution": {}, "mainBusinessLine": {} }
    }
  ],
  "totalFilteredRecords": 1
}
```

---

## Probe 4: Client Update (PUT /api/v1/clients/{clientId})

**Request (sanitized):**
```json
{
  "firstname": "Synthetic Updated",
  "lastname": "Client",
  "active": true,
  "dateFormat": "dd MMMM yyyy",
  "activationDate": "04 December 2026",
  "locale": "en",
  "legalFormId": 1
}
```

**Response (200 OK):**
```json
{
  "officeId": 1,
  "clientId": 1,
  "resourceId": 1,
  "changes": { "firstname": "Synthetic Updated" }
}
```

**Observation:** `officeId` is not supported on update (returns 400 `error.msg.parameter.unsupported`). The `changes` object reflects only the fields actually modified.

---

## Probe 5: Client-Account Overview (GET /api/v1/clients/{clientId}/accounts)

**Request (sanitized):** `GET /api/v1/clients/1/accounts`

**Response (200 OK):**
```json
{
  "groupLoanIndividualMonitoringAccounts": [],
  "savingsAccounts": [
    {
      "id": 1,
      "accountNo": "000000001",
      "productId": 1,
      "productName": "Test Savings Product",
      "shortProductName": "TST-SAV",
      "status": {
        "id": 100,
        "code": "savingsAccountStatusType.submitted.and.pending.approval",
        "value": "Submitted and pending approval",
        "submittedAndPendingApproval": true,
        "approved": false,
        "rejected": false,
        "withdrawnByApplicant": false,
        "active": false,
        "closed": false,
        "prematureClosed": false,
        "transferInProgress": false,
        "transferOnHold": false,
        "matured": false
      },
      "currency": {
        "code": "USD",
        "name": "US Dollar",
        "decimalPlaces": 2,
        "displaySymbol": "$",
        "nameCode": "currency.USD",
        "displayLabel": "US Dollar ($)"
      },
      "accountType": { "id": 1, "code": "accountType.individual", "value": "Individual" },
      "timeline": {
        "submittedOnDate": [2026, 12, 4],
        "submittedByUsername": "mifos",
        "submittedByFirstname": "App",
        "submittedByLastname": "Administrator"
      },
      "subStatus": {
        "id": 0,
        "code": "SavingsAccountSubStatusEnum.none",
        "value": "None",
        "none": true,
        "inactive": false,
        "dormant": false,
        "escheat": false,
        "block": false,
        "blockCredit": false,
        "blockDebit": false
      },
      "depositType": {
        "id": 100,
        "code": "depositAccountType.savingsDeposit",
        "value": "Savings"
      }
    }
  ],
  "guarantorAccounts": [],
  "workingCapitalLoanAccounts": []
}
```

**Observation:** Client-account overview returns savings accounts grouped separately from loan/guarantor accounts. Each savings account carries its full status object, currency, account type, and timeline.

---

## Probe 6: Savings Product Read (GET /api/v1/savingsproducts)

**Request (sanitized):** `GET /api/v1/savingsproducts`

**Response (200 OK):**
```json
[
  {
    "id": 1,
    "name": "Test Savings Product",
    "shortName": "TST-SAV",
    "description": "A synthetic test savings product",
    "currency": {
      "code": "USD",
      "name": "US Dollar",
      "decimalPlaces": 2,
      "displaySymbol": "$",
      "nameCode": "currency.USD",
      "displayLabel": "US Dollar ($)"
    },
    "nominalAnnualInterestRate": 5.000000,
    "interestCompoundingPeriodType": {
      "id": 1,
      "code": "savings.interest.period.savingsCompoundingInterestPeriodType.daily",
      "value": "Daily"
    },
    "interestPostingPeriodType": {
      "id": 4,
      "code": "savings.interest.posting.period.savingsPostingInterestPeriodType.monthly",
      "value": "Monthly"
    },
    "interestCalculationType": {
      "id": 1,
      "code": "savingsInterestCalculationType.dailybalance",
      "value": "Daily Balance"
    },
    "interestCalculationDaysInYearType": {
      "id": 365,
      "code": "savingsInterestCalculationDaysInYearType.days365",
      "value": "365 Days"
    },
    "withdrawalFeeForTransfers": false,
    "allowOverdraft": false,
    "enforceMinRequiredBalance": false,
    "lienAllowed": false,
    "withHoldTax": false,
    "accountingRule": { "id": 1, "code": "accountingRuleType.none", "value": "NONE" },
    "isDormancyTrackingActive": false
  }
]
```

---

## Probe 7: Savings Application Create (POST /api/v1/savingsaccounts)

**Request (sanitized):**
```json
{
  "clientId": 1,
  "productId": 1,
  "dateFormat": "dd MMMM yyyy",
  "locale": "en",
  "submittedOnDate": "04 December 2026"
}
```

**Response (200 OK):**
```json
{
  "officeId": 1,
  "clientId": 1,
  "savingsId": 1,
  "resourceId": 1,
  "gsimId": 0
}
```

**Mandatory fields discovered:** `clientId`, `productId`, `dateFormat`, `locale`, `submittedOnDate` (requires `locale`).

---

## Probe 8: Savings Application Read (GET /api/v1/savingsaccounts/{savingsId})

**Request (sanitized):** `GET /api/v1/savingsaccounts/1`

**Response (200 OK):**
```json
{
  "id": 1,
  "accountNo": "000000001",
  "depositType": {
    "id": 100,
    "code": "depositAccountType.savingsDeposit",
    "value": "Savings"
  },
  "clientId": 1,
  "clientName": "Synthetic Updated Client",
  "savingsProductId": 1,
  "savingsProductName": "Test Savings Product",
  "fieldOfficerId": 0,
  "status": {
    "id": 100,
    "code": "savingsAccountStatusType.submitted.and.pending.approval",
    "value": "Submitted and pending approval",
    "submittedAndPendingApproval": true,
    "approved": false,
    "rejected": false,
    "withdrawnByApplicant": false,
    "active": false,
    "closed": false,
    "prematureClosed": false,
    "transferInProgress": false,
    "transferOnHold": false,
    "matured": false
  },
  "subStatus": { "id": 0, "code": "SavingsAccountSubStatusEnum.none", "value": "None" },
  "timeline": {
    "submittedOnDate": [2026, 12, 4],
    "submittedByUsername": "mifos",
    "submittedByFirstname": "App",
    "submittedByLastname": "Administrator"
  },
  "currency": { "code": "USD", "name": "US Dollar", "decimalPlaces": 2 },
  "nominalAnnualInterestRate": 5.000000,
  "summary": {
    "currency": { "code": "USD", "name": "US Dollar", "decimalPlaces": 2 },
    "totalInterestPosted": 0,
    "accountBalance": 0.000000,
    "totalOverdraftInterestDerived": 0,
    "interestNotPosted": 0,
    "availableBalance": 0.000000
  }
}
```

**Observation:** Savings applications are created in `submitted.and.pending.approval` status — **not active**. `approved: false`, `active: false`. A separate approval/activation step is required before the account becomes usable. This is a critical finding for B03's "relevant approval/activation states" requirement.

---

## Probe 9: Error Case — Invalid Client Create (missing mandatory field)

**Request:** POST /api/v1/clients with missing `legalFormId`

**Response (400 Bad Request):**
```json
{
  "developerMessage": "The request was invalid. This typically will happen due to validation errors which are provided.",
  "httpStatusCode": "400",
  "defaultUserMessage": "Validation errors exist.",
  "userMessageGlobalisationCode": "validation.msg.validation.errors.exist",
  "errors": [
    {
      "developerMessage": "The parameter `legalFormId` is mandatory.",
      "defaultUserMessage": "The parameter `legalFormId` is mandatory.",
      "userMessageGlobalisationCode": "validation.msg.client.legalFormId.cannot.be.blank",
      "parameterName": "legalFormId",
      "args": [{}]
    }
  ]
}
```

---

## Summary of deployed-version behavior

| Capability | Endpoint | Method | Status | Notes |
|---|---|---|---|---|
| Client create | `/api/v1/clients` | POST | 200 OK | Client immediately `Active` |
| Client read | `/api/v1/clients/{id}` | GET | 200 OK | Full profile incl. timeline |
| Client search | `/api/v1/clients` | GET | 200 OK | Paginated, `pageItems` + `totalFilteredRecords` |
| Client update | `/api/v1/clients/{id}` | PUT | 200 OK | `officeId` not updatable; returns `changes` |
| Client accounts | `/api/v1/clients/{id}/accounts` | GET | 200 OK | Savings accounts grouped separately |
| Savings product read | `/api/v1/savingsproducts` | GET | 200 OK | Array of product objects |
| Savings application create | `/api/v1/savingsaccounts` | POST | 200 OK | `savingsId` + `resourceId` returned |
| Savings application read | `/api/v1/savingsaccounts/{id}` | GET | 200 OK | Full account incl. status & summary |

**Approval/activation state:** Savings accounts enter `submitted.and.pending.approval` on creation. `approved: false`, `active: false`. A separate approval/activation flow is required — this blocks automatic account activation (consistent with AGENTS.md: no automatic activation without separate approved contract).

**Next step:** B04 (TOVARYN OpenAPI contracts) can now proceed using these verified endpoint shapes, field names, and status codes.