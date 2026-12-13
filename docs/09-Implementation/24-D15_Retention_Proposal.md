---
id: BOS-IMPL-RETENTION-PROPOSAL-001
title: Retention Proposal for Decision D15
version: 0.2.0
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
an institution's data protection officer (DPO), compliance and security owners
decide.

- **TOVARYN must be usable in any country or region** (product owner direction,
  2026-12-13). The product therefore ships the mechanism and **no worldwide
  period**. Each institution supplies an approved country profile (§5).
- It is not legal advice or a compliance conclusion (see D29). The country rules
  quoted here are examples showing what the design must support.
- It covers retention and purge only. The rest of D15 (classification, residency
  and encryption keys) is not addressed.
- It complies with
  [Data Retention and Archival](../07-Database/09-Data_Retention_and_Archival.md)
  §65: no period may be seeded as a product default.

## 2. What we are asking for

**From product and architecture, once:** approve the split in §3, the record
categories and start events in §4, and the safety rules in §6.

**From each institution, before it deletes anything:** complete and approve a
country profile (§5), and answer the questions in §9.

For synthetic reference use the recommendation is simple: **delete nothing**.

## 3. Who decides what

| Part | Decided by | Same everywhere? |
|---|---|---|
| Record categories and the event that starts the clock | TOVARYN | Yes |
| Safety rules: holds, no deletion without approval, evidence of deletion | TOVARYN | Yes |
| Length of each period, and any duty to delete | The institution, from its country's law | **No** |
| Extra time beyond the legal minimum, and the reason | The institution | **No** |

### Why one number cannot work

Rules read from the published texts on 2026-12-13:

| Rule | Nigeria | United Kingdom | United States |
|---|---|---|---|
| Customer identity records | At least 5 years after the relationship ends | 5 years after the relationship ends | Identifying information: 5 years after the account closes. Verification records: 5 years after the **record is made** |
| Transaction records | At least 5 years after the transaction | 5 years after the relationship ends, with no duty to keep them beyond 10 years; 5 years after an occasional transaction | 5 years; the section states no start event |
| When the period ends | Personal data with no period set by law: within 6 months after its purpose ends. May be stored longer for legal claims or due diligence | Personal data obtained for these rules **must be deleted**, with limited exceptions | No deletion duty in the sections read |

All three say 5 years, yet they differ on **when the clock starts** and on
**whether deletion is compulsory**. A default of "5 years plus 2 to be safe" may
be defensible in one country and unlawful in another. Other countries may differ
again; none should be assumed to match these.

## 4. Record categories and start events (global)

This table contains no durations on purpose. "Relationship ends" means the
customer's last account or relationship with the institution has closed, as
recorded by the CBA.

| Category | TOVARYN records | Clock starts when | Profile must state |
|---|---|---|---|
| Customer-linked requests and decisions | `operational_request`, `workflow_*`, `operation`, `external_link` | The relationship ends | Period |
| Customer-linked audit events | `audit_event` | The relationship ends | Period, not shorter than the records they explain |
| Other audit events | `audit_event` (administration, policy, staff access) | The event is recorded | Period |
| Cases | `case_record`, `case_comment`, `case_evidence` | The case closes, or the relationship ends if later | Period |
| Requests that never created a customer | Rejected or abandoned onboarding | The final decision | Period, and whether it changes if identity checks were done |
| Notification content and address | `notification_request` | The final delivery status | Period; linked-request period where the message is evidence |
| Notification delivery history | `notification_delivery`, `notification_receipt` | The final delivery status | Period, without the recipient address |
| Duplicate-request keys | `idempotency_record` | The final outcome; **never** starts while the outcome is `UNKNOWN` | Operational (§4.1) |
| Internal event queues | `outbox_event`, `processed_event` | Successful processing; failed events wait until resolved | Operational (§4.1) |
| Staff identity | `staff_user` | No retained record names the person | Nothing. Disable leavers; do not delete them earlier |
| Retention evidence | `retention_policy_version`, `retention_hold`, future `retention_run` | The last record they governed is deleted | Period |
| Technical logs | Container and proxy logs | The entry is written | Operational (§4.1) |
| Backups | Encrypted database dumps | The backup is taken | Operational (§4.1) |

A country may start a clock from a different event, as the United States does for
verification records. A profile must be able to override the start event, not only
the length.

Customer, account and transaction master records stay in the CBA and follow the
institution's CBA policy, not this table.

### 4.1 Operational starting points

These depend mostly on how the system runs. They are suggestions by engineering
judgement to start the discussion. They are not defaults, and local law can still
change them.

| Category | Suggested starting point | Constraint |
|---|---|---|
| Duplicate-request keys | 90 days | Longer than any client's retry window |
| Internal event queues | 90 days | Payloads can refer to customers |
| Technical logs | 90 days; security events 1 year | Must not contain customer data |
| Backups | 35 days | The longest deleted data would survive in a copy |

## 5. Country profile

One profile per licensed entity and country. Every field is required for each
category; a blank means "not approved", so nothing in that category is deleted.

| Field | Meaning |
|---|---|
| Country and licensed entity | Where the rules apply, using an ISO 3166 country code |
| Category and start event | From §4, or a stated override |
| Legal minimum | Shortest period allowed, with law and section |
| Legal maximum or duty to delete | Longest period allowed, or "none found", with law and section |
| Chosen period | Not below the minimum or above the maximum |
| Reason for any extra time | Required when the chosen period exceeds the minimum |
| Authority response time | How quickly records, including archived ones, must be produced |
| Approver, date, review date | Named people at the institution; review when the law changes |

### 5.1 Worked example: Nigeria

An **unapproved example** of a completed profile, kept because its sources were
read in detail. It is not a default and does not say the first institution will
be Nigerian.

| Category | Example period | Legal minimum | Reason for the rest |
|---|---|---|---|
| Customer-linked requests, decisions and audit events | 7 years after the relationship ends | 5 years | 2 years by judgement for late claims and investigations; needs GAID art. 49(4) approval |
| Other audit events | 10 years from recording | None found | Judgement |
| Cases | 7 years from the §4 start event | 5 years where they hold customer records | As first row |
| Never became a customer | 5 years if identity checks were done; otherwise 6 months | Unclear | Cautious reading; compliance must decide |
| Notification content and address | 6 months | None; GAID art. 49(3) sets a maximum | None |
| Notification delivery history | 2 years, without the address | None found | Judgement, for disputes about notice; needs approval |

Sources and cautions:

- Money Laundering (Prevention and Prohibition) Act 2022, s. 8(1) for the two
  5-year rules. Under s. 19(1)(b), destroying a required record is an offence.
- CBN AML/CFT/CPF Regulations 2022, regs. 35 and 36. The copy read is a poor scan
  and must be checked against an official one. It appears to require production
  of records within 48 hours; **confirm the figure**.
- NDP Act General Application and Implementation Directive (GAID) 2025, art. 49.
- Later amendments were not searched for.

## 6. Safety rules (global)

1. **No approved profile, no deletion.** There is no fallback country or period.
2. **A legal hold always wins**, over every period and every duty to delete.
3. **Unknown means keep.** If TOVARYN cannot establish the start event, it keeps
   the record and reports it.
4. **Conflicts stop deletion.** If the rules that apply set a minimum longer than
   a maximum, nothing is deleted and compliance decides.
5. **Duties to delete are visible.** Records past a legal maximum are reported as
   overdue, because keeping them can also be a breach.
6. **Every profile change is versioned and audited**, and each deletion records
   the version it used.

## 7. Institutions in more than one country

**Recommended: one tenant per licensed entity and country.** The existing policy
is already held per tenant, so each tenant would carry one country's rules. It
also keeps data residency separate. This affects D01 and D04 and needs their
owners' agreement.

If one tenant must serve several countries, the current design is not enough.
Nothing in TOVARYN records a country today, and each tenant has only one policy
per category. Each customer record would need a country, and the policy would need
one too. Applying the longest minimum everywhere is **not** a safe shortcut,
because it can break another country's duty to delete.

## 8. What must be fixed before any deletion is switched on

### 8.1 The clock does not know when a relationship ended

The policy mechanism counts days from `recorded_at`. Customer-record rules in all
three countries read count some records from the end of the relationship or
account. A fixed period could delete the onboarding evidence of someone who is
still a customer. **This is a blocking gap.**

- **A (recommended first step):** exclude customer-linked events from deletion,
  and delete only other audit events.
- **B (needed later, and needed to meet duties to delete):** obtain the
  relationship end date from the CBA and count from it. How the CBA reports
  closure, re-opening and multiple accounts must be proved by contract probe
  first; no semantics are assumed here.

### 8.2 The policy record cannot hold a country profile

`retention_policy` stores two lengths in days and an on/off flag. It has no
country, start event, legal source, maximum, reason or approver. Those fields need
a reviewed schema change. Until then a profile is a signed document. Lengths in
days also need a rounding rule that never falls short of a minimum set in years.

### 8.3 Only audit events have a mechanism today

Policy rows accept other categories, but only `audit_event` is counted by the
status command. Every other category needs its own design, including the order of
deletion, because the tables reference each other. For example, delivery history
points at its notification. If content expires first, its address and content
would be blanked and the row kept until the delivery history expires.

### 8.4 Backups are pruned by count, not age

`scripts/backup.sh` keeps the latest 30 runs. That equals 30 days only if it runs
exactly once a day. An age limit needs age-based pruning that always keeps a
minimum number of good backups.

### 8.5 Restores bring deleted data back

After restoring a backup, deletions made since it was taken must be applied again
before the system returns to use. Evidence of those deletions must therefore be
kept outside the restored database.

### 8.6 Expired duplicate-request keys

Today an expired key is refused, never reused. Deleting the row would let the same
key be accepted as new. Keys for `UNKNOWN` outcomes must never be removed.

### 8.7 Existing blockers

[ADR-0013](../../adr/ADR-0013-audit-retention-deletion-boundary.md) is still
Proposed, and the [B12.2b design](23-Audit_Retention_Deletion_Design.md) needs the
database role separation it describes.

## 9. Questions for each institution

1. Which countries and licence types apply, and is each a separate legal entity?
2. For each category: what is the legal minimum, what starts it, and is there a
   maximum or duty to delete?
3. Has a regulator required longer than the general law?
4. Which rules apply to rejected or abandoned applications?
5. What is the approved reason for any period beyond the minimum?
6. Must deletion reach backups, exports and replicas, or is expiry enough?
7. Who may place and release a legal hold, and who approves each deletion run?
8. How must customers be told about these periods?
9. Who watches for changes in the law, and how often is the profile reviewed?

## 10. Decision record

Blank means not approved.

**Product model (§3, §4, §6, §7), decided once**

| Role | Name | Decision (approve / change / reject) | Date | Evidence |
|---|---|---|---|---|
| Product owner | | | | |
| Architecture | | | | |

**Country profile, repeated for each entity and country**

| Role | Name | Country and entity | Decision | Date | Evidence |
|---|---|---|---|---|---|
| DPO | | | | | |
| Compliance / Legal | | | | | |
| Security | | | | | |
| Operations (business owner) | | | | | |

## 11. After approval

1. Record the decision and evidence against D15 in the
   [decision register](20-Full_Build_Decision_Register.md).
2. Decide ADR-0013, and choose option A or B in §8.1.
3. Design the profile fields in §8.2.
4. Build B12.2b, disabled by default, under issue #34.
5. Test on synthetic data with at least two contrasting profiles, review a dry
   run, then enable one tenant under change control.

## 12. Sources

- Nigeria:
  [Act](https://lawpadi.com/wp-content/uploads/2023/03/Money-Laundering-Prevention-and-Prohibition-Act-2022.pdf),
  [CBN Regulations](https://sponsorships.standardbank.com/static_file/Nigeria/nigeriabank/Personal/Products/Ways%20To%20Bank/Self%20service%20banking/Agency%20Banking/AML%20CIRCULAR%20AND%20REGULATIONS%20MERGED%202022---.pdf)
  (a bank-hosted copy),
  [GAID 2025](https://ndpc.gov.ng/wp-content/uploads/2025/07/NDP-ACT-GAID-2025-MARCH-20TH.pdf).
- United Kingdom:
  [Money Laundering Regulations 2017, reg. 40](https://www.legislation.gov.uk/uksi/2017/692/regulation/40).
  The page lists pending changes that were not checked.
- United States:
  [31 CFR 1010.430](https://www.law.cornell.edu/cfr/text/31/1010.430) and
  [31 CFR 1020.220](https://www.law.cornell.edu/cfr/text/31/1020.220).
- The European Union and Australia were attempted, but their official texts could
  not be opened, so nothing is claimed about them.
