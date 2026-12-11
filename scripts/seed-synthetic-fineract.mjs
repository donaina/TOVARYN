// Synthetic core-banking seed for the reference VPS (issue #140).
//
// Creates, through the Fineract REST API and never the database:
//   - one synthetic savings product (USD, 0% interest, no accounting);
//   - SYNTHETIC_CLIENTS active clients in the Head Office;
//   - one submitted savings application for the first client, so account
//     views have something to show. It is not approved or activated, and no
//     money is deposited.
// Every record is matched first (product by shortName, client and account by
// externalId), so a rerun creates nothing new. Synthetic names and phones
// only. Prints the ids as JSON; never prints the auth header.
//
// Runs inside the API container, which holds the Fineract address and secret:
//   docker compose exec -T tovaryn-api node --input-type=module - < scripts/seed-synthetic-fineract.mjs

import { readFileSync } from "node:fs";

const env = process.env;
const base = (env.FINERACT_BASE_URL ?? "").replace(/\/+$/, "");
if (!/^https:\/\/[^@/]+\//.test(`${base}/`)) throw new Error("FINERACT_BASE_URL must be an https URL without credentials.");
const auth = (env.FINERACT_AUTH_HEADER ?? readFileSync(env.FINERACT_AUTH_HEADER_FILE ?? "", "utf8")).trim();
const tenant = env.FINERACT_TENANT ?? "default";

export const PRODUCT = {
  shortName: "TVSY",
  name: "TOVARYN Synthetic Savings",
  description: "Synthetic test product for the TOVARYN reference deployment. Not for real customers.",
  currencyCode: "USD",
  digitsAfterDecimal: 2,
  inMultiplesOf: 0,
  nominalAnnualInterestRate: 0,
  interestCompoundingPeriodType: 1, // daily
  interestPostingPeriodType: 4, // monthly
  interestCalculationType: 1, // daily balance
  interestCalculationDaysInYearType: 365,
  accountingRule: 1, // none
  locale: "en"
};

export const CLIENTS = [
  { externalId: "tovaryn-synth-c001", firstname: "Ada", lastname: "Synthetic", mobileNo: "+2348000000101" },
  { externalId: "tovaryn-synth-c002", firstname: "Bayo", lastname: "Synthetic", mobileNo: "+2348000000102" },
  { externalId: "tovaryn-synth-c003", firstname: "Chioma", lastname: "Synthetic", mobileNo: "+2348000000103" }
];

const today = new Date().toISOString().slice(0, 10); // yyyy-MM-dd, UTC (never after the tenant's date)
const dated = { dateFormat: "yyyy-MM-dd", locale: "en" };

async function call(method, path, body) {
  const res = await fetch(`${base}/${path}`, {
    method,
    headers: {
      Authorization: auth,
      "Fineract-Platform-TenantId": tenant,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(30_000)
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    // Fineract's validation errors name fields, not values; keep only those.
    const errors = (json?.errors ?? []).map((e) => e.userMessageGlobalisationCode ?? e.developerMessage).slice(0, 5);
    throw new Error(`${method} ${path.split("?")[0]} -> ${res.status} ${JSON.stringify(errors)}`);
  }
  return json;
}

const created = [];

async function ensureProduct() {
  const products = await call("GET", "savingsproducts");
  const found = products.find((p) => p.shortName === PRODUCT.shortName);
  if (found) return found.id;
  const res = await call("POST", "savingsproducts", PRODUCT);
  created.push(`savings product ${res.resourceId}`);
  return res.resourceId;
}

async function ensureClient(spec) {
  const page = await call("GET", `clients?externalId=${encodeURIComponent(spec.externalId)}`);
  const found = (page.pageItems ?? []).find((c) => c.externalId === spec.externalId);
  if (found) return found.id;
  const res = await call("POST", "clients", {
    ...spec,
    officeId: 1,
    legalFormId: 1, // person
    active: true,
    activationDate: today,
    submittedOnDate: today,
    ...dated
  });
  created.push(`client ${res.clientId ?? res.resourceId}`);
  return res.clientId ?? res.resourceId;
}

async function ensureApplication(clientId, productId) {
  const externalId = `tovaryn-synth-s${String(clientId).padStart(4, "0")}`;
  const accounts = await call("GET", `clients/${clientId}/accounts`);
  const found = (accounts.savingsAccounts ?? []).find((a) => a.externalId === externalId);
  if (found) return found.id;
  const res = await call("POST", "savingsaccounts", { clientId, productId, externalId, submittedOnDate: today, ...dated });
  created.push(`savings application ${res.savingsId ?? res.resourceId}`);
  return res.savingsId ?? res.resourceId;
}

const productId = await ensureProduct();
const clientIds = [];
for (const spec of CLIENTS) clientIds.push(await ensureClient(spec));
const applicationId = await ensureApplication(clientIds[0], productId);

process.stdout.write(
  `${JSON.stringify({ officeId: 1, productId, clientIds, applicationId, created })}\n`
);
