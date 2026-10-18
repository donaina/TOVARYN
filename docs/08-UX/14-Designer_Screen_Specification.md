# Tovaryn — End-to-End UI/UX Design Specification & Screen Brief

**Target Audience:** Product Designers, UI/UX Leads, Figma Systems Architects  
**Scope:** Staff Operations Portal, Maker-Checker Workflows, Customer 360, Partner Portal (BaaS), Customer Digital Channels  
**Design Status:** Ready for Wireframing & High-Fidelity Figma Systems Architecture  

---

## 1. Executive Summary & Design Philosophy

### 1.1 What is Tovaryn?
**Tovaryn** is an orchestration, operations, workflow, and intelligence platform built **around** existing Core Banking Applications (CBAs like Apache Fineract, Finacle, or Temenos). 

> **Crucial Rule for Designers:**  
> Tovaryn **does not own the ledger**. The Core Banking system is the authoritative source of truth for accounts, balances, and financial postings. Tovaryn owns **workflows, multi-level maker-checker approvals, operational work queues, customer case management, and audit trails**.

### 1.2 Core UX Principles for Tovaryn
1. **Never Invent Certainty:** In banking, a network timeout does not mean a transaction failed. If a downstream state is unknown, the UI must display `PENDING CONFIRMATION` or `UNKNOWN OUTCOME`, never a false `FAILED` or a blind "Try Again" button.
2. **Operational Velocity Over Fluff:** Staff handle hundreds of tickets and records daily. Do not build slow, decorative, low-density dashboards. Prioritize scannable tables, keyboard shortcuts, clear hierarchy, and immediate situational awareness.
3. **Explicit Accountability (Maker-Checker):** Sensitive actions (onboarding, account opening, profile changes, limit updates) require dual authorization. The creator (Maker) and the approver (Checker) must be different individuals. The interface must always show who initiated, who reviewed, and what before/after diff changed.
4. **Context Preservation:** When an operations officer opens a customer or case from a filtered queue, returning back must preserve active filters, pagination, and sorting.
5. **Truth in Data Freshness:** If financial data displayed is retrieved from a cache or an asynchronous queue, display timestamps (e.g., *"Balance refreshed 2m ago"*).

---

## 2. Global Shell & Navigation Framework

The application shell must accommodate high density, multi-tenant banking environments, and clear environmental separation.

### 2.1 Staff Portal Shell Layout

```text
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ [Logo] Tovaryn  │  [Tenant: Katsu MFB ▾]  │  🔍 Search (Ctrl+K)  │ [🔔 3]  │ [Avatar] Ayoola (Ops) │
├───────────────┬────────────────────────────────────────────────────────────────────────┤
│ 📂 Navigation │ 🧭 Breadcrumb: Customers > Ayoola Aina (CUST-092) > Accounts           │
│ ───────────── │ ────────────────────────────────────────────────────────────────────── │
│ 🏠 Home       │                                                                        │
│ 👥 Customers  │                          MAIN WORKSPACE CANVAS                         │
│ ⚡ Operations │                                                                        │
│ 📁 Cases      │                                                                        │
│ ✅ Approvals  │                                                                        │
│ ⚖️ Reconcile  │                                                                        │
│ 💼 Treasury   │                                                                        │
│ 🛡️ Risk & AML  │                                                                        │
│ 📊 Reports    │                                                                        │
│ ⚙️ Settings   │                                                                        │
└───────────────┴────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Shell Components & States
1. **Tenant / Branch Switcher:** Prominently visible in the top-left bar. Changing tenant forces a clean context reload.
2. **Environment Indicator:** When working in Staging/Sandbox vs Production, show an unambiguous colored badge (`[SANDBOX]` in Amber, `[PRODUCTION]` in Green/Neutral).
3. **Global Omnibar Search (`Ctrl + K` / `Cmd + K`):** Instant search indexing:
   - Customers (by Name, National ID, Phone, Customer ID)
   - Accounts (by Account Number, IBAN)
   - Operational Requests & Approvals (`REQ-xxxx`)
   - Cases & Complaints (`CASE-xxxx`)
   - Transactions & External References
   *Each search result item must display a type badge (e.g., `Customer`, `Transaction`, `Case`).*
4. **Collapsible Sidebar Navigation:**
   - Supports 2 modes: Expanded (with icons & text) and Compact (icons only with hover tooltips).
   - Shows badge counts for items requiring urgent attention (e.g., `Approvals (5)`, `Cases SLA Risk (2)`).

---

## 3. Design System Foundations (Figma Tokens)

### 3.1 Color Palette & Semantic Tokens
*Financial applications demand disciplined contrast (WCAG AAA compliant for critical text).*

| Semantic Token | Purpose / Usage | Recommended Tone |
| :--- | :--- | :--- |
| `color.brand.primary` | Primary CTAs, active navigation items | Deep Navy / Cobalt Blue (`#0F172A` / `#2563EB`) |
| `color.surface.bg` | App background | Subtle cool gray (`#F8FAFC` light / `#0B0F19` dark) |
| `color.surface.card` | Cards, drawers, modals, tables | Clean pure white (`#FFFFFF` / `#111827`) |
| `color.status.success` | Approved, active, verified, reconciled | Emerald Green (`#059669`) |
| `color.status.warning` | Nearing SLA breach, pending review, draft | Warm Amber (`#D97706`) |
| `color.status.danger` | SLA breached, rejected, failed, suspended | Crimson / Ruby Red (`#DC2626`) |
| `color.status.unknown` | Ambiguous outcome, transport timeout, in flight | Deep Purple / Indigo (`#7C3AED` or `#6366F1`) |
| `color.text.primary` | Headings, primary record IDs | Slate 900 (`#0F172A`) |
| `color.text.secondary`| Descriptions, helper labels, timestamps | Slate 500 (`#64748B`) |

### 3.2 Typography & Numeric Display
- **Font Family:** Clean, legible neo-grotesque sans (e.g., *Inter*, *Plus Jakarta Sans*, or *SF Pro*).
- **Tabular Figures (`tnum`):** All financial tables, account numbers, and currency figures must use monospaced numbers so decimals line up vertically.
- **Hierarchy:**
  - `Display / H1`: 24px - 28px (Bold)
  - `Section / H2`: 18px - 20px (Semi-Bold)
  - `Card Header / H3`: 14px - 16px (Semi-Bold)
  - `Body / Inputs`: 13px - 14px (Regular)
  - `Captions & Meta`: 11px - 12px (Medium)

### 3.3 Data Density Modes
Staff interfaces must support two toggleable density settings:
- **Comfortable:** Default for relationship managers and branch staff (row height ~48px, generous padding).
- **Compact:** For high-volume back-office clearing and reconciliation clerks (row height ~36px, tight padding, maximum records on screen).

---

## 4. End-to-End Screen Inventory & Specifications

The designer should organize the screens into **Three Distinct Portals/Channels**, prioritizing the **Reference MVP** first.

---

### Phase 1: Staff Operations Portal (The Core Reference MVP)

#### Screen 01: Staff Home / Operational Command Center
- **User Role:** Operations Officer, Branch Manager, Customer Service Representative.
- **Purpose:** Answers *"What requires my attention right now?"*
- **Layout & Key Widgets:**
  1. **Top Metric Bar:**
     - Pending Approvals assigned to me (`Count` + `Oldest Age`)
     - Operational Exceptions / Unknowns (`Count` + `Severity badge`)
     - Open Cases nearing SLA (`Count` with amber alert)
     - Today's completed tasks
  2. **My Action Queue (Table/List):**
     - Columns: `Request ID`, `Type` (e.g., Phone Change, Onboarding), `Entity`, `Submitted By`, `Age`, `SLA Countdown`, `Action CTA` (`Review`).
  3. **Operational Alert Banner:** Displays core banking connectivity status or downstream queue warnings if any integration is degraded.
  4. **Quick Action Bar:** Shortcuts to *"Search Customer"*, *"New Onboarding"*, *"Open Case"*, *"Verify Transaction"*.

#### Screen 02: Customer Search & Directory
- **Purpose:** High-speed lookup with multi-attribute filtering.
- **Components:**
  - Search input with filters: `National ID (NIN/BVN)`, `Phone`, `Account Number`, `Customer Name`, `Branch`.
  - Results Table: `Customer ID`, `Avatar / Initials`, `Full Name`, `Tier/Segment`, `KYC Status (Verified/Tier 1/Tier 2)`, `Linked Accounts Count`, `Phone (Masked)`, `Branch`.
  - Empty state with clear instructions and quick link to initiate onboarding.

#### Screen 03: Customer 360 Workspace (The Central Record)
- **Purpose:** 360-degree composite view of a bank customer across core banking data and Tovaryn workflows.
- **Layout & Structure:**
  1. **Persistent Customer Header:**
     - Name, Customer ID, KYC Badge (`Tier 2 - Verified`), Risk Status (`Low Risk`), Customer Since Date.
     - Quick Action Buttons: `[+ Open Service Case]`, `[Update Contact]`, `[Apply for Account]`, `[Block/Flag]`.
  2. **Tabbed Content Sections:**
     - **Tab 1: Overview:** Snapshot of primary contact details, residential address, emergency contact, relationship manager name, recent activity feed.
     - **Tab 2: Accounts & Balances:** Grid of linked savings, current, and term-deposit accounts. Displays account number (with copy button), CBA product code, available balance, ledger balance, status badge (`Active`, `Dormant`, `Frozen`).
     - **Tab 3: Transaction History:** Sourced from CBA adapter. Filterable by date, type (Debit/Credit), amount range. Clicking a row opens a Transaction Details drawer with reference IDs.
     - **Tab 4: Cases & Inquiries:** All past and active disputes, maintenance tickets, and service inquiries.
     - **Tab 5: Supporting Documents:** ID cards, proof of address, signature cards, metadata verification status (e.g., `Verified by Maker Jane Doe on 2026-09-12`).
     - **Tab 6: Audit & Timeline:** Complete timeline of customer interactions, profile modifications, and maker-checker approvals.

#### Screen 04: New Customer Onboarding Wizard (Maker Journey)
- **Purpose:** Guided multi-step onboarding for individuals or businesses.
- **Workflow Steps (Visual Stepper):**
  - **Step 1: Identity & Duplicate Screening:**
    - Inputs: National ID type, ID Number, DOB, Phone number.
    - System runs preflight duplicate check against core banking. If duplicate detected, display warning banner with link to existing profile.
  - **Step 2: Personal & Contact Information:**
    - Full legal name, gender, residential address, state, postal code, email.
  - **Step 3: Document & Evidence References:**
    - Identification document reference, document expiry, upload/link placeholder.
  - **Step 4: Initial Product & Branch Assignment:**
    - Branch selector, assigned officer, customer tier.
  - **Step 5: Review & Maker Submission:**
    - Comprehensive summary card.
    - Disclaimers and submission button: `[Submit for Checker Approval]`.
    - Explanatory note: *"Once submitted, this request will route to an authorized Checker for dual approval before pushing to the Core Banking Application."*

#### Screen 05: Savings Account Application (Maker Journey)
- **Purpose:** Opening a new account for an already existing, verified customer.
- **Components:**
  - Customer summary banner (Name, ID, KYC tier).
  - Product Selector dropdown (populated dynamically with CBA savings products).
  - Selected Product Spec Card: Shows interest terms, minimum balance requirement, currency, withdrawal limits.
  - Operating Branch & Currency selector.
  - Submission CTA: `[Submit Account Opening Request]`.

#### Screen 06: Customer Servicing Request (e.g., Phone / Address Change)
- **Purpose:** Modifying a high-risk customer attribute with maker-checker controls.
- **Components:**
  - **Before / After Diff Card:**
    - Left side: Current registered value (e.g., `+234 801 234 ****` [Masked]).
    - Right side: Proposed new value input field.
  - Reason for change dropdown (`Customer Request`, `Lost Device`, `Fraud Remediation`).
  - Verification Evidence selector (e.g., `In-Branch Verification Form`, `Signed Mandate Ref`).
  - Submit CTA: `[Submit Phone Change for Approval]`.

#### Screen 07: Approvals & Maker-Checker Workspace (Checker Journey)
- **Purpose:** The dedicated hub where checkers review, approve, return, or reject requests.
- **Views:**
  1. **Approvals Queue (Table):**
     - Tabs: `Pending My Approval`, `Submitted by Me (Read-only)`, `Returned for Correction`, `Completed History`.
     - Columns: `Request ID`, `Request Type`, `Target Customer/Account`, `Maker Name`, `Date Submitted`, `SLA / Priority`, `Action`.
  2. **Approval Detail & Decision Screen:**
     - **Maker / Checker Header:** Clearly shows *"Created by: Jane Doe (Ops Staff) on Oct 14, 2026 at 10:42 AM"*.
     - **Before vs. After Comparison Card:** Highlights exact field differences in bold emerald/rose styling.
     - **Risk & Validation Checks:** Automated checks (e.g., `[✓] Duplicate screening clear`, `[✓] KYC threshold verified`, `[!] High-value profile`).
     - **Supporting Evidence Drawer / Attachment Viewer:** Ability to inspect verified IDs.
     - **Decision Action Bar:**
       - `[Approve Request]` (Primary Emerald Button) -> Triggers confirmation modal with consequence warning: *"Approving will execute client creation in Core Banking."*
       - `[Return for Correction]` (Amber Button) -> Opens modal asking Checker to specify what needs fixing.
       - `[Reject Request]` (Destructive Red Outline) -> Requires mandatory rejection reason code & comment.
     - **Self-Approval Guard:** If the logged-in user is the Maker who created the request, the approve button is disabled with tooltip: *"You cannot approve a request you created."*

#### Screen 08: Operational Cases & Complaints Workspace
- **Purpose:** Investigating and resolving customer disputes, failed operations, and inquiries.
- **Components:**
  - Case Queue with filters: `Status (Open, Investigating, Escalated, Resolved)`, `Priority`, `SLA status`.
  - Case Detail Page:
    - Case Header: Case ID, Title, Status badge, Severity badge, Assigned Agent, SLA Clock (`Due in 2h 15m` or `Breached by 40m`).
    - Linked Customer & Transaction Card (clickable).
    - Internal Notes & Activity Thread (allows tagging colleagues).
    - Resolution Panel: Reason code, resolution letter generation, `[Resolve Case]` action.

#### Screen 09: Unknown Outcome & Ambiguous Operations Queue
- **Purpose:** Mission-critical banking screen for handling downstream transport timeouts without double-posting.
- **Components:**
  - Alert Banner: *"The operations below timed out or experienced connection drops during Core Banking write execution. Do not repeat writes blindly."*
  - Operations Table: `Request ID`, `Intended Action`, `Customer/Account`, `Timestamp of Timeout`, `Status (UNKNOWN)`, `Action CTAs`.
  - Resolution CTAs per row:
    - `[Query Downstream Status]` -> Sends a read-back probe to CBA to verify if the account/client actually created.
    - `[Mark Investigated]` -> Records manual operator verification notes.
    - `[Escalate to Engineering]`.

#### Screen 10: Central Audit Trail & Compliance Reconstruction
- **Purpose:** Immutable audit evidence viewer for compliance officers and internal auditors.
- **Components:**
  - Search by `Correlation ID`, `Actor User ID`, `Customer ID`, `IP Address`, `Date Range`.
  - Audit Event Table: `Timestamp (UTC & Local)`, `Actor`, `Action (e.g., CLIENT_UPDATE_APPROVED)`, `Entity Type`, `Entity ID`, `Client IP`, `Outcome (Success/Denied)`.
  - Detail View Modal: Shows raw JSON change diff (`before` state vs `after` state).

---

### Phase 2: Partner Portal Screens (BaaS & Open Banking)

#### Screen 11: Partner Overview & Application Dashboard
- **Target Audience:** Fintech partner technical leads and administrators.
- **Components:**
  - Active Partner Organization badge & Environment selector (`Sandbox` / `Production`).
  - Registered Applications list (e.g., `Acme Checkout`, `Acme Mobile App`).
  - API Usage & Rate Limit gauges (e.g., *74% of monthly tier used*).
  - Webhook delivery health metric (e.g., *99.8% successful delivery*).

#### Screen 12: API Keys & Credentials Management
- **Components:**
  - Client ID display (copyable).
  - API Keys list with status (`Active`, `Rotated`, `Revoked`), created date, and last used timestamp.
  - `[Generate New Secret]` button -> Triggers the **One-Time Secret Modal**:
    - Displays secret string with copy button.
    - Prominent warning: *"This secret will NEVER be displayed again. Store it securely in your secret manager."*
    - Mandatory checkbox: *"I have saved this secret"* before enabling the Close button.
  - Credential Revocation flow with impact warning.

#### Screen 13: Webhook Subscriptions & Delivery Inspector
- **Components:**
  - Subscription setup: Target Endpoint URL, subscribed event checkboxes (`customer.created`, `account.opened`, `transaction.completed`).
  - Signing Secret reveal/rotation card.
  - Delivery Log Table: `Delivery ID`, `Event Type`, `HTTP Status Code (200, 500, Timeout)`, `Timestamp`, `Attempts Count`.
  - Delivery Detail Drawer: Shows request payload and response body from partner's server.
  - `[Replay Webhook]` button for testing failed deliveries.

---

### Phase 3: Customer Digital Channels (Mobile & Internet Banking)

#### Screen 14: Mobile Banking Home & Accounts Summary
- **Components:**
  - Greeting & masked profile name.
  - Swipeable Account Cards: Account Type, Account Number (masked `•••• 5412`), Available Balance, Currency.
  - Quick Action Icons: `Transfer`, `Pay Bills`, `Airtime`, `Statements`, `Card Controls`.
  - Recent Transactions Feed with directional indicators (`- NGN 12,000` in Slate, `+ NGN 50,000` in Emerald).

#### Screen 15: Funds Transfer Flow (Multi-Step)
- **Step 1: Beneficiary & Amount:** Select from saved beneficiaries or enter account number + bank (triggers instant name enquiry).
- **Step 2: Transfer Review Screen (Critical Screen):**
  - Displays: From Account, Beneficiary Name, Destination Bank, Transfer Amount, Transaction Fee, Total Amount Debited.
  - Explicit confirmation button: `[Send NGN 25,100.00]` (Never vague "Continue").
- **Step 3: Security Challenge:** Biometric prompt (FaceID/Fingerprint) or Transaction PIN keypad.
- **Step 4: Outcome Screen:**
  - *State A (Success):* Checkmark animation, transaction reference, shareable receipt button.
  - *State B (Pending Confirmation / Unknown):* Amber hourglass badge with message: *"We're confirming your transfer with the receiving bank. Please do not re-send. Check your transaction history in 2 minutes."*

#### Screen 16: Card Management & Security Controls
- **Components:**
  - Realistic visual debit card mockup with masked PAN.
  - Toggle switches: `Freeze / Lock Card`, `Enable Online Payments`, `Enable International ATM`, `Daily POS Limit`.
  - `[Report Stolen / Lost Card]` action with instant hotlist flow.

---

## 5. Critical Banking UX Edge Cases (Must-Design States)

The designer must provide explicit screen designs for the following edge cases:

### 5.1 The `UNKNOWN_OUTCOME` State
- **Problem:** A network timeout occurs after a financial write is sent to the CBA. The system doesn't know if the money moved or the account was created.
- **UI Requirement:**
  - Tone: Neutral Indigo/Purple (never green success, never red failure).
  - Messaging: *"Status: Pending Confirmation. We are querying the core banking system to confirm outcome. Please check back shortly."*
  - Prevention: Resubmit button must be **disabled** to avoid duplicate debits or duplicate accounts.

### 5.2 Maker-Checker Self-Approval Block
- **UI Requirement:**
  - When viewing an approval request created by oneself:
  - The `[Approve]` button is replaced with an informational banner: *"Dual Control Policy: You cannot approve this request because you initiated it."*

### 5.3 Sensitive Data Masking & Audited Reveal
- **UI Requirement:**
  - Sensitive fields (National ID, BVN, Phone, Full Account Number) are masked by default (e.g., `222•••••89`).
  - Beside the field is an eye icon `[👁️ Reveal]`.
  - Clicking reveal prompts an intentional warning / permission check, and logs an audit event (`SENSITIVE_DATA_VIEWED`).

### 5.4 Stale Data Warning (Optimistic Concurrency)
- **UI Requirement:**
  - If another staff member approves or updates a record while a user has it open, show a persistent non-dismissible banner: *"This record was updated by Mark S. 1 minute ago. [Refresh to view latest state]."*

---

## 6. Designer Checklist & Figma Deliverables

When handing off designs, the designer should provide:

- [ ] **Figma Design System File:**
  - [ ] Color tokens (Light & Dark mode support)
  - [ ] Typography scale with tabular number styles
  - [ ] Component library (Buttons with loading states, Status Badges, Before/After Diff Cards, Steppers, Work Queue Data Grids, Drawers, Modals)
- [ ] **Staff Operations Portal Flow:**
  - [ ] Staff Home / Action Queues
  - [ ] Customer 360 (Overview, Accounts, Transactions, Cases, Audit)
  - [ ] Onboarding Wizard (Individual & Business)
  - [ ] Savings Application Flow
  - [ ] Phone Change Servicing Flow (Maker View)
  - [ ] Checker Approval Screen (with Diff, Approve, Return, Reject states)
  - [ ] Unknown Outcome Queue Screen
- [ ] **Partner Portal Flow:**
  - [ ] Dashboard & API Key generation flow (One-time secret modal)
  - [ ] Webhook subscription & replay viewer
- [ ] **Mobile Digital Channels Flow:**
  - [ ] Home & Account cards
  - [ ] Transfer Flow (Amount, Name Enquiry, Review, PIN challenge, Pending Confirmation state)
- [ ] **Edge Case UI States:**
  - [ ] Empty states with helpful action prompts
  - [ ] Skeleton loaders for tables and cards
  - [ ] Stale data banner
  - [ ] Maker-checker self-approval blocked state
