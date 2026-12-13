---
id: BOS-IMPL-RETENTION-PROPOSAL-001
title: Retention Proposal for Decision D15
version: 0.1.0
status: Draft
owner: Product and Architecture
category: Implementation
parent: TOVARYN Full Build Decision Register
last_updated: 2026-12-13
---

# Retention proposal for decision D15

## 1. Status and how to read this

**This is a proposal for review. No period here is approved, configured or
enforced.** D15 stays Open. TOVARYN deletes nothing and keeps all evidence until
the institution's data protection officer (DPO), compliance and security owners
decide.

- It is not legal advice or a compliance conclusion (see D29).
- It **assumes a Nigerian institution**. D01 (institution and jurisdiction) is
  still open. If the jurisdiction differs, §3 and §4 must be redone.
- It covers retention and purge only. The rest of D15 (classification, residency
  and encryption keys) is not addressed.
- It complies with
  [Data Retention and Archival](../07-Database/09-Data_Retention_and_Archival.md)
  §65: these are not product defaults and must not be seeded.

## 2. What we are asking for

1. Approve, change or reject each period in §4.
2. Answer the questions in §6.
3. Confirm the legal reading in §3 against the official texts.

For synthetic reference use the recommendation is simple: **delete nothing**.

## 3. Legal basis

Read from the published documents on 2026-12-13. The central bank copy is a poor
scan, so its wording must be checked against an official copy. Later amendments
were not searched for.

| Source | What it requires |
|---|---|
| Money Laundering (Prevention and Prohibition) Act 2022, s. 8(1)(a) | Transaction records: at least 5 years after the transaction completes. |
| Same Act, s. 8(1)(b) | Customer identification records, account files and correspondence: at least 5 years after the **business relationship ends**, or after an occasional transaction. |
| CBN AML/CFT/CPF Regulations 2022, reg. 35(1) | Transaction records: at least 5 years after completion, or longer if the CBN requires it, whether or not the relationship continues. |
| Same Regulations, regs. 35(3) and 36(1) | Identification and verification evidence: at least 5 years after the account closes or the relationship ends. |
| Same Regulations, reg. 35(4) | Records must be available to authorities on request. The scan appears to say within 48 hours; **confirm the figure**. |
| NDP Act General Application and Implementation Directive (GAID) 2025, art. 49(3) | Where no law sets a period, storage ends no later than 6 months after the original purpose is accomplished. |
| Same Directive, art. 49(4) | Data may still be stored, with safeguards, to defend a legal claim or for due diligence. |

Two consequences follow:

- The 5-year figures are **minimums**. Deleting early is the more serious risk:
  s. 19 of the Act makes destroying a required record an offence.
- Anything personal kept **beyond** a legal minimum needs a written reason,
  normally art. 49(4). §4 marks where that applies.

Sources:
[the Act](https://lawpadi.com/wp-content/uploads/2023/03/Money-Laundering-Prevention-and-Prohibition-Act-2022.pdf),
[CBN circular and Regulations](https://sponsorships.standardbank.com/static_file/Nigeria/nigeriabank/Personal/Products/Ways%20To%20Bank/Self%20service%20banking/Agency%20Banking/AML%20CIRCULAR%20AND%20REGULATIONS%20MERGED%202022---.pdf)
(a bank-hosted copy),
[GAID 2025](https://ndpc.gov.ng/wp-content/uploads/2025/07/NDP-ACT-GAID-2025-MARCH-20TH.pdf).

## 4. Proposed periods

An active legal hold overrides every row. "Relationship ends" means the customer's
last account or relationship with the institution has closed, as recorded by the
CBA.

| Category | TOVARYN records | Proposed period | Basis |
|---|---|---|---|
| Customer-linked requests and decisions | `operational_request`, `workflow_*`, `operation`, `external_link` | 7 years after the relationship ends | Legal minimum of 5, plus 2 by judgement for late claims and investigations. The extra 2 need an art. 49(4) reason. |
| Customer-linked audit events | `audit_event` | The later of 10 years from recording and 7 years after the relationship ends | Judgement. Evidence should not disappear before the records it explains. |
| Other audit events | `audit_event` (administration, policy, staff access) | 10 years from recording | Judgement; no specific legal source found. |
| Cases | `case_record`, `case_comment`, `case_evidence` | 7 years after closure, or 7 years after the relationship ends if later | As for customer-linked requests. |
| Requests that never created a customer | Rejected or abandoned onboarding | 5 years after the final decision if identity checks were performed; otherwise 6 months | Cautious reading; see question 3. |
| Notification content and address | `notification_request` | 6 months after the final status | Art. 49(3). Longer only where the message is itself evidence, in which case it follows the linked request. |
| Notification delivery history | `notification_delivery`, `notification_receipt` | 2 years, without the recipient address | Judgement, for disputes about whether notice was given. |
| Duplicate-request keys | `idempotency_record` | 90 days after a final outcome; **never** while the outcome is `UNKNOWN` | Judgement. Must exceed the longest period in which a client may retry. |
| Internal event queues | `outbox_event`, `processed_event` | 90 days after successful processing; failed events until resolved | Judgement. Payloads can refer to customers. |
| Staff identity | `staff_user` | As long as any retained record names that person | Needed to show who acted. Disable leavers; do not delete them. |
| Retention evidence | `retention_policy_version`, `retention_hold`, future `retention_run` | 10 years after the last record they governed | Judgement. Proof of deletion must outlive the deletion. |
| Technical logs | Container and proxy logs | 90 days; security events 1 year | Judgement. Logs must not contain customer data. |
| Backups | Encrypted database dumps | 35 days | Judgement. This is the longest deleted data would survive in a copy. |

Customer, account and transaction master records stay in the CBA and follow the
institution's CBA policy, not this table.

### 4.1 Audit setting this would become

Once approved, and only after §5.1 is resolved, the `audit_event` policy would be:

| Field | Value | Meaning |
|---|---|---|
| `active_retention_days` | 730 | 2 years in the main database |
| `archive_retention_days` | 3653 | 10 years **in total**, not 10 more |
| `enabled` | `false` | Until deletion is built and approved |

Archived records must still be retrievable within the CBN's response time.

## 5. What must be fixed before any deletion is switched on

### 5.1 The clock does not know when a relationship ended

The policy mechanism counts days from `recorded_at`. The law counts from the end
of the relationship. A fixed 10 years would delete the onboarding evidence of
someone who has been a customer for 11. **This is a blocking gap.**

Options:

- **A (recommended first step):** exclude customer-linked events from deletion,
  and delete only other audit events.
- **B (needed later):** obtain the relationship end date from the CBA and count
  from it. How the CBA reports closure, re-opening and multiple accounts must be
  proved by contract probe first; no semantics are assumed here.

If TOVARYN cannot establish the end date, it must keep the record.

### 5.2 Only audit events have a mechanism today

Policy rows accept other categories, but only `audit_event` is counted by the
status command. Every other row in §4 needs its own design, including the order
of deletion, because the tables reference each other. For example, delivery
history points at its notification, so after 6 months the address and content
would be blanked and the row kept until the 2-year limit.

### 5.3 Backups are pruned by count, not age

`scripts/backup.sh` keeps the latest 30 runs. That equals 30 days only if it runs
exactly once a day. A 35-day limit needs age-based pruning that always keeps a
minimum number of good backups.

### 5.4 Restores bring deleted data back

After restoring a backup, deletions made since it was taken must be applied again
before the system returns to use. Evidence of those deletions must therefore be
kept outside the restored database.

### 5.5 Expired duplicate-request keys

Today an expired key is refused, never reused. Deleting the row would let the same
key be accepted as new. The period must be longer than any client's retry window,
and keys for `UNKNOWN` outcomes must never be removed.

### 5.6 Existing blockers

[ADR-0013](../../adr/ADR-0013-audit-retention-deletion-boundary.md) is still
Proposed, and the [B12.2b design](23-Audit_Retention_Deletion_Design.md) needs the
database role separation it describes.

## 6. Questions for the reviewers

1. Is Nigeria the only jurisdiction, and does the institution's licence type add
   other record-keeping rules?
2. Has the CBN or another authority required more than 5 years?
3. For rejected or abandoned applications, do the anti-money-laundering record
   rules apply, or the 6-month limit?
4. Is there an approved reason for keeping customer records 2 years beyond the
   legal minimum? If not, use 5.
5. Is 10 years right for audit events, or should they match the customer records?
6. Must deletion reach backups, exports and replicas, or is expiry enough?
7. Who may place and release a legal hold, and who approves each deletion run?
8. How are customers told about these periods, as the GAID expects?

## 7. Decision record

To be completed by the institution. Blank means not approved.

| Role | Name | Decision (approve / change / reject) | Date | Evidence |
|---|---|---|---|---|
| DPO | | | | |
| Compliance / Legal | | | | |
| Security | | | | |
| Operations (business owner) | | | | |

## 8. After approval

1. Record the decision and evidence against D15 in the
   [decision register](20-Full_Build_Decision_Register.md).
2. Decide ADR-0013, and choose option A or B in §5.1.
3. Build B12.2b, disabled by default, under issue #34.
4. Test on synthetic data, review a dry run, then enable one tenant under change
   control.
