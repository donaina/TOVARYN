// Gives TOVARYN its own storage account (W4.5). Run by scripts/document-setup.sh
// inside the API image; prints no secret. Safe to run again.
//
// The account may add, read and list documents. It may not delete one, and it
// may only write with "If-None-Match", so it cannot replace one either.
//
// Written for the reference server's storage service (ADR-0009). Another
// provider needs the same rules, made with its own tools.

import { readFileSync } from "node:fs";

import { signRequest } from "@tovaryn/document-store-s3";

const endpoint = process.env.TOVARYN_DOCUMENT_STORE_ENDPOINT;
const bucket = process.env.TOVARYN_DOCUMENT_STORE_BUCKET;
const adminFolder = process.env.TOVARYN_DOCUMENT_STORE_ADMIN_DIR ?? "/run/document-store";
const read = (path) => readFileSync(path, "utf8").trim();
const admin = { accessKeyId: read(`${adminFolder}/access-key`), secretAccessKey: read(`${adminFolder}/secret-key`) };
const app = {
  accessKeyId: read(process.env.TOVARYN_DOCUMENT_STORE_ACCESS_KEY_FILE),
  secretAccessKey: read(process.env.TOVARYN_DOCUMENT_STORE_SECRET_KEY_FILE)
};

async function call(who, method, path, text = "") {
  const url = new URL(path, endpoint);
  const body = Buffer.from(text);
  const headers = signRequest({ method, url, headers: {}, body, region: "us-east-1", ...who, now: new Date() });
  const response = await fetch(url, { method, headers, body: body.length > 0 ? body : undefined, signal: AbortSignal.timeout(10_000) });
  await response.arrayBuffer();
  return response.status;
}
const expect = (what, status, ...wanted) => {
  if (!wanted.includes(status)) throw new Error(`${what}: storage answered ${status}`);
  console.log(`  ${what}: OK`);
};

const account = `<Account><Access>${app.accessKeyId}</Access><Secret>${app.secretAccessKey}</Secret><Role>user</Role></Account>`;
// 409: made by an earlier run. The checks below prove that its password still matches.
expect("account", await call(admin, "PATCH", "/create-user", account), 201, 409);

const principal = { AWS: [app.accessKeyId] };
const files = `arn:aws:s3:::${bucket}/tenants/*`;
expect("rules", await call(admin, "PUT", `/${bucket}?policy`, JSON.stringify({
  Version: "2012-10-17",
  Statement: [
    { Effect: "Allow", Principal: principal, Action: ["s3:GetObject", "s3:PutObject"], Resource: files },
    { Effect: "Allow", Principal: principal, Action: ["s3:ListBucket"], Resource: `arn:aws:s3:::${bucket}` },
    { Effect: "Deny", Principal: principal, Action: ["s3:PutObject"], Resource: files, Condition: { Null: { "s3:if-none-match": "true" } } }
  ]
})), 200, 204);

const probe = `/${bucket}/tenants/setup-check`;
expect("can list", await call(app, "GET", `/${bucket}?list-type=2`), 200);
expect("cannot delete", await call(app, "DELETE", probe), 403);
expect("cannot replace", await call(app, "PUT", probe, "x"), 403);
