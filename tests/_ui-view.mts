import { createRequire } from "node:module";
const R = "/Users/ayoola/Dev/tovaryn";
const { createApp } = await import(`${R}/apps/api/src/app.ts`);
const { buildAppOptions } = await import(`${R}/apps/api/src/bootstrap.ts`);
const { PROVISIONAL_ROLES } = await import(`${R}/apps/api/src/auth/model.ts`);
const { createScratchDatabase, applyMigrations } = await import(`${R}/tests/db/harness.mjs`);
const pool = await createScratchDatabase("tovaryn_ui_test");
await applyMigrations(pool);
const T = "11111111-1111-1111-1111-111111111111";
const M = "22222222-0000-0000-0000-000000000001", C = "22222222-0000-0000-0000-000000000002";
await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1,'T1','Synthetic Bank')`, [T]);
await pool.query(`INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES ($1,$3,'dev-staff-maker','Ada Maker'),($2,$3,'dev-staff-checker','Bola Checker'),('22222222-0000-0000-0000-000000000003',$3,'dev-staff-lead','Chidi Lead')`, [M, C, T]);

const PEOPLE: Record<string,string> = { 1001:"Mariana Osei", 1002:"Kenji Alvarez", 1003:"Freya Lindqvist", 1004:"Tomasz Adeyemi", 1005:"Priya Castellanos" };
const src = () => ({ system: "core", as_of: new Date().toISOString() });
const nf = () => Object.assign(new Error("not found"), { type: "NOT_FOUND", status: 404 });
const cust = (id: string) => { if (!PEOPLE[id]) throw nf(); return { id, display_name: PEOPLE[id], status: id === "1004" ? "Pending" : "Active", phone_masked: id === "1003" ? null : `*****${Number(id) * 3}`, identifiers: [{ type: "account_no", masked_value: `*****${id}` }], source: src() }; };
const products = [["1","Everyday savings","EUR"],["3","Goal saver","KES"]].map(([id,name,currency]) => ({ id, name, short_name: name.slice(0,4), currency, is_active: true, activation_policy: "approval_required", source: src() }));
const cbaAdapter = {
  readCustomer: async ({ customerId }: any) => cust(customerId),
  searchCustomers: async ({ query }: any) => ({ items: Object.keys(PEOPLE).filter((id) => id === query || PEOPLE[id].toLowerCase().includes((query ?? "").toLowerCase())).map(cust), next_cursor: null }),
  listAccounts: async ({ customerId }: any) => customerId === "1003" ? [] : [["7","Everyday savings","EUR","Active","0412"],["8","Goal saver","KES","Submitted and pending approval","0977"]].map(([id,p,c,st,n]) => ({ id, customer_id: customerId, product_name: p, currency: c, status: st, masked_account_number: `*****${n}`, source: src() })),
  listOffices: async () => [{ id: "1", name: "Head Office" }, { id: "4", name: "North branch" }],
  listLegalForms: async () => [{ id: "2", name: "Entity" }, { id: "1", name: "Person" }],
  listSavingsProducts: async () => products,
  readSavingsProduct: async ({ productId }: any) => products.find((p) => p.id === productId),
  checkSavingsEligibility: async ({ customerId }: any) => ({ eligible: customerId !== "1004", reason_code: customerId === "1004" ? "customer_not_active" : "eligible", source: src() })
};
let n = 0;
const req = (type: string, ref: string | null, payload: object, by = M, status = "PENDING_APPROVAL", outcome = "NOT_ATTEMPTED", ageH = 1, dueH: number | null = null) => pool.query(
  `INSERT INTO operational_request (id, tenant_id, request_type, customer_reference, status, outcome_status, priority, created_by, evidence_reference, version, command_payload, created_at, updated_at, sla_due_at)
   VALUES ($1,$2,$3,$4,$5,$6,'NORMAL',$7,'EVID-SYN-1',0,$8, now()-$9*interval '1 hour', now()-$9*interval '1 hour', CASE WHEN $10::int IS NULL THEN NULL ELSE now()+$10::int*interval '1 hour' END)`,
  [`aaaaaaaa-0000-0000-0000-${String(++n).padStart(12,"0")}`, T, type, ref, status, outcome, by, JSON.stringify(payload), ageH, dueH]);
const phone = (d: string) => ({ mobile_no: `+1000000${d}` });
const onboard = (f: string, l: string) => ({ firstname: f, lastname: l, active: true, office_id: 1, legal_form_id: 1, date_format: "yyyy-MM-dd", activation_date: "2026-12-30", locale: "en" });
const sav = (c: number) => ({ client_id: c, product_id: 3, date_format: "yyyy-MM-dd", locale: "en", submitted_on_date: "2026-12-30" });
await req("PHONE_CHANGE", "1001", phone("1234"), M, undefined, undefined, 30, 4);
await req("ONBOARDING_CLIENT", null, onboard("Amara", "Whitlock"), M, undefined, undefined, 20);
await req("SAVINGS_APPLICATION", "1002", sav(1002), M, undefined, undefined, 9);
await req("PHONE_CHANGE", "1003", phone("7788"), C, undefined, undefined, 5);
await req("PHONE_CHANGE", "1005", phone("4410"), M, undefined, undefined, 2);
await req("PHONE_CHANGE", "1002", phone("9021"), M, "APPROVED", "UNKNOWN", 26);
await req("PHONE_CHANGE", "1001", phone("5520"), M, "APPROVED", "SUCCEEDED", 200);
await req("SAVINGS_APPLICATION", "1001", sav(1001), M, "REJECTED", "NOT_ATTEMPTED", 100);
await req("PHONE_CHANGE", "1001", phone("1111"), M, "APPROVED", "FAILED", 70);
let c = 0;
const kase = (type: string, status: string, pr: string, sum: string, who: string | null, ref: string | null, ageH: number, dueH: number | null) => pool.query(
  `INSERT INTO case_record (id, tenant_id, case_type, status, priority, summary, opened_by, customer_reference, assignee_subject, opened_at, sla_due_at, resolved_at)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now()-$10*interval '1 hour', CASE WHEN $11::int IS NULL THEN NULL ELSE now()+$11::int*interval '1 hour' END, CASE WHEN $4='RESOLVED' THEN now() END)`,
  [`bbbbbbbb-0000-0000-0000-${String(++c).padStart(12,"0")}`, T, type, status, pr, sum, M, ref, who, ageH, dueH]);
await kase("CUSTOMER_COMPLAINT","NEW","HIGH","Charged twice for one card payment",null,"1001",50,-6);
await kase("FEE_DISPUTE","NEW","NORMAL","Monthly fee taken after the account was closed",null,"1005",20,30);
await kase("CARD_ISSUE","ASSIGNED","NORMAL","Replacement card has not arrived","dev-staff-maker","1002",190,-20);
await kase("ACCOUNT_QUERY","IN_PROGRESS","LOW","Asks why the statement shows two names","dev-staff-checker","1003",12,null);
await kase("CUSTOMER_COMPLAINT","IN_PROGRESS","NORMAL","Branch closed early without notice","dev-staff-maker",null,8,40);
await kase("FEE_DISPUTE","PENDING_EXTERNAL_INPUT","NORMAL","Waiting for the merchant to confirm a refund","dev-staff-checker","1004",60,10);
await kase("CARD_ISSUE","RESOLVED","NORMAL","Card blocked at a cash machine","dev-staff-maker","1001",300,null);
await pool.query(`INSERT INTO request_reason (tenant_id, request_type, code, label, position) VALUES ($1,'PHONE_CHANGE','customer_request','Customer asked for it',1),($1,'PHONE_CHANGE','lost_phone','Phone lost or stolen',2),($1,'ONBOARDING_CLIENT','branch_visit','Opened at the branch',1)`, [T]);
// Two unconfirmed changes: one this checker approved, one a colleague approved.
await req("PHONE_CHANGE", "1005", phone("6633"), M, "APPROVED", "UNKNOWN", 30);
await pool.query("UPDATE operational_request SET reason_code = CASE request_type WHEN 'PHONE_CHANGE' THEN 'customer_request' WHEN 'ONBOARDING_CLIENT' THEN 'branch_visit' ELSE 'new_savings_account' END");
const LEAD = "22222222-0000-0000-0000-000000000003";
for (const [i, by] of [[6, C], [10, LEAD]] as const) {
  const id = `aaaaaaaa-0000-0000-0000-${String(i).padStart(12, "0")}`, op = `cccccccc-0000-0000-0000-${String(i).padStart(12, "0")}`;
  await pool.query("UPDATE operational_request SET decided_by = $2, decided_at = now()-interval '25 hours', decision_note = 'Checked the form' WHERE id = $1", [id, by]);
  await pool.query(`INSERT INTO operation (id, tenant_id, request_id, operation_type, status, attempt_count, created_at, updated_at) VALUES ($1,$2,$3,'cba.client.change_phone','UNKNOWN',1,now()-interval '25 hours',now()-interval '25 hours')`, [op, T, id]);
}
const ev = (action: string, who: string, type: string, id: string, ageH: number, extra: any = {}) => pool.query(
  `INSERT INTO audit_event (id, scope, tenant_id, event_type, action, outcome, actor_type, actor_id, resource_type, resource_id, source_module, occurred_at, reason, before_state, after_state, metadata, correlation_id)
   VALUES (gen_random_uuid(),'TENANT',$1,'BUSINESS_CONTROL',$2,$3,$4,$5,$6,$7,'tovaryn-api',now()-$8*interval '1 hour',$9,$10,$11,$12,'corr-synthetic-1')`,
  [T, action, extra.outcome ?? "SUCCEEDED", who === "worker" ? "SERVICE" : "USER", who, type, id, ageH, extra.reason ?? null, extra.before ? JSON.stringify(extra.before) : null, extra.after ? JSON.stringify(extra.after) : null, JSON.stringify(extra.meta ?? {})]);
const r10 = "aaaaaaaa-0000-0000-0000-000000000010", o10 = "cccccccc-0000-0000-0000-000000000010";
await ev("request.created","dev-staff-maker","OPERATIONAL_REQUEST",r10,30,{ reason:"customer_request", after:{ status:"PENDING_APPROVAL", version:0 }, meta:{ evidence_reference:"EVID-SYN-1" } });
await ev("request.approved","dev-staff-lead","OPERATIONAL_REQUEST",r10,25,{ reason:"Checked the form", before:{ status:"PENDING_APPROVAL", version:0 }, after:{ status:"APPROVED", version:1 } });
await ev("operation.execution.started","worker","OPERATION",o10,25,{ before:{ status:"PENDING" }, after:{ status:"RUNNING" } });
await ev("operation.execution.unconfirmed","worker","OPERATION",o10,25,{ before:{ status:"RUNNING" }, after:{ status:"UNKNOWN" } });
await ev("operation.enquired","dev-staff-maker","OPERATION",o10,20,{ reason:"The core banking system was still slow, so I could not open the record.", meta:{ evidence_reference:"SHOT-114" } });
await ev("case.assigned","dev-staff-lead","CASE","bbbbbbbb-0000-0000-0000-000000000003",8,{ before:{ assignee_subject:null }, after:{ assignee_subject:"dev-staff-maker" } });
const tv = (await pool.query("SELECT id, template_key FROM notification_template_version v JOIN LATERAL (SELECT template_key, current_version FROM notification_template t WHERE t.id = v.template_id) t ON true ORDER BY template_key")).rows;
let k = 0;
const note = async (st: string, who: string, ageH: number, about: string, fail?: string) => {
  const id = `dddddddd-0000-0000-0000-${String(++k).padStart(12, "0")}`, t = tv[k % tv.length];
  await pool.query(`INSERT INTO notification_request (id, tenant_id, channel, audience, outcome_basis, recipient_reference, template_version_id, template_key, status, business_reference_type, business_reference_id, variables, attempt_count, correlation_id, created_by, created_at, updated_at, accepted_at, delivered_at, failed_at)
    VALUES ($1,$2,'EMAIL',$3,'KNOWN',$4,$5,$6,$7,'OPERATIONAL_REQUEST',$8,'{}',$9,'corr-synthetic-2',$10,now()-$11*interval '1 hour',now(),CASE WHEN $7 IN ('PROVIDER_ACCEPTED','DELIVERED') THEN now() END,CASE WHEN $7='DELIVERED' THEN now() END,CASE WHEN $7='FAILED' THEN now() END)`,
    [id, T, who, who === "STAFF" ? "ops.desk@example.test" : "synthetic.person@example.test", t.id, t.template_key, st, about, st === "QUEUED" ? 0 : fail ? 3 : 1, M, ageH]);
  for (let a = 1; a <= (st === "QUEUED" ? 0 : fail ? 3 : 1); a++) await pool.query(
    fail ? `INSERT INTO notification_delivery (id, notification_id, attempt_number, provider, status, error_code, error_message, failed_at) VALUES (gen_random_uuid(),$1,$2,'sandbox','FAILED','mailbox_full',$3,now())`
         : `INSERT INTO notification_delivery (id, notification_id, attempt_number, provider, status, provider_reference, accepted_at) VALUES (gen_random_uuid(),$1,$2,'sandbox','ACCEPTED',$3,now())`, [id, a, fail ?? "ref-1"]);
};
await note("QUEUED","CUSTOMER",1,r10); await note("PROVIDER_ACCEPTED","CUSTOMER",6,r10); await note("FAILED","CUSTOMER",22,r10,"Mailbox full"); await note("DELIVERED","STAFF",50,r10);
const verifier = { verify: async (t: string) => {
  const checker = t.includes("checker");
  const role = checker ? "staff.operations_manager" : "staff.operations_officer";
  return { subject: checker ? "dev-staff-checker" : "dev-staff-maker", clientId: null, tenantId: T, branchIds: [], roles: [role], permissions: checker ? [...PROVISIONAL_ROLES[role], "audit.view"] : PROVISIONAL_ROLES[role], expiresAt: Math.floor(Date.now()/1000)+300, kind: "staff" };
} };
const { parseMasterKeys } = await import(`${R}/apps/api/src/domain/document-crypto.ts`);
const { randomBytes } = await import("node:crypto");
await pool.query(`INSERT INTO document_type (tenant_id, code, label, classification, expiry_rule) VALUES ($1,'signed_form','Signed form','CONFIDENTIAL','NONE'),($1,'proof_of_address','Proof of address','CONFIDENTIAL','OPTIONAL'),($1,'identity_document','Identity document','RESTRICTED','REQUIRED')`, [T]);
const held = new Map<string, Uint8Array>();
const store = { putOnce: async (k: string, b: Uint8Array) => { held.set(k, b); }, get: async (k: string) => held.get(k), check: async () => {} };
// A stand-in scanner: a few seconds, and a name with "virus" in it is locked.
setInterval(() => pool.query(`UPDATE document_version SET scanned_at=now(), scan_engine='stand-in', scan_signatures='1',
  content_state = CASE WHEN original_name LIKE '%virus%' THEN 'QUARANTINED' ELSE 'AVAILABLE' END,
  scan_result = CASE WHEN original_name LIKE '%virus%' THEN 'MALWARE' ELSE 'CLEAN' END
  WHERE content_state='SCANNING' AND created_at < now() - interval '6 seconds'`).catch((e: Error) => console.log(e.message)), 1000);
const documents = { store, keys: parseMasterKeys(`k1:${randomBytes(32).toString("base64")}`) };
createApp(buildAppOptions({ verifier, pool, cbaAdapter, documents } as never)).listen(4311, "127.0.0.1", () => console.log("ready"));
