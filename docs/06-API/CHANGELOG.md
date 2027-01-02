# TOVARYN API Changelog

## mvp-read-and-status 0.24.0-draft — 2027-01-02

CRM, step 3: contacts, planned contacts and the timeline (issue #225).

Added:

- `GET` and `POST .../customers/{customerId}/contacts`, `POST .../crm-contacts/{contactId}/withdraw`.
- `POST .../customers/{customerId}/planned-contacts`, `GET .../planned-contacts`, and `POST`
  `.../planned-contacts/{plannedContactId}/change` and `/finish`.
- `GET .../customers/{customerId}/timeline`.
- `CONTACT_METHOD` on `GET .../crm-codes`.
- Errors `BANKOS_CRM_CONTACT_NOT_FOUND` and `BANKOS_CRM_PLAN_LIMIT`.

## mvp-read-and-status 0.23.0-draft — 2027-01-01

CRM, step 2: who looks after a customer (issue #223).

Added:

- `POST .../customers/{customerId}/relationship/assign` and `GET /portfolio`.
- On `GET .../relationship`: `recorded`, `manager_subject`, `since`, `name` and `name_as_of`.

Changed:

- **A customer's relationship manager can read restricted notes about them,** within their branches.

## mvp-read-and-status 0.22.0-draft — 2027-01-01

CRM, step 1: the customer record and notes (issue #221).

Added:

- `GET /crm-codes`; `GET .../customers/{customerId}/relationship`; `GET` and `POST .../notes`;
  `POST /crm-notes/{noteId}/open` and `/withdraw`. See `20-Customer_Relationships.md`.
- Permissions `crm.view`, `crm.record`, `crm.assign`, `crm.view_restricted` and
  `crm.all_branches`. **Whoever has the role `staff.all_branches` gains the last one.**
- Errors `BANKOS_CRM_CODE_UNKNOWN`, `_BRANCH_REQUIRED`, `_BRANCH_NOT_ALLOWED`,
  `_CUSTOMER_UNKNOWN`, `_CUSTOMER_UNCHECKED`, `_NOTE_NOT_FOUND` and `_ALREADY_FINAL`.

Changed:

- `GET /customers/{customerId}` records each opening, refused and failed ones too. It answers
  503 when it cannot, and 400 for something that is not a customer number. Its shape is unchanged.

## mvp-read-and-status 0.21.0-draft — 2027-01-01

Cases, step 4: complaints, closing rules and the summary (issue #211).

Added:

- `complaint` when opening a case, required for complaint types; `codes` in `GET /case-types`.
- `GET` and `POST .../cases/{caseId}/contacts`. TOVARYN sends nothing.
- `GET .../case-summary`.
- On a case: `second_person_closes`, `evidence_required`, `acknowledgement_required`,
  `resolved_by_subject` and `reopen_count`; on a single case also `closure_blockers` and `complaint`.
- `no_answer_reason` when closing, and `resolution_category` when resolving, for complaints only.
- Comment purpose `NO_ANSWER`; `SENT_BACK` and `REOPENED` are now used.
- Errors `BANKOS_CASE_CLOSE_BLOCKED` and `BANKOS_CASE_SECOND_PERSON`.

Changed:

- **Breaking, to a draft contract:** reopening, and sending a resolved case back, need a `reason`.
- **An open required task now blocks closing,** on every case. Types can ask for more.

## mvp-read-and-status 0.20.0-draft — 2027-01-01

Cases, step 3: deadlines, tasks, linked records and the history (issue #209).

Added:

- `POST .../cases/{caseId}/deadline`, behind the new permission `case.deadline` (managers).
- `GET` and `POST .../tasks`, and `POST .../tasks/{taskId}/finish`.
- `GET` and `POST .../links`, and `POST .../links/{linkId}/remove`.
- `GET .../timeline`: everything that happened to a case, newest first.
- `POST .../case-search`: cases linked to an account or transaction reference. It takes no key.
- `first_due_at`, `paused_at` and `completed_late` on a case; `due_hours` on a case type.
- Deadline states `WARNING` and `PAUSED`, also in the dashboard counts.
- Comment purposes `DEADLINE_MOVED` and `RESOLVED`. Resolving now also keeps its note as a comment.
- Errors `BANKOS_CASE_DEADLINE_FIXED`, `BANKOS_CASE_TASK_NOT_FOUND` and `BANKOS_CASE_LINK_NOT_FOUND`.

Changed:

- `sla_due_at` is refused when the case type sets its own deadline.
- `late` leaves out cases whose deadline is paused.

Fixed:

- Opening a case with `request_id` could take a request away from another case, or link one from
  a branch the caller cannot see. It now answers `409` or `404`.

## mvp-read-and-status 0.19.0-draft — 2027-01-01

Cases, step 2: teams, taking a case, priority, escalation and list filters (issue #207).

Added:

- `GET .../teams`, behind `case.view`. Empty until an institution loads its teams.
- `POST .../cases/{caseId}/take`, behind the new permission `case.take`, and `.../priority` and
  `.../escalate`, behind `case.update`.
- List filters `team_id`, `unassigned`, `priority`, `kind`, `late`, `escalated`, `opened_from`
  and `opened_to`, and `order=deadline`.
- `team_id` and `escalated_at` on a case.
- Errors `BANKOS_CASE_ALREADY_TAKEN` and `BANKOS_CASE_NOT_YOUR_TEAM`.

Changed:

- Assigning takes either `assignee_subject` or `team_id`. Existing requests work as before.
- Current members of a restricted case's team can see it.
- Moving a case to another branch also clears its team.

## mvp-read-and-status 0.18.0-draft — 2026-12-31

Cases, step 1: who can see a case (issue #205). Nothing changes for an institution until its
branches or case types are loaded, apart from the added fields and the event.

Added:

- `GET .../case-types` and `GET .../branches`, behind `case.view`.
- `POST .../cases/{caseId}/branch`, behind `case.assign`.
- `branch_code` when opening a case and as a list filter.
- `kind`, `restricted` and `branch_code` on a case; `purpose` on a comment.
- Permissions `case.view_restricted` and `case.all_branches`, and the role `staff.all_branches`.
- Event `case.status.changed` v0.1.

Changed:

- A case the caller cannot see answers `404` everywhere, and gives no access to its documents.
- Opening a case, or changing one, returns a short receipt instead of the case when the
  caller cannot see it.

## mvp-read-and-status 0.17.0-draft — 2026-12-31

Documents, step 3 (issue #195). Off unless `TOVARYN_DOCUMENTS=on`.

Added:

- Under `/api/v1/tenants/{tenantId}/documents`: list, read one, download a file, add a
  version, verify, reject, link and remove a link. See `19-Documents.md`.
- Permissions `document.view_restricted` and `document.link`.
- `document_version_id` when adding case evidence, instead of `document_reference`.
- `document_id` and `document_version_id` on case evidence; null for a typed reference.

Changed:

- `document_reference` is no longer required when adding case evidence, because
  `document_version_id` can take its place. Existing requests work as before.

## mvp-read-and-status 0.16.0-draft — 2026-12-30

Documents, step 1 (issue #191). Off unless `TOVARYN_DOCUMENTS=on`.

Added:

- `GET /api/v1/tenants/{tenantId}/document-types`, behind `document.view`.
- `POST /api/v1/tenants/{tenantId}/documents` and
  `PUT .../documents/{documentId}/versions/{versionId}/content`, behind
  `document.upload`. See `19-Documents.md`.

Changed:

- Any request body over its limit now answers `413 BANKOS_PAYLOAD_TOO_LARGE`. It
  used to answer `500`.

## mvp-read-and-status 0.15.0-draft — 2026-12-30

Forms choose from lists instead of asking for codes (issue #185).

Added:

- `GET /api/v1/offices` and `GET /api/v1/legal-forms`: read from the core banking
  system through the adapter, behind `customer.read`.
- `GET /api/v1/tenants/{tenantId}/request-reasons?request_type=`: the
  institution's own reasons, behind `request.view`. Empty when it keeps none.
- `phone_masked` on `GET /api/v1/customers/{customerId}`: the current number,
  masked inside the adapter; null when none is recorded.

Changed:

- Creating a request with a `reason_code` that is not on the institution's active
  list answers `400` with detail `unknown_reason`. An institution without a list
  for that request type is unaffected.

## mvp-read-and-status 0.14.0-draft — 2026-12-30

Added `GET /api/v1/tenants/{tenantId}/notifications` (issue #183): newest first,
paged, filtered by `status` or `business_reference_id`, behind
`notification.view`. Same body as the single read, so the address stays masked
and the variable values and message text are never returned.

## mvp-read-and-status 0.13.0-draft — 2026-12-30

Staff can settle a change the core banking system never confirmed (issue #181).

Added:

- The contract for `POST /api/v1/operations/{operationId}/enquire` and
  `/resolve`. Both were served since B17 but never declared.
- `maker_subject`, `initiated_by_subject`, `resolution` and `enquiries` on
  `GET /api/v1/operations/{operationId}`. The first two may not settle it.
- `settled_by_staff` on `GET /api/v1/operational-requests/{requestId}`: true when
  a colleague recorded the outcome, so it is never shown as confirmed by the core.

## mvp-read-and-status 0.12.0-draft — 2026-12-30

Staff can see why a request was made, and are offered only what they may do
(issue #179).

Added:

- `GET /api/v1/me`: the caller's subject, institution, display name and
  permissions. For display only; every route still authorizes the caller.
- `GET /api/v1/tenants/{tenantId}/staff`: active staff (subject and name),
  behind the new `staff.view` permission. All provisional roles hold it.
- `reason_code` and `assignee_subject` on
  `GET /api/v1/operational-requests/{requestId}`. `reason_code` is null when it
  was never recorded.
- `customer_reference` filter on `GET /api/v1/tenants/{tenantId}/cases`.

Changed:

- Assigning a request or a case to someone without an active staff record in the
  institution answers `400` with detail `unknown_staff` on `assignee_subject`.
  Previously any text was accepted.

## mvp-read-and-status 0.11.0-draft — 2026-12-30

The request list carries enough to tell requests apart, and can be narrowed to
one customer or to unconfirmed outcomes (issue #171).

Added to `GET /api/v1/tenants/{tenantId}/operational-requests`:

- `maker` on every item.
- `customer_reference` and `applicant_name`, only for callers who also hold
  `customer.read`, and only for requests in a branch they may open.
- `outcome_status` and `customer_reference` filters. The customer filter needs
  `customer.read` and stays within the caller's branches.

## mvp-read-and-status 0.10.0-draft — 2026-12-30

A checker can now see what they are deciding, and each decision route accepts
only its own request type.

Changed:

- `GET /api/v1/operational-requests/{requestId}` adds `request_type`, `version` and `maker`.
  Callers who also hold `customer.read` get `customer_reference` and `command`, a
  summary of what approval would execute. A new phone number is masked.
- The same route now enforces branch scope: `403 BANKOS_AUTH_PERMISSION_DENIED`
  with detail `out_of_scope_branch` for a request outside the caller's branches.
- The approve, reject, assign and withdraw routes for phone changes, onboarding
  and savings applications answer `404` for a request of another type. Previously
  any of them accepted any type.

## mvp-read-and-status 0.9.1-draft — 2026-12-11

Implemented the four contracted savings product routes (issue #141). They were
declared but not mounted, so they answered 404.

Added:

- `GET /api/v1/savings-products` (optional `officeId`), `GET /api/v1/savings-products/{productId}`,
  `GET /api/v1/savings-products/{productId}/eligibility?clientId=` and
  `GET /api/v1/offices/{officeId}/savings-products`, all protected by `customer.read`.
- `SavingsProduct.source` (source and freshness), now required with `activationPolicy`.
- `400` on all four routes; `404` on the list route for an unknown `officeId`.

Behaviour on the reference core (probed on the deployed build):

- The core has no product status or office restriction: every listed product is
  `isActive: true`, `officeId` is omitted, and an existing office is offered every product.
- Every product is `approval_required`.
- Eligibility is the core's only rule: the client must be active.

## v1.10.4-draft — 2026-11-14

Implemented the request assignment command route (ticket B04a.3, issue #64).

Added:

- `POST /api/v1/phone-change-requests/{requestId}/assign`, protected by `request.assign`
  permission and restricted to tenant and branch scope.
- Required `assignee_subject` (1-200 chars, non-blank), `expected_version` (non-negative integer)
  and `Idempotency-Key` header with operation `request.assign`.
- Atomic persistence coupling state update, `request.assigned` audit event,
  `workflow.instance.assigned` outbox event, and idempotency completion record in one transaction.
- `200` receipt with `request_id`, `status: PENDING_APPROVAL`, `request_version`,
  `assignee_subject`, and `correlation_id`; same-key replay returns the same receipt without
  a second effect.
- OpenAPI specification schemas `PhoneChangeAssignment` and `PhoneChangeAssignmentReceipt`.

Not included:

- Approval, rejection, and request-creation routes.
- Operation creation or CBA execution (approval needs B15).

## v1.10.3-draft — 2026-10-22

Implemented the reviewed maker withdrawal command (ticket B04a.2). The contract
and schemas are unchanged.

Added:

- `POST /api/v1/phone-change-requests/{requestId}/withdraw`, authenticated
  without a static permission and restricted by the domain rule to the maker of
  a `PENDING_APPROVAL` request.
- Required `expected_version` and `Idempotency-Key`, with the fingerprint bound to
  tenant, request, version and normalized reason.
- One transaction for the state change, `request.withdrawn` audit event,
  `workflow.instance.withdrawn` outbox event and completed idempotency record.
- `200` receipt with `request_id`, `status: CANCELLED`, `request_version` and
  `correlation_id`; same-key replay returns the same terminal receipt without a
  second effect.

Not included:

- Approval, rejection and request-creation routes.
- Operation creation, CBA calls or notification triggers.
- An idempotency retention duration (**D11/D15**).
- A `202` response for an in-progress duplicate; this route uses `409` because
  the withdrawal contract defines no `202` response.

## v1.10.2-draft — 2026-10-22

Implemented the read-only half of the B04a request contract (ticket B04a.1).
The contract and schemas are unchanged.

Added:

- `GET /api/v1/operational-requests/{requestId}` with `request.view`; the
  authenticated principal's tenant scopes the read, and the response contains
  only the `OperationalRequest` projection plus the latest operation reference.
- `GET /api/v1/tenants/{tenantId}/operational-requests` with `request.view`;
  filters by workflow status, request type and assignee, with limit 1–100
  (default 25) and an opaque oldest-first cursor.

Not included:

- Approval, rejection, withdrawal and request-creation routes.
- Operation creation or lifecycle (B15).
- Notification triggers or recipients (**D16**).
- A `version` field on the detail response; the merged detail schema has none.
  Queue items carry `version` for command clients.

## v1.10.1-draft — 2026-10-22

Removed CBA vendor names from the neutral OpenAPI descriptions (issue #6). The
phone-change create and approval descriptions now say "core banking application"
/ "core-banking write". Behaviour and schemas are unchanged.

## v1.10.0-draft — 2026-10-22

Added the CBA-independent request/approval contract (ticket B04a). This is a
contract and permission change, not a route implementation.

Added:

- `POST /api/v1/phone-change-requests/{requestId}/reject`, with a required
  decision note and `expected_version`; it returns `200 REJECTED` and creates no
  operation.
- `GET /api/v1/tenants/{tenantId}/operational-requests`, a read-only queue with
  workflow-status, request-type and assignee filters, a bounded `limit` and an
  opaque cursor.
- `expected_version` on approval and withdrawal bodies, plus `request_version`
  on approval, rejection and withdrawal receipts.
- `request.assign` in the permission catalog and the provisional
  `staff.operations_manager` role.
- `x-required-permission` on the request/phone-change operations. Withdrawal
  declares `null` because it is maker/object controlled.

Changed:

- Request assignment now requires `request.assign`, not `case.assign`. A
  principal with only `case.assign` can no longer assign an operational request.
- Withdrawal now requires a request body carrying `expected_version`.

Not included:

- Any request, approval, rejection or queue route.
- Operation lifecycle, CBA execution or `UNKNOWN` investigation (B15/B17).
- Notification triggers or recipient/consent policy (**D16**).
- B04b onboarding/savings field specifics.

## v1.9.0-draft — 2026-10-21

Added audit and outbox emission to the durable request workflow transitions
(ticket B13c), documented in `14-Request_Workflow_State_Machine.md` §10.

Added:

- One append-only audit event and one transactional outbox event for each
  successful `assign`, `approve`, `reject` and `withdraw`, written in the same
  transaction as the compare-and-swap state change.
- Audit actions `request.assigned`, `request.approved`, `request.rejected` and
  `request.withdrawn`; event types `workflow.instance.assigned`,
  `workflow.instance.approved`, `workflow.instance.rejected` and
  `workflow.instance.withdrawn`.
- Optional `correlationId` on workflow commands; the store falls back to the
  request id.

Behaviour:

- If the audit or outbox insert fails, the transition rolls back.
- Concurrent decisions produce exactly one state transition and one evidence
  pair.
- The outbox payload contains only `request_id`, `status`, `version` and
  `outcome_status`; it never carries the decision note, phone values or recipient
  data.
- Assignment is audited without changing the workflow status.

Not included: the HTTP request/approval command path, operation lifecycle or
notification triggers. B27b.2 still needs the operation lifecycle and **D16**
recipient/consent policy.

## v1.8.0-draft — 2026-10-21

Added the B28a read-only notification worker status snapshot, documented in
`18-Notifications.md` §8.2.

Added:

- `npm run notification-worker:status` — a read-only backlog/failure snapshot for
  `notification.request.created`.
- Human-readable and `--json` output.
- Optional thresholds for pending count, oldest pending age, stale `SENDING` and
  recent failures; a breach exits `1`, while usage/configuration/query failures
  exit `2`.
- `NOTIFICATION_STATUS_STALE_SENDING_SECONDS` and
  `NOTIFICATION_STATUS_RECENT_HOURS` operating defaults.

Behaviour:

- The snapshot runs in a `REPEATABLE READ READ ONLY` transaction and writes
  nothing.
- Counts cover outbox status, notification status, retrying, stale `SENDING`,
  recent delivery/receipt failures and failed outbox rows.
- No recipient, variables, template body, error message or connection string is
  selected.
- The command is not a metrics endpoint, dashboard, alert router or worker
  liveness signal.

Not included: full B28. Unknown-outcome, auth-denial and Fineract health metrics
remain blocked on B17/B26 and a CBA health source.

## v1.7.0-draft — 2026-10-21

Added the deployable notification worker process (ticket B27b.1), documented in
`18-Notifications.md` §8.1.

Added:

- `npm run dev:notification-worker` and `npm run start:notification-worker` —
  a separate process that drains only `notification.request.created` through the
  B27a dispatcher.
- Strict worker configuration (`DATABASE_URL` plus bounded poll, batch, lease,
  attempt, backoff, stale-`SENDING` and pool settings). Invalid values refuse to
  start.
- Non-overlapping ticks, graceful `SIGINT`/`SIGTERM` shutdown and an optional
  one-shot smoke mode.
- Structured batch/failure/shutdown logs that omit the error message and all
  contact data.

Behaviour:

- A failed batch is logged by error name and bounded driver code, and the next
  tick is still scheduled. The outbox attempt accounting remains the retry bound.
- Shutdown stops scheduling, lets the in-flight batch record its outcome, then
  closes the pool.
- An unrelated business event remains `PENDING`; the notification worker does not
  claim it.
- At-least-once remains the guarantee; exactly-once provider calls are not
  claimed.

Not included: business-event triggers and known-vs-provisional trigger timing
(B27b.2). They remain blocked on request/operation event producers, a governed
recipient/consent model (**D16**) and the operation lifecycle (B15).

## v1.6.0-draft — 2026-10-21

Added the notification core (ticket B27a), documented in `18-Notifications.md`
and implemented in `apps/api/src/http/notification-routes.ts`.

Added:

- `POST /api/v1/tenants/{tenantId}/notifications` — submit a governed
  notification intent; requires `notification.send` and `Idempotency-Key`.
- `GET /api/v1/tenants/{tenantId}/notifications/{notificationId}` — read the
  notification, its immutable delivery attempts and latest receipt; requires
  `notification.view`.

Behaviour:

- The only enabled channel is the deterministic email sandbox. Recipients must be
  synthetic addresses under `example.test`; a non-sandbox address is refused
  before any write. Production channels and consent remain **D16**.
- A `PROVISIONAL` (PENDING/UNKNOWN) outcome must target `STAFF`; it cannot contact
  a customer. Definitive customer wording is only for `KNOWN` outcomes.
- A request pins its published template version. Five reference templates are
  seeded; runtime template administration is deferred.
- `PROVIDER_ACCEPTED` is not `DELIVERED`. Delivery attempts and receipts are
  separate append-only rows, so BANKOS-NOT-171 is structural.
- Retries are bounded by the outbox publisher; permanent failures are terminal.
- The notification, its `notification.request.created` outbox event and its audit
  event commit in one transaction. Neither the event nor the audit contains the
  recipient or the variable values.
- The API returns `recipient_masked` only. It never returns the raw recipient,
  variables, rendered subject or body.
- New capabilities `notification.send` and `notification.view` with provisional
  role grants, subject to institutional review.
- OpenAPI `0.7.0-draft` with the notification paths, enums, request and read
  schemas; a contract test ties the enums to the domain and asserts that contact
  fields are absent.
- The outbox publisher gains an optional `eventTypes` allowlist so the
  notification dispatcher does not claim unrelated events.


## v1.5.0-draft — 2026-10-20

Added internal case comments and append-only evidence references (ticket B25b),
documented in `17-Case_Annotations.md` and implemented in
`apps/api/src/http/case-routes.ts`.

Added:

- `GET /api/v1/tenants/{tenantId}/cases/{caseId}/comments` — oldest-first,
  keyset-paginated internal comments; requires `case.view`.
- `POST /api/v1/tenants/{tenantId}/cases/{caseId}/comments` — add an internal
  comment; requires `case.comment` and `Idempotency-Key`.
- `GET /api/v1/tenants/{tenantId}/cases/{caseId}/evidence` — oldest-first,
  keyset-paginated governed evidence references; requires `case.view`.
- `POST /api/v1/tenants/{tenantId}/cases/{caseId}/evidence` — attach a reference
  to the Enterprise Document platform; requires `case.evidence` and
  `Idempotency-Key`.

Behaviour:

- Comments are internal only (`visibility = INTERNAL`). Customer-facing
  communication remains B27 (BANKOS-CASE-161).
- Evidence stores an opaque `document_reference`, a title and an optional note.
  TOVARYN stores no document bytes and claims no verification. The same document
  cannot be attached twice (`BANKOS_CASE_EVIDENCE_DUPLICATE`).
- Both tables are append-only at the database. There is no edit or delete
  operation in B25b.
- A `CLOSED` case refuses both additions with `BANKOS_INVALID_STATE`; reopening is
  the audited path.
- Both additions are idempotent, audited in the same transaction, and scoped to
  tenant + authenticated client.
- New capabilities `case.comment` and `case.evidence` (provisional role grants,
  subject to institutional review).
- OpenAPI `0.6.0-draft` with `CaseComment`, `CaseEvidence` and their page and
  create schemas; a contract test ties the visibility vocabulary and page bounds
  to the domain.

## v1.4.0-draft — 2026-10-19

Added the minimal case lifecycle (ticket B25a), documented in
`16-Case_Management.md` and implemented in `apps/api/src/http/case-routes.ts`.

Added:

- `POST /api/v1/tenants/{tenantId}/cases` — open a case in `NEW`, optionally
  linking an existing operational request and supplying an institutional SLA due
  time.
- `GET /api/v1/tenants/{tenantId}/cases` — tenant-scoped, newest-first keyset
  list filtered by `status`, `case_type` and `assignee_subject`, with the
  effective filters echoed in `page`.
- `GET /api/v1/tenants/{tenantId}/cases/{caseId}`.
- `POST /api/v1/tenants/{tenantId}/cases/{caseId}/assign` — assign or reassign.
- `POST /api/v1/tenants/{tenantId}/cases/{caseId}/status` — move through the
  fixed lifecycle graph; resolving requires a note.
- `POST /api/v1/tenants/{tenantId}/cases/{caseId}/close` and `/reopen`.

Behaviour:

- The MVP status vocabulary is closed (`NEW`, `ASSIGNED`, `IN_PROGRESS`,
  `PENDING_EXTERNAL_INPUT`, `RESOLVED`, `CLOSED`). `PENDING_APPROVAL` awaits the
  workflow-linked closure feature.
- All mutations require `Idempotency-Key`. A replay returns the case without
  re-applying the command and is `200`; a changed payload conflicts. The scope is
  the authenticated OIDC client (`azp`), falling back to the subject when absent.
- All mutations require `expected_version`; stale writers get
  `BANKOS_RESOURCE_VERSION_CONFLICT`.
- Every mutation writes its audit event in the same transaction.
- New capability `case.update` gates non-close transitions (provisional role
  grants, subject to institutional review).
- OpenAPI `0.5.0-draft` with `Case`, `CasePage`, the command bodies, the
  `CaseStatus`/`CasePriority`/`CaseSlaState` vocabularies and the seven paths.

Closing a case is a TOVARYN state change only: it cannot alter a CBA operation's
status or outcome, including `UNKNOWN`.

## v1.3.1-draft — 2026-10-19

Recorded the two reviewed audit decisions and made the second one visible
(ticket B12.1).

- The audit query response now echoes the effective query context in `page`:
  `limit`, `occurred_from`, `occurred_to` and `filters`. `docs/06-API/04` §50
  returns `200` with an empty `data` array, so without the window a caller could
  read "nothing in the last 30 days" as "nothing ever"; §54 permits the metadata
  and §55 justifies the filter echo for report-like evidence.
- Bounds unchanged and now recorded as reviewed operational values: `limit`
  default 50 / max 200; half-open window with a 30-day default / 90-day maximum.
- Audit retention recorded as an open institutional decision (decision register
  D15; retention standard §65 forbids inventing a period), not a value chosen
  here. Mechanism tracked as B12.2.
- OpenAPI `0.4.1-draft`.

## v1.3.0-draft — 2026-10-19

Added the authorized audit query (ticket B12), documented in
`15-Audit_Event_Query.md` and implemented in
`apps/api/src/http/audit-routes.ts`.

Added:

- `GET /api/v1/tenants/{tenantId}/audit-events` — tenant-scoped search of
  append-only evidence, requiring `audit.view`. The tenant in the path must be
  the caller's, unless the caller holds `platform.cross_tenant`.
- Filters: `action`, `actor_id`, `resource_type`, `resource_id`, `outcome`,
  `correlation_id`. Unknown or repeated parameters are rejected.
- Bounded query: `limit` 1–200 (default 50), half-open `[occurred_from,
  occurred_to)` with a 30-day default and a 90-day maximum, and an opaque keyset
  cursor. These are provisional operational values, not a retention policy.
- Self-audit: every successful read writes `audit.queried` before responding. If
  that write fails, the request fails rather than returning untraced evidence.
- OpenAPI `0.4.0-draft` with `AuditEvent`/`AuditEventPage` and a drift guard that
  ties the audit enums to the domain module.

No change to any existing endpoint. The route is mounted only when `createApp`
receives a verifier and an audit store; production wiring waits for B08b.

## v1.2.1-draft — 2026-10-19

Resolved the idempotency key-scope open item recorded in v1.2.0
(`05-Idempotency.md` §46.6). Reviewed decision:

- `scope` carries the **OIDC `client_id` claim** (or `azp`), i.e. the authenticated
  client application. `Principal` gains a `clientId` field when claim mapping is
  wired; the local development verifier supplies a synthetic client id so endpoint
  work is not blocked.
- The partner-programme identifier alternative was rejected as needing institution
  policy that does not exist yet; the principal `kind` alternative was rejected as
  too coarse, because two partner applications in one tenant would collide on a key
  (§39).

No contract change: the header was already declared and the store already takes the
scope as an input.

## v1.2.0-draft — 2026-10-19

Implementation notes for API idempotency (ticket B14a), recorded in
`05-Idempotency.md` §46.

Added:

- §46 Implementation Notes: the record lifecycle (`IN_PROGRESS` / `COMPLETED` /
  `UNKNOWN`), and why §14's failure kinds live in the operation and error model
  rather than in the idempotency record.
- §46.3: an expired key is refused with `BANKOS_IDEMPOTENCY_RECORD_EXPIRED` and is
  **never** silently re-claimed, because the record may describe a settled effect.
- §46.5: the request fingerprint is over the payload only, with canonicalization
  that refuses anything it cannot represent unambiguously, so two different
  payloads cannot collide into a false replay.
- §46.6: **open item** — the key scope needs a client/application identity that
  `Principal` does not yet carry.

No change to the OpenAPI: the `Idempotency-Key` header was already declared
(required, 8–255) on the operations that need it.

## v1.1.0-draft — 2026-10-18

Reviewed pilot decision for the request approval workflow, recorded in
`14-Request_Workflow_State_Machine.md`. MVP OpenAPI bumped to `0.3.0-draft`.

Changed:

- `OperationalRequest.status` is now a closed enum
  (`PENDING_APPROVAL` / `APPROVED` / `REJECTED` / `CANCELLED`) instead of a free
  string. Narrowing a free-form string is a breaking change under OpenAPI
  governance §35; accepted only because the contract is `-draft` and no endpoint
  is implemented.

Added:

- `POST /api/v1/phone-change-requests/{requestId}/withdraw`, with the
  `PhoneChangeWithdrawal` and `PhoneChangeWithdrawalReceipt` schemas, so a maker
  can retract an undecided request (state `CANCELLED`).

## v1.0.0-draft — 2026-09-25

Initial TOVARYN API governance and contract framework established.

### API Foundation

Added:

- API categories
- resource conventions
- HTTP semantics
- money representation
- timestamps
- business dates
- correlation
- collection envelopes
- async patterns
- API lifecycle

### Authentication & Authorization

Added:

- Staff identity
- customer identity
- partner application identity
- service identity
- token validation
- object-level authorization
- tenant isolation
- partner isolation
- administrative API controls
- callback authentication

### Standard Error Model

Added:

- Common error envelope
- stable error codes
- normalized error categories
- validation details
- dependency errors
- timeout semantics
- unknown financial outcomes
- bulk-item error handling
- central error registry concept

### Pagination / Filtering / Sorting

Added:

- Cursor pagination
- page-size limits
- deterministic ordering
- structured filtering
- date ranges
- sorting allowlists
- search separation
- resource expansion
- query complexity controls

### Idempotency

Added:

- `Idempotency-Key`
- request fingerprints
- duplicate handling
- concurrent duplicates
- durable idempotency records
- unknown-outcome preservation
- external-provider idempotency considerations

### Async Operations

Added:

- `202 Accepted` semantics
- operation resources
- operation lifecycle
- progress
- cancellation
- final errors
- unknown outcomes
- bulk processing

### Webhooks

Added:

- Outbound webhooks
- inbound callbacks
- signing
- event and delivery identifiers
- bounded retry
- replay
- partner isolation
- SSRF protection
- delivery history

### Versioning & Deprecation

Added:

- Major API versions
- compatibility policy
- lifecycle states
- deprecation process
- migration guidance
- emergency security exceptions
- API usage telemetry for retirement

### OpenAPI Governance

Added:

- OpenAPI as contract
- common schemas
- operation IDs
- security schemes
- examples
- contract linting
- compatibility checks
- contract testing
- SDK/documentation integration

### Internal API Catalog

Established initial boundaries for:

- Customer
- Case
- Workflow
- Operations
- ECM
- Notification
- Integration Hub
- BaaS
- IAM
- Administration
- Audit
- Risk
- Reconciliation
- Treasury
- Cards
- Digital Channels
- Reporting
- Search
- Scheduler
- Product Factory
- Billing
- Digital Identity
- AI
- Data Platform
- Observability
- Command Center

### Partner API Catalog

Added external API families for:

- Partner platform
- Customers
- Accounts
- Transactions
- Transfers
- Products
- Documents
- Identity verification
- Async operations
- Webhooks
- Usage
- Billing/reporting

---

## Key API Decisions Established

1. Partner APIs are explicitly separated from internal APIs.
2. APIs use versioned contracts.
3. OpenAPI is the authoritative machine-readable HTTP contract.
4. Authentication and authorization are separate.
5. Tenant and partner isolation are server-enforced.
6. Stable machine-readable error codes are required.
7. `202 Accepted` does not mean final success.
8. Financial timeout does not automatically mean failure.
9. Unknown financial outcomes remain explicit.
10. Duplicate-sensitive operations use idempotency.
11. Webhook delivery assumes duplicates can occur.
12. Partner webhook contracts are separate from internal event contracts.
13. Large collections use bounded pagination.
14. Public query capabilities use allowlists rather than raw database query access.
15. Partner contracts receive stricter compatibility controls than internal APIs.

---

## API Layer Status

The `docs/06-API/` documentation layer now contains the required structural documents:

```text id="apichange1"
docs/06-API/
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
└── CHANGELOG.md
```

The API layer is now structurally closed.

---

## Next Documentation Layer

```text id="apichange2"
docs/
└── 07-Database/
    ├── README.md
    ├── 01-Database_Architecture.md
    ├── 02-Data_Ownership_Model.md
    ├── 03-Logical_Data_Model.md
    ├── 04-Naming_Conventions.md
    ├── 05-Primary_Key_and_Identifier_Strategy.md
    ├── 06-Multi_Tenant_Data_Model.md
    ├── 07-Migration_Strategy.md
    ├── 08-Indexing_and_Query_Strategy.md
    ├── 09-Data_Retention_and_Archival.md
    ├── 10-Backup_and_Recovery.md
    ├── 11-Audit_Data_Model.md
    ├── 12-Reference_Data_Model.md
    ├── 13-Data_Classification.md
    ├── 14-Schema_Governance.md
    └── CHANGELOG.md
```
