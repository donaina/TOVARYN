// The document screens and the proxy rules for files (issue #197), rendered
// against the real API routes. Only the document service is held in memory.

import test from "node:test";
import assert from "node:assert/strict";

import { applyCaseCommand } from "../../apps/api/src/domain/case.ts";
import { documentTransfer, FORWARDED_RESPONSE_HEADERS, MAX_BODY_BYTES, readBody } from "../../apps/web/lib/server/session.ts";
import { kindOf, nameFrom } from "../../apps/web/lib/documents.ts";
import { SESSION, verifierFor, withPage } from "./support/page-harness.mjs";

const AT = "2026-12-30T10:00:00.000Z";
const CASE_ID = "33333333-0000-0000-0000-000000000003";
const DOC = "44444444-0000-0000-0000-000000000001";
const id = (n) => `55555555-0000-0000-0000-${String(n).padStart(12, "0")}`;
const PDF = Buffer.from("%PDF-1.7 made up");
const OFFICER = ["case.view", "case.comment", "case.evidence", "staff.view", "document.view", "document.upload", "document.link"];
const MANAGER = [...OFFICER, "document.verify", "document.view_restricted"];
const TYPES = [
  { code: "signed_form", label: "Signed form", classification: "CONFIDENTIAL", expiryRule: "NONE" },
  { code: "identity_document", label: "Identity document", classification: "RESTRICTED", expiryRule: "REQUIRED" }
];

const version = (n, overrides = {}) => ({
  versionId: id(n), versionNumber: n, originalName: `form-${n}.pdf`, issueDate: null, expiryDate: null, contentState: "AVAILABLE",
  checkState: "UNVERIFIED", mediaType: "application/pdf", sizeBytes: 2048, uploadedBySubject: "staff-1", createdAt: AT,
  scannedAt: AT, checkedBySubject: null, checkedAt: null, checkReason: null, sameFileAs: [], ...overrides
});
const link = (n, linkedType, linkedId, removedAt = null) => ({ linkId: id(n), linkedType, linkedId, addedBySubject: "staff-1", addedAt: AT, removedAt });
/** Versions are given newest first, as the API lists them. */
const documentOf = (versions, overrides = {}) => ({
  documentId: DOC, documentType: "signed_form", documentTypeLabel: "Signed form", classification: "CONFIDENTIAL", title: "Complaint form",
  createdAt: AT, versions, currentVersion: versions.find((v) => v.contentState === "AVAILABLE") ?? null, latestVersion: versions[0],
  links: [link(90, "CASE", CASE_ID)], ...overrides
});
const ok = (value, replayed = false) => ({ ok: true, value, replayed });

function setup(document, { permissions = MANAGER, types = TYPES, session = SESSION, ...overrides } = {}) {
  const live = { document, list: document === null ? [] : [document], calls: [] };
  const log = (name, answer) => async (...args) => {
    live.calls.push([name, ...args]);
    return overrides[name] ? overrides[name](live, ...args) : answer(...args);
  };
  const verifier = verifierFor(permissions, session);
  const state = {
    caseId: CASE_ID, tenantId: SESSION.tenantId, caseType: "CUSTOMER_COMPLAINT", status: "NEW", priority: "NORMAL", summary: "Duplicate debit reported",
    assigneeSubject: null, customerReference: null, resolutionNote: null, openedBySubject: "staff-1", openedAt: AT, updatedAt: AT,
    slaDueAt: null, resolvedAt: null, closedAt: null, version: 0
  };
  const view = () => ({ state, linkedRequestIds: [] });
  const evidence = [];
  return {
    live,
    session,
    evidence,
    api: {
      documents: {
        verifier,
        service: {
          listTypes: log("listTypes", async () => types),
          list: log("list", async () => ok({ items: live.list, nextCursor: null })),
          get: log("get", async () => live.document),
          findUpload: log("findUpload", async () => live.document.latestVersion),
          create: log("create", async (_p, _t, body) => {
            live.document = documentOf([version(1, { contentState: "AWAITING_CONTENT", originalName: body.originalName })], { title: body.title });
            live.list = [live.document];
            return ok(live.document);
          }),
          addVersion: log("addVersion", async (_p, _t, _d, body) => {
            const next = version(live.document.versions.length + 1, { contentState: "AWAITING_CONTENT", originalName: body.originalName });
            live.document = documentOf([next, ...live.document.versions]);
            return ok(next);
          }),
          storeContent: log("storeContent", async () => {
            const [first, ...rest] = live.document.versions;
            live.document = documentOf([{ ...first, contentState: "SCANNING" }, ...rest], { title: live.document.title });
            live.list = [live.document];
            return ok(live.document.latestVersion);
          }),
          readContent: log("readContent", async () => ok({ bytes: PDF, mediaType: "application/pdf", originalName: "fórm" })),
          decide: log("decide", async (p, _t, _d, versionId, decision) => {
            live.document = documentOf(live.document.versions.map((v) => v.versionId === versionId
              ? { ...v, checkState: decision.state, checkReason: decision.reason, checkedBySubject: p.subject, checkedAt: AT } : v));
            return ok(live.document.versions.find((v) => v.versionId === versionId));
          }),
          link: log("link", async (_p, _t, _d, target) => {
            const added = link(91, target.linkedType, target.linkedId);
            live.document = { ...live.document, links: [...live.document.links, added] };
            return ok(added);
          }),
          unlink: log("unlink", async (_p, _t, _d, linkId) => {
            const links = live.document.links.map((l) => (l.linkId === linkId ? { ...l, removedAt: AT } : l));
            live.document = { ...live.document, links };
            return ok(links.find((l) => l.linkId === linkId));
          })
        }
      },
      cases: {
        verifier,
        service: {
          list: async () => ({ cases: [view()], nextCursor: null }),
          get: async () => view(),
          command: async (_p, _t, _id, command) => applyCaseCommand(state, command),
          listComments: async () => ({ comments: [], nextCursor: null }),
          listEvidence: async () => ({ evidence: [...evidence], nextCursor: null }),
          addEvidence: async (_p, tenantId, caseId, input) => {
            const entry = {
              tenantId, caseId, evidenceId: id(80 + evidence.length), note: null, documentId: input.documentVersionId ? DOC : null, documentVersionId: null,
              ...input, addedBySubject: "staff-1", addedAt: AT
            };
            evidence.push(entry);
            return { ok: true, evidence: entry };
          }
        }
      }
    }
  };
}
const named = (live, name) => live.calls.filter(([n]) => n === name);
const casePage = (s) => ({ ...s, page: "cases/(work)/[caseId]", params: { caseId: CASE_ID } });
const documentPage = (s) => ({ ...s, page: "documents/[documentId]", params: { documentId: DOC } });
const CHECKER = { ...SESSION, subject: "staff-2", username: "bola.checker" };

// ── The proxy ────────────────────────────────────────────────────────────────

test("only a document's own file may be large, and only its download may name a file", async () => {
  const content = `/api/v1/tenants/t/documents/${DOC}/versions/${id(1)}/content`;
  assert.equal(documentTransfer("PUT", content), "upload");
  assert.equal(documentTransfer("GET", content), "download");
  for (const [method, path] of [["POST", content], ["PUT", `${content}/x`], ["PUT", "/api/v1/tenants/t/cases"], ["GET", `/api/v1/tenants/t/documents/${DOC}`], ["PUT", `/api/v1/x${content}`]]) {
    assert.equal(documentTransfer(method, path), null, `${method} ${path}`);
  }
  assert.ok(!FORWARDED_RESPONSE_HEADERS.includes("content-disposition"));
});

test("a body over the limit is refused, declared or not, and a stalled one does not hold on", async () => {
  const body = (size, headers = {}) => ({ headers: new Headers(headers), body: new Blob([new Uint8Array(size)]).stream() });
  assert.equal((await readBody(body(MAX_BODY_BYTES), MAX_BODY_BYTES)).byteLength, MAX_BODY_BYTES);
  assert.equal(await readBody(body(MAX_BODY_BYTES + 1), MAX_BODY_BYTES), "too_large");
  let read = false;
  const declared = { headers: new Headers({ "content-length": "65537" }), get body() { read = true; return null; } };
  assert.equal(await readBody(declared, MAX_BODY_BYTES), "too_large");
  assert.equal(read, false, "refused before reading");
  assert.equal((await readBody({ headers: new Headers(), body: null }, 10)).byteLength, 0);

  const stalled = new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(3)) });
  assert.equal(await readBody({ headers: new Headers(), body: stalled }, 10, 20), "incomplete", "never passed on as if it were whole");
  const broken = new ReadableStream({ start: (c) => c.error(new Error("cut off")) });
  assert.equal(await readBody({ headers: new Headers(), body: broken }, 10), "incomplete");
});

test("the kind of file comes from its content, and a download keeps the API's name", async () => {
  assert.equal(await kindOf(new Blob([PDF])), "application/pdf");
  assert.equal(await kindOf(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])])), "image/jpeg");
  assert.equal(await kindOf(new Blob(["<html>"])), null);
  assert.equal(await kindOf(new Blob([])), null);
  assert.equal(nameFrom(`attachment; filename="f_rm.pdf"; filename*=UTF-8''f%C3%B3rm.pdf`, "x"), "fórm.pdf");
  for (const odd of [null, "attachment", "attachment; filename*=UTF-8''%E0%A4%A"]) assert.equal(nameFrom(odd, "x"), "x");
});

// ── Documents on a record ────────────────────────────────────────────────────

test("switched off, a case looks as it did before", async () => {
  const s = setup(null);
  delete s.api.documents;
  await withPage(casePage(s), async ({ see, shows, el, fill, click }) => {
    await see("No evidence yet.");
    await shows("#reference");
    assert.equal(el.querySelector("#documents"), null);
    assert.equal(el.querySelector("#evidence_where"), null);
    await fill("#reference", "DOC-1");
    await fill("#title", "Statement");
    await click("Add evidence");
    await see("Statement (DOC-1)");
  });
});

test("someone without access to documents never asks for them", async () => {
  const s = setup(null, { permissions: ["case.view", "staff.view"] });
  await withPage(casePage(s), async ({ see, el }) => {
    await see("No evidence yet.");
    assert.equal(el.querySelector("#documents"), null);
  });
  assert.equal(s.live.calls.length, 0);
});

test("a document is added to a case, and its scan result appears without a reload", async () => {
  const s = setup(null);
  await withPage(casePage(s), async ({ see, seeLater, fill, choose, click, el }) => {
    await see("No documents yet.");
    await click("Add document");
    await see("Choose what kind of document it is.");
    await fill("#document_type", "signed_form");
    await fill("#document_title", "Signed complaint");
    await click("Add document");
    await see("Choose a file first.");
    await choose("#document_file", "page.pdf", Buffer.from("<html>"));
    await click("Add document");
    await see("not a PDF, JPEG or PNG");
    assert.equal(named(s.live, "create").length, 0, "nothing was recorded for a file that cannot be sent");

    await choose("#document_file", "form.pdf", PDF);
    await click("Add document");
    await see("“Signed complaint” was added");
    await see("Being checked for viruses");
    assert.equal(el.querySelector("#document_title").value, "", "the form is ready for the next one");

    s.live.document = documentOf([version(1)], { title: "Signed complaint" });
    s.live.list = [s.live.document];
    await seeLater("Ready");
  });
  const [, , , body] = named(s.live, "create")[0];
  assert.deepEqual(body.link, { linkedType: "CASE", linkedId: CASE_ID });
  assert.deepEqual([body.originalName, body.expiryDate], ["form.pdf", null]);
  const stored = named(s.live, "storeContent")[0][5];
  assert.deepEqual([Buffer.from(stored.bytes), stored.mediaType], [PDF, "application/pdf"]);
});

test("sending again after storage failed reuses the same record", async () => {
  let failed = false;
  const s = setup(null, {
    storeContent: async (live) => {
      if (!failed) {
        failed = true;
        throw Object.assign(new Error("synthetic"), { name: "DocumentStoreError", type: "unavailable" });
      }
      return ok({ ...live.document.latestVersion, contentState: "SCANNING" });
    }
  });
  await withPage(casePage(s), async ({ see, fill, choose, click, el, requests }) => {
    await see("No documents yet.");
    await fill("#document_type", "signed_form");
    await fill("#document_title", "Signed complaint");
    await choose("#document_file", "form.pdf", PDF);
    await click("Add document");
    await see("temporarily unavailable");
    assert.equal(el.querySelector("#document_title").value, "Signed complaint", "what was typed stays");
    await click("Add document");
    await see("“Signed complaint” was added");
    const keys = requests.filter((r) => r.method === "POST" && r.path.endsWith("/documents")).map((r) => r.key);
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1]);
  });
});

test("a kind that expires asks for the date, and a restricted one says so", async () => {
  const s = setup(null);
  await withPage(casePage(s), async ({ see, fill, choose, click, el }) => {
    await see("No documents yet.");
    assert.equal(el.querySelector("#document_expires"), null);
    await fill("#document_type", "identity_document");
    await see("only you and a few colleagues");
    await fill("#document_title", "Passport");
    await choose("#document_file", "id.pdf", PDF);
    await click("Add document");
    await see("needs its expiry date");
    await fill("#document_issued", "2030-01-02");
    await fill("#document_expires", "2030-01-01");
    await click("Add document");
    await see("The expiry date is before the issue date.");
    await fill("#document_expires", "2035-01-01");
    await click("Add document");
    await see("“Passport” was added");
  });
  const [, , , body] = named(s.live, "create")[0];
  assert.deepEqual([body.issueDate, body.expiryDate], ["2030-01-02", "2035-01-01"]);
});

test("with no approved kinds there is an explanation and no form", async () => {
  await withPage(casePage(setup(null, { types: [] })), async ({ see, el }) => {
    await see("has not approved any kinds of document yet");
    assert.equal(el.querySelector("#document_file"), null);
  });
});

test("someone who may look but not add is offered no upload", async () => {
  const s = setup(documentOf([version(1)]), { permissions: ["case.view", "document.view", "staff.view"] });
  await withPage(casePage(s), async ({ see, el }) => {
    await see("Complaint form");
    assert.ok(el.querySelector(`a[href="/documents/${DOC}?from=${encodeURIComponent(`CASE:${CASE_ID}`)}"]`));
    assert.equal(el.querySelector("#document_file"), null);
  });
});

test("case evidence names the exact version, and can be downloaded from the case", async () => {
  const s = setup(documentOf([version(2, { contentState: "SCANNING" }), version(1)]));
  await withPage(casePage(s), async ({ see, fill, click, el, saves, requests }) => {
    await see("Replacement: being checked for viruses");
    await click("Add evidence");
    await see("Choose a document first.");
    await fill("#evidence_document", DOC);
    assert.equal(el.querySelector("#title").value, "Complaint form", "the title is suggested");
    await click("Add evidence");
    await click("Download this file");
    await see("Download this file");
    for (let i = 0; i < 50 && saves.length === 0; i++) await see("Evidence");
    assert.equal(saves[0].name, "fórm.pdf");
    const sent = requests.find((r) => r.path.endsWith("/evidence") && r.method === "POST").body;
    assert.deepEqual(sent, { document_version_id: id(1), title: "Complaint form" });
    assert.ok(!el.textContent.includes(id(1)), "no raw ID is shown as the reference");
    await fill("#evidence_where", "elsewhere");
    await fill("#reference", "BOX-7");
    await fill("#title", "Paper original");
    await click("Add evidence");
    await see("Paper original (BOX-7)");
  });
  assert.equal(named(s.live, "readContent")[0][4], id(1));
});

// ── One document ─────────────────────────────────────────────────────────────

test("a second person verifies a file, with the words that it approves nobody", async () => {
  const s = setup(documentOf([version(1)]), { session: CHECKER });
  await withPage(documentPage(s), async ({ see, fill, click, button, el }) => {
    await see("This does not approve the customer.");
    assert.ok(el.querySelector(`a.back[href="/cases/${CASE_ID}"]`));
    await click("Reject file");
    await see("Say why you are rejecting it first.");
    await fill("#check_note", "Matches the original");
    await click("Mark as verified");
    await see("Verified byYou");
    await see("Matches the original");
    assert.equal(button("Mark as verified"), undefined);
    assert.ok(button("Reject file"), "a mistake can still be corrected");
    await fill("#check_note", "Wrong person");
    await click("Reject file");
    await see("that is final");
    assert.equal(button("Reject file"), undefined);
  });
  assert.deepEqual(named(s.live, "decide").map((c) => c[5]), [
    { state: "VERIFIED", reason: "Matches the original" }, { state: "REJECTED", reason: "Wrong person" }
  ]);
});

for (const [who, document, options, words] of [
  ["the uploader", documentOf([version(1)]), {}, "You uploaded this file, so someone else must check it."],
  ["someone without the role", documentOf([version(1)]), { session: CHECKER, permissions: OFFICER }, "Someone whose role includes checking documents"]
]) {
  test(`${who} is not offered the check`, async () => {
    await withPage(documentPage(setup(document, options)), async ({ see, button }) => {
      await see(words);
      assert.equal(button("Mark as verified"), undefined);
      assert.equal(button("Reject file"), undefined);
      assert.ok(button("Download"));
    });
  });
}

test("when someone else decided first, the page says so and shows their decision", async () => {
  const s = setup(documentOf([version(1)]), {
    session: CHECKER,
    decide: async (live) => {
      live.document = documentOf([version(1, { checkState: "REJECTED", checkedBySubject: "staff-3", checkedAt: AT, checkReason: "Blurred" })]);
      return { ok: false, error: { code: "invalid_state", message: "Someone else has just decided on this file. Reload to see it." } };
    }
  });
  await withPage(documentPage(s), async ({ see, click }) => {
    await click("Mark as verified");
    await see("Someone else has just decided");
    await see("Rejected byChidi Lead");
  });
});

test("an expired document is called expired and can only be rejected", async () => {
  const s = setup(documentOf([version(1, { expiryDate: "2020-01-01" })]), { session: CHECKER });
  await withPage(documentPage(s), async ({ see, button, shows }) => {
    await see("so it can only be rejected");
    assert.match((await shows(".tiles .late")).textContent, /^Expired /);
    assert.equal(button("Mark as verified"), undefined);
  });
});

for (const [state, words] of [
  ["AWAITING_CONTENT", "The file has not arrived"], ["SCANNING", "This page updates by itself"], ["QUARANTINED", "do not open the original"],
  ["REFUSED", "Ask for a copy without a password"], ["ABANDONED", "Send it again"]
]) {
  test(`${state}: the page says what to do next and offers no download or check`, async () => {
    const s = setup(documentOf([version(1, { contentState: state })]), { session: CHECKER });
    await withPage(documentPage(s), async ({ see, shows, button }) => {
      await shows(`[data-state=${state}]`);
      await see(words);
      for (const label of ["Download", "Mark as verified", "Reject file"]) assert.equal(button(label), undefined, label);
      await shows("#version_file"); // A new version is always the way out.
    });
  });
}

test("a replacement leaves the old file in use, and the earlier check does not carry over", async () => {
  const s = setup(documentOf([version(1, { checkState: "VERIFIED", checkedBySubject: "staff-2", checkedAt: AT })]));
  await withPage(documentPage(s), async ({ see, seeLater, shows, choose, click, button }) => {
    await see("Someone else has checked the file you uploaded.");
    await shows("#version_file");
    await choose("#version_file", "clear.pdf", PDF);
    await click("Send file");
    await see("The file was sent.");
    await see("Replacement: being checked for viruses");
    await see("the file below stays in use");
    await see("Version 1, in use");

    const [first, ...rest] = s.live.document.versions;
    s.live.document = documentOf([{ ...first, contentState: "AVAILABLE" }, ...rest]);
    await seeLater("Version 2, in use");
    await see("An earlier file was verified. That does not cover this one");
    assert.ok(button("Download version 1"), "the old file stays readable");
  });
});

test("a refused download is said on the page and nothing is saved", async () => {
  const s = setup(documentOf([version(1)]), {
    readContent: async () => ({ ok: false, error: { code: "file_unreadable", message: "The stored file is missing or has been changed, so it was not sent. Tell your administrator." } })
  });
  await withPage(documentPage(s), async ({ click, see, saves }) => {
    await click("Download");
    await see("so it was not sent");
    assert.equal(saves.length, 0);
  });
});

test("an officer sees that a restricted file by a colleague is not theirs to open", async () => {
  const s = setup(documentOf([version(2, { uploadedBySubject: "staff-3" }), version(1)], { classification: "RESTRICTED" }), { permissions: OFFICER });
  await withPage(documentPage(s), async ({ see, button }) => {
    await see("This file is restricted and someone else uploaded it");
    assert.equal(button("Download"), undefined);
    assert.ok(button("Download version 1"), "their own upload stays open to them");
  });
});

test("records are linked and unlinked with a reason, but the last link stays", async () => {
  const s = setup(documentOf([version(1)]));
  await withPage(documentPage(s), async ({ see, click, fill, button, el }) => {
    await see("Duplicate debit reported");
    assert.equal(button("Remove link"), undefined);
    await click("Link document");
    await see("Give the case to link to.");
    await fill("#link_id", id(7));
    await click("Link document");
    await click("Remove link");
    await click("Remove this link");
    await see("Say why you are removing the link first.");
    await fill("#unlink_reason", "Wrong case");
    await click("Remove this link");
    await see("Removed links");
    assert.equal(button("Remove link"), undefined);
    assert.equal(el.querySelector("#link_id").value, "");
  });
  assert.deepEqual(named(s.live, "link")[0][4], { linkedType: "CASE", linkedId: id(7) });
  assert.equal(named(s.live, "unlink")[0][5], "Wrong case");
});

test("a document this person cannot open looks like one that does not exist", async () => {
  await withPage(documentPage(setup(null)), async ({ see }) => { await see("Document not found"); });
});
