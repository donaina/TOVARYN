// Document routes (W4.1). The service is faked: this is about what is refused
// before, and after, the file is read. Storage and records are in tests/db.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import test from "node:test";

import { S3DocumentStoreError as DocumentStoreError, createS3DocumentStore } from "../../packages/document-store-s3/src/index.ts";
import { createApp } from "../../apps/api/src/app.ts";
import { permissionsFromRoles } from "../../apps/api/src/auth/model.ts";
import { DocumentsConfigError, documentsFromEnv, hasRoom } from "../../apps/api/src/documents-config.ts";
import { DOCUMENT_MAX_BYTES } from "../../apps/api/src/domain/document.ts";

const T = "11111111-1111-1111-1111-111111111111";
const D = "22222222-2222-2222-2222-222222222222";
const V = "33333333-3333-3333-3333-333333333333";
const CONTENT = `/api/v1/tenants/${T}/documents/${D}/versions/${V}/content`;
const { schemas } = JSON.parse(readFileSync(new URL("../../schemas/openapi/mvp-read-and-status.openapi.json", import.meta.url), "utf8")).components;
/** Every required field is there, and nothing the contract does not name. */
const matches = (json, name) => {
  const { required, properties } = schemas[name];
  for (const field of required) assert.ok(field in json, `${name} lacks ${field}`);
  for (const field of Object.keys(json)) assert.ok(field in properties, `${name} has an extra ${field}`);
};
const PDF = Buffer.from("%PDF-1.7 made up");
const version = {
  versionId: V, versionNumber: 1, originalName: "id.pdf", issueDate: null, expiryDate: null, contentState: "SCANNING",
  checkState: "UNVERIFIED", mediaType: "application/pdf", sizeBytes: 16, uploadedBySubject: "staff-1",
  createdAt: "2026-12-30T10:00:00.000Z", scannedAt: null, checkedBySubject: null, checkedAt: null, checkReason: null
};
const body = {
  document_type: "identity_document", title: "Passport", link: { linked_type: "CASE", linked_id: D },
  version: { original_name: "id.pdf", expiry_date: "2030-01-01" }
};

async function withApp(run, { role = "staff.operations_officer", service = {}, documents = true, logs = [] } = {}) {
  const calls = [];
  const fake = Object.fromEntries(["listTypes", "create", "findUpload", "storeContent", "list", "get", "readContent", "addVersion", "decide", "link", "unlink"].map((name) => [name, async (...args) => {
    calls.push([name, ...args]);
    if (service[name]) return service[name](...args);
    if (name === "listTypes") return [];
    if (name === "findUpload") return version;
    if (name === "get") return null;
    return { ok: true, value: version, replayed: false };
  }]));
  const verifier = {
    verify: async () => ({
      subject: "staff-1", tenantId: T, branchIds: [], roles: [role], permissions: permissionsFromRoles([role]),
      expiresAt: 9_999_999_999, kind: "staff", clientId: "web"
    })
  };
  const logger = { info: (...a) => logs.push(a), warn() {}, error: (...a) => logs.push(a) };
  const server = createApp({ logger, ...(documents ? { documents: { verifier, service: fake } } : {}) }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  const send = async (method, path, { headers = {}, body: payload } = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { authorization: "Bearer x", ...headers }, body: payload });
    return { status: res.status, headers: res.headers, json: await res.json() };
  };
  const post = (payload, headers = {}) => send("POST", `/api/v1/tenants/${T}/documents`, {
    headers: { "content-type": "application/json", "idempotency-key": "key-12345678", ...headers }, body: JSON.stringify(payload)
  });
  try {
    await run({ port, send, post, calls });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

const put = (send, payload, type = "application/pdf", path = CONTENT) => send("PUT", path, { headers: { "content-type": type }, body: payload });

test("switched off, the routes do not exist", async () => {
  await withApp(async ({ send, post }) => {
    assert.equal((await send("GET", `/api/v1/tenants/${T}/document-types`)).status, 404);
    assert.equal((await post(body)).status, 404);
    assert.equal((await put(send, PDF)).json.error.code, "BANKOS_ROUTE_NOT_FOUND");
  }, { documents: false });
});

test("compliance staff can look but not add, and another institution is refused", async () => {
  await withApp(async ({ send, post, calls }) => {
    assert.equal((await send("GET", `/api/v1/tenants/${T}/document-types`)).status, 200);
    assert.equal((await post(body)).status, 403);
    assert.equal((await put(send, PDF)).status, 403);
    assert.equal((await send("GET", `/api/v1/tenants/${D}/document-types`)).status, 403);
    assert.deepEqual(calls.map(([name]) => name), ["listTypes"]);
  }, { role: "staff.compliance_officer" });
});

test("a file is accepted, and a repeat says so", async () => {
  await withApp(async ({ send, calls }) => {
    const res = await put(send, PDF);
    assert.equal(res.status, 202);
    assert.equal(res.json.content_state, "SCANNING");
    matches(res.json, "DocumentVersion");
    const stored = calls.find(([name]) => name === "storeContent");
    assert.deepEqual(Buffer.from(stored[5].bytes), PDF);
  });
  await withApp(async ({ send }) => assert.equal((await put(send, PDF)).status, 200), {
    service: { storeContent: async () => ({ ok: true, value: version, replayed: true }) }
  });
});

test("wrong kinds, disguised files and unknown uploads never reach storage", async () => {
  await withApp(async ({ send, calls }) => {
    assert.equal((await put(send, PDF, "text/html")).status, 415);
    assert.equal((await put(send, Buffer.from("<html>"), "application/pdf")).status, 415);
    assert.equal((await put(send, PDF, "image/png")).status, 415);
    assert.equal((await put(send, Buffer.alloc(0))).status, 415);
    assert.equal((await put(send, PDF, "application/pdf", CONTENT.replace(V, "nonsense"))).status, 404);
    assert.equal((await send("PUT", CONTENT, { headers: { "content-type": "application/pdf", "content-encoding": "gzip" }, body: PDF })).status, 415);
    assert.equal(calls.some(([name]) => name === "storeContent"), false);
  });
  await withApp(async ({ send, calls }) => {
    assert.equal((await put(send, PDF)).status, 404);
    assert.equal(calls.some(([name]) => name === "storeContent"), false);
  }, { service: { findUpload: async () => null } });
});

/** Raw request, to send headers fetch would correct. Resolves with the status. */
const raw = (port, headers, write) => new Promise((resolve, reject) => {
  const req = httpRequest({ port, host: "127.0.0.1", method: "PUT", path: CONTENT, headers: { authorization: "Bearer x", "content-type": "application/pdf", ...headers } });
  req.on("response", (res) => { res.resume(); resolve(res); });
  req.on("error", reject);
  write(req);
});

test("size is checked before the file is read: exactly 10 MB passes, one byte more does not", async () => {
  await withApp(async ({ port, send, calls }) => {
    const largest = Buffer.concat([PDF, Buffer.alloc(DOCUMENT_MAX_BYTES - PDF.length)]);
    assert.equal((await put(send, largest)).status, 202);
    calls.length = 0;
    // Only the headers are sent, so an answer proves the file was not awaited.
    assert.equal((await raw(port, { "content-length": DOCUMENT_MAX_BYTES + 1 }, (req) => req.flushHeaders())).statusCode, 413);
    assert.equal((await raw(port, { "transfer-encoding": "chunked" }, (req) => req.flushHeaders())).statusCode, 411);
    assert.deepEqual(calls, []);
  });
});

test("a fifth upload at once waits its turn, and places are given back", async () => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let started = 0;
  await withApp(async ({ send }) => {
    const four = [1, 2, 3, 4].map(() => put(send, PDF));
    while (started < 4) await new Promise((resolve) => setTimeout(resolve, 5));
    const fifth = await put(send, PDF);
    assert.equal(fifth.status, 429);
    assert.equal(fifth.headers.get("retry-after"), "5");
    release();
    assert.deepEqual((await Promise.all(four)).map((r) => r.status), [202, 202, 202, 202]);
    assert.equal((await put(send, PDF)).status, 202);
  }, { service: { storeContent: async () => { started += 1; await held; return { ok: true, value: version, replayed: false }; } } });
});

test("a storage failure is a 503 that names no internals", async () => {
  const logs = [];
  await withApp(async ({ send }) => {
    const res = await put(send, PDF);
    assert.equal(res.status, 503);
    assert.equal(JSON.stringify(res.json).includes("bucket"), false);
  }, { logs, service: { storeContent: async () => { throw new DocumentStoreError("configuration", "bucket refused"); } } });
  assert.ok(logs.some(([event, fields]) => event === "document_storage_failed" && fields.type === "configuration"));
});

test("creating a document validates every field and passes on clean values", async () => {
  const record = { documentId: D, documentType: "identity_document", documentTypeLabel: "ID", classification: "RESTRICTED", title: "Passport", createdAt: version.createdAt, currentVersion: null, latestVersion: version, versions: [version], links: [] };
  await withApp(async ({ post, calls }) => {
    const bad = [
      [{ ...body, extra: 1 }, "extra"], [{ ...body, title: " " }, "title"], [{ ...body, title: "a\u202eb" }, "title"],
      [{ ...body, link: { linked_type: "ACCOUNT", linked_id: "1" } }, "link.linked_type"], [{ ...body, link: "x" }, "link"],
      [{ ...body, link: { ...body.link, tenant_id: T } }, "link.tenant_id"],
      [{ ...body, version: { original_name: ".." } }, "version.original_name"],
      [{ ...body, version: { original_name: "a", expiry_date: "2027-02-30" } }, "version.expiry_date"],
      [{ ...body, version: { original_name: "a", issue_date: "2027-02-02", expiry_date: "2027-02-01" } }, "version.expiry_date"]
    ];
    for (const [payload, field] of bad) {
      const res = await post(payload);
      assert.equal(res.status, 400, field);
      assert.equal(res.json.error.details[0].field, field);
    }
    assert.equal((await post(body, { "idempotency-key": "" })).json.error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
    assert.deepEqual(calls, []);

    const res = await post({ ...body, version: { original_name: "C:\\scans\\id.pdf" } });
    assert.equal(res.status, 201);
    assert.equal(res.json.current_version, null);
    matches(res.json, "Document");
    assert.equal(calls[0][3].originalName, "id.pdf");
    // JSON routes keep their small limit, and say so properly.
    assert.equal((await post({ ...body, title: "x".repeat(70_000) })).status, 413);
  }, { service: { create: async () => ({ ok: true, value: record, replayed: false }) } });
});

test("settings: off by default, and never half on", () => {
  const read = (settings, from) => documentsFromEnv(settings, createS3DocumentStore, from);
  assert.equal(read({}), undefined);
  assert.equal(read({ TOVARYN_DOCUMENTS: "off" }), undefined);
  const files = { key: `k1:${Buffer.alloc(32, 7).toString("base64")}\n`, id: "test\n", secret: "test-only\n" };
  const env = {
    TOVARYN_DOCUMENTS: "on", DATABASE_URL: "postgres://x", TOVARYN_DOCUMENT_KEYS_FILE: "key",
    TOVARYN_DOCUMENT_STORE_ENDPOINT: "http://127.0.0.1:7070", TOVARYN_DOCUMENT_STORE_BUCKET: "documents",
    TOVARYN_DOCUMENT_STORE_ACCESS_KEY_FILE: "id", TOVARYN_DOCUMENT_STORE_SECRET_KEY_FILE: "secret"
  };
  const readFile = (name) => { if (files[name] === undefined) throw new Error("no such file"); return files[name]; };
  assert.equal(read(env, readFile).keys.current, "k1");
  for (const name of Object.keys(env)) {
    const partial = { ...env, [name]: name === "TOVARYN_DOCUMENTS" ? "yes" : "" };
    assert.throws(() => read(partial, readFile), DocumentsConfigError, name);
  }
  assert.throws(() => read({ ...env, TOVARYN_DOCUMENT_STORE_ENDPOINT: "http://storage:7070" }, readFile), /HTTPS/);
  assert.throws(() => read({ ...env, TOVARYN_DOCUMENT_KEYS_FILE: "secret" }, readFile), (error) => !error.message.includes("test-only"));
});

test("uploads stop when the disk is nearly full, or its free space cannot be read", async () => {
  const files = { key: `k1:${Buffer.alloc(32, 7).toString("base64")}`, id: "test", secret: "test-only" };
  const env = {
    TOVARYN_DOCUMENTS: "on", DATABASE_URL: "postgres://x", TOVARYN_DOCUMENT_KEYS_FILE: "key",
    TOVARYN_DOCUMENT_STORE_ENDPOINT: "http://127.0.0.1:7070", TOVARYN_DOCUMENT_STORE_BUCKET: "documents",
    TOVARYN_DOCUMENT_STORE_ACCESS_KEY_FILE: "id", TOVARYN_DOCUMENT_STORE_SECRET_KEY_FILE: "secret"
  };
  const space = (extra) => documentsFromEnv({ ...env, ...extra }, createS3DocumentStore, (name) => files[name]).space;
  assert.equal(space({}), undefined);
  assert.equal(await hasRoom(undefined), true); // storage elsewhere looks after itself
  assert.equal(space({ TOVARYN_DOCUMENT_SPACE_PATH: "/" }).minFreeBytes, 20e9);
  assert.equal(await hasRoom({ ...space({ TOVARYN_DOCUMENT_SPACE_PATH: "/" }), minFreeBytes: 1 }), true);
  assert.equal(await hasRoom(space({ TOVARYN_DOCUMENT_SPACE_PATH: "/", TOVARYN_DOCUMENT_MIN_FREE_GB: "99999" })), false);
  assert.equal(await hasRoom(space({ TOVARYN_DOCUMENT_SPACE_PATH: "/no/such/place" })), false);
  for (const wrong of ["0", "-1", "20GB"]) assert.throws(() => space({ TOVARYN_DOCUMENT_SPACE_PATH: "/", TOVARYN_DOCUMENT_MIN_FREE_GB: wrong }), DocumentsConfigError);

  await withApp(async ({ send }) => {
    const res = await send("PUT", CONTENT, { headers: { "content-type": "application/pdf" }, body: Buffer.from("%PDF-1.7 x") });
    assert.equal(res.status, 503);
    assert.equal(res.json.error.code, "BANKOS_DOCUMENT_STORAGE_FULL");
  }, { service: { storeContent: async () => ({ ok: false, error: { code: "storage_full", message: "Storage is nearly full." } }) } });
});

const ONE = `/api/v1/tenants/${T}/documents/${D}`;
const LINK = { linkId: V, linkedType: "CASE", linkedId: D, addedBySubject: "staff-1", addedAt: version.createdAt, removedAt: null };
const summary = {
  documentId: D, documentType: "letter", documentTypeLabel: "Letter", classification: "CONFIDENTIAL", title: "Letter",
  createdAt: version.createdAt, currentVersion: null, latestVersion: version
};
const json = (payload, headers = {}) => ({ headers: { "content-type": "application/json", "idempotency-key": "key-12345678", ...headers }, body: JSON.stringify(payload) });
const fetchFile = async (port, path, init = {}) => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { authorization: "Bearer x" }, ...init });
  return { status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) };
};

test("each action needs its own permission", async () => {
  const actions = [
    ["GET", `/api/v1/tenants/${T}/documents`, "view"], ["GET", ONE, "view"], ["GET", CONTENT, "view"], ["POST", `${ONE}/versions`, "upload"],
    ["POST", `${ONE}/versions/${V}/verify`, "verify"], ["POST", `${ONE}/versions/${V}/reject`, "verify"],
    ["POST", `${ONE}/links`, "link"], ["POST", `${ONE}/links/${V}/remove`, "link"]
  ];
  const allowed = { operations_officer: ["view", "upload", "link"], operations_manager: ["view", "upload", "link", "verify"], compliance_officer: ["view", "verify"] };
  for (const [role, can] of Object.entries(allowed)) {
    await withApp(async ({ send, calls }) => {
      for (const [method, path, permission] of actions) {
        const before = calls.length;
        const status = (await send(method, path, method === "POST" ? json({ wrong: 1 }) : { })).status;
        if (can.includes(permission)) assert.notEqual(status, 403, `${role} ${path}`);
        else assert.deepEqual([status, calls.length], [403, before], `${role} ${path}`);
      }
    }, { role: `staff.${role}`, service: { list: async () => ({ ok: true, value: { items: [], nextCursor: null } }), readContent: async () => ({ ok: false, error: { code: "not_found", message: "" } }) } });
  }
});

test("a download is an attachment that cannot run, named for what it really is", async () => {
  const name = 'Zo\u00eb "id"\'s.exe';
  await withApp(async ({ port, calls }) => {
    const res = await fetchFile(port, CONTENT);
    assert.equal(res.status, 200);
    assert.deepEqual(res.bytes, PDF);
    const header = (key) => res.headers.get(key);
    assert.equal(header("content-disposition"), `attachment; filename="Zo_ _id_'s.exe.pdf"; filename*=UTF-8''Zo%C3%AB%20%22id%22%27s.exe.pdf`);
    assert.deepEqual([header("content-type"), header("content-length"), header("x-content-type-options"), header("cache-control"), header("etag")], ["application/pdf", String(PDF.length), "nosniff", "no-store", null]);
    assert.match(header("content-security-policy"), /default-src 'none'; sandbox/);
    assert.deepEqual(calls[0].slice(2, 5), [T, D, V]);
  }, { service: { readContent: async () => ({ ok: true, value: { bytes: PDF, mediaType: "application/pdf", originalName: name } }) } });
});

test("download refusals are plain errors with no file", async () => {
  for (const [code, status, wire] of [["not_found", 404, "BANKOS_DOCUMENT_NOT_FOUND"], ["restricted", 403, "BANKOS_AUTH_PERMISSION_DENIED"], ["invalid_state", 409, "BANKOS_INVALID_STATE"], ["file_unreadable", 503, "BANKOS_DOCUMENT_UNREADABLE"]]) {
    const logs = [];
    await withApp(async ({ send }) => {
      const res = await send("GET", CONTENT);
      assert.deepEqual([res.status, res.json.error.code, res.headers.get("content-disposition")], [status, wire, null]);
    }, { logs, service: { readContent: async () => ({ ok: false, error: { code, message: "no" } }) } });
    assert.equal(logs.some(([event, fields]) => event === "document_alert" && fields.alert === "file_not_opened"), code === "file_unreadable");
  }
  await withApp(async ({ send }) => assert.equal((await send("GET", CONTENT)).status, 503), { service: { readContent: async () => { throw new DocumentStoreError("unavailable", "down"); } } });
});

test("only four files are opened at once, and the places are given back", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let started = 0;
  await withApp(async ({ port }) => {
    const four = [1, 2, 3, 4].map(() => fetchFile(port, CONTENT));
    while (started < 4) await new Promise((resolve) => setTimeout(resolve, 5));
    const fifth = await fetchFile(port, CONTENT);
    assert.deepEqual([fifth.status, fifth.headers.get("retry-after")], [429, "5"]);
    release();
    assert.deepEqual((await Promise.all(four)).map((res) => res.status), [200, 200, 200, 200]);
    assert.equal((await fetchFile(port, CONTENT)).status, 200);
  }, { service: { readContent: async () => { started += 1; await gate; return { ok: true, value: { bytes: PDF, mediaType: "application/pdf", originalName: "a.pdf" } }; } } });
});

test("lists and single documents match the published contract", async () => {
  await withApp(async ({ send, calls }) => {
    const list = await send("GET", `/api/v1/tenants/${T}/documents?linked_type=CASE&linked_id=${D.toUpperCase()}&check_state=VERIFIED&expires_before=2027-01-01&limit=5`);
    matches(list.json, "DocumentPage");
    matches(list.json.items[0], "DocumentSummary");
    assert.deepEqual(calls[0][3], { link: { linkedType: "CASE", linkedId: D }, documentType: null, checkState: "VERIFIED", expiresBefore: "2027-01-01", limit: 5, cursor: null });
    const next = await send("GET", `/api/v1/tenants/${T}/documents?cursor=${list.json.next_cursor}`);
    assert.equal(next.status, 200);
    assert.deepEqual(calls[1][3].cursor, { at: version.createdAt, id: D });
    const one = await send("GET", ONE);
    matches(one.json, "Document");
    matches(one.json.versions[0], "DocumentVersion");
    assert.deepEqual(one.json.versions[0].same_file_as, []);
    matches(one.json.links[0], "DocumentLink");
  }, { service: {
    list: async () => ({ ok: true, value: { items: [summary], nextCursor: { at: version.createdAt, id: D } } }),
    get: async () => ({ ...summary, versions: [{ ...version, sameFileAs: [] }], links: [LINK] })
  } });
});

test("bad questions are refused before anything is looked up", async () => {
  await withApp(async ({ send, calls }) => {
    for (const query of ["linked_type=CASE", "linked_id=1", "linked_type=FILE&linked_id=1", "check_state=OK", "expires_before=2027-02-30", "limit=0", "limit=201", "limit=x", "cursor=nope", "colour=red", "document_type=a&document_type=b"]) {
      assert.equal((await send("GET", `/api/v1/tenants/${T}/documents?${query}`)).status, 400, query);
    }
    assert.equal((await send("GET", `/api/v1/tenants/${T}/documents/not-an-id`)).status, 404);
    for (const [path, payload] of [
      ["versions", {}], ["versions", { original_name: "a", expiry_date: "tomorrow" }], [`versions/${V}/reject`, {}], [`versions/${V}/reject`, { reason: "  " }],
      [`versions/${V}/verify`, { note: 5 }], ["links", { linked_type: "CASE" }], ["links", { linked_type: "CASE", linked_id: "a b" }], [`links/${V}/remove`, { reason: "x".repeat(1001) }], ["links", [1]]
    ]) assert.equal((await send("POST", `${ONE}/${path}`, json(payload))).status, 400, `${path} ${JSON.stringify(payload)}`);
    assert.equal((await send("POST", `${ONE}/versions/nope/verify`, json({}))).status, 404);
    assert.equal((await send("POST", `${ONE}/versions/${V}/verify`, { headers: { "content-type": "application/json" }, body: "{}" })).json.error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
    assert.deepEqual(calls, []);
  }, { role: "staff.platform_administrator" });
});

test("changes pass on exactly what was asked, and conflicts are named", async () => {
  await withApp(async ({ send, calls }) => {
    assert.equal((await send("POST", `${ONE}/versions/${V}/verify`, json({ note: " Seen " }))).status, 200);
    assert.deepEqual(calls.at(-1)[5], { state: "VERIFIED", reason: "Seen" });
    assert.equal((await send("POST", `${ONE}/versions`, json({ original_name: "../b.pdf" }))).status, 201);
    assert.deepEqual(calls.at(-1)[4], { originalName: "b.pdf", issueDate: null, expiryDate: null });
    const linked = await send("POST", `${ONE}/links`, json({ linked_type: "REQUEST", linked_id: D.toUpperCase() }));
    assert.equal(linked.status, 201);
    assert.deepEqual(calls.at(-1)[4], { linkedType: "REQUEST", linkedId: D });
    matches(linked.json, "DocumentLink");
    const [a, b] = [calls.at(-1)[5].fingerprint, (await send("POST", `${ONE.replace(D, V)}/links`, json({ linked_type: "REQUEST", linked_id: D.toUpperCase() })), calls.at(-1)[5].fingerprint)];
    assert.notEqual(a, b, "the same key for another document is a different request");
    assert.equal((await send("POST", `${ONE}/versions/${V}/reject`, json({ reason: "Blurred" }))).json.error.code, "BANKOS_DOCUMENT_OWN_UPLOAD");
  }, { role: "staff.platform_administrator", service: {
    link: async () => ({ ok: true, value: LINK, replayed: false }),
    decide: async (...args) => (args[4].state === "REJECTED" ? { ok: false, error: { code: "own_upload", message: "no" } } : { ok: true, value: version, replayed: false })
  } });
});
