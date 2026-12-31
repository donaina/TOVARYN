"use client";

// One document: its file, who checked it, earlier versions and linked records.

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { useCustomerNames } from "@/components/customer-names";
import { Download, Expiry, FILE_STATES, UploadForm, checkedText, useDocumentTypes, useRecheck } from "@/components/documents";
import { useAttempt, useLoad, useStaff } from "@/components/hooks";
import { useColleagues, type Colleagues } from "@/components/staff";
import { Alert, Field, Pair, Sign, Tile, errorText, isSignedOut } from "@/components/ui";
import { getCase, getOperationalRequest, requestTypeLabel } from "@/lib/api";
import {
  addDocumentVersion,
  checkDocument,
  getDocument,
  linkDocument,
  unlinkDocument,
  type DocumentDetail,
  type DocumentLink,
  type DocumentVersion,
  type RecordType,
} from "@/lib/documents";
import { day, when, words } from "@/lib/format";

const RECORDS: Record<RecordType, { label: string; href: string; needs: string; id: string }> = {
  CASE: { label: "Case", href: "/cases/", needs: "case.view", id: "Case ID" },
  CUSTOMER: { label: "Customer", href: "/customers/", needs: "customer.read", id: "Customer number" },
  REQUEST: { label: "Request", href: "/operational-requests/", needs: "request.view", id: "Request ID" }
};
const KINDS: Record<string, string> = { "application/pdf": "PDF", "image/jpeg": "JPEG photo", "image/png": "PNG picture" };
const SLOW_SCAN_MS = 15 * 60_000;

const hrefOf = (link: { linked_type: RecordType; linked_id: string }) => `${RECORDS[link.linked_type].href}${encodeURIComponent(link.linked_id)}`;

function size(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Sends one change to this document, then shows what is stored now. */
function useChange(reload: () => Promise<void>) {
  const router = useRouter();
  const attempt = useAttempt();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (command: unknown, send: (_key: string) => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await send(attempt.keyFor(command));
      attempt.done();
      await reload().catch(() => {});
      return true;
    } catch (err) {
      if (isSignedOut(err)) {
        router.push("/login");
        return false;
      }
      setError(errorText(err, "This was not saved. Try again."));
      // Someone else may have acted first, so show how things stand.
      if ((err as { status?: number }).status === 409) await reload().catch(() => {});
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error, setError };
}

function Check({ document, version, tenantId, colleagues, reload }: {
  document: DocumentDetail; version: DocumentVersion; tenantId: string; colleagues: Colleagues; reload: () => Promise<void>;
}) {
  const { subject, can } = useStaff();
  const [note, setNote] = useState("");
  const { run, busy, error, setError } = useChange(reload);
  const verified = version.check_state === "VERIFIED";
  const rejected = version.check_state === "REJECTED";
  const mine = version.uploaded_by_subject === subject;
  const allowed = can("document.verify") && (document.classification !== "RESTRICTED" || can("document.view_restricted"));

  let closed: string | null = null;
  if (rejected) closed = "This file was rejected, and that is final. Replace it with a correct one.";
  else if (mine) closed = verified ? "Someone else has checked the file you uploaded." : "You uploaded this file, so someone else must check it.";
  else if (!allowed) closed = verified ? "This file has been checked." : "Someone whose role includes checking documents must do this.";

  const decide = (action: "verify" | "reject") => {
    const text = note.trim();
    if (action === "reject" && !text) {
      setError("Say why you are rejecting it first.");
      return;
    }
    const body = action === "reject" ? { reason: text } : text ? { note: text } : {};
    void run([version.id, action, body], (key) => checkDocument(tenantId, document.id, version.id, action, body, key)).then((done) => { if (done) setNote(""); });
  };

  return (
    <section className="decision" aria-label="Check of this file">
      <div className="signers">
        <Sign status={verified ? "APPROVED" : rejected ? "REJECTED" : "PENDING_APPROVAL"} size={84} />
        <dl>
          <dt>Uploaded by</dt>
          <dd>{colleagues.nameOf(version.uploaded_by_subject)}</dd>
          <dt>{verified ? "Verified by" : rejected ? "Rejected by" : "Second person"}</dt>
          <dd>{version.checked_by_subject === null ? "Nobody yet" : colleagues.nameOf(version.checked_by_subject)}</dd>
        </dl>
      </div>
      <div className="decide">
        {error && <Alert>{error}</Alert>}
        <div role="status">
          <h3>{verified ? "Verified" : rejected ? "Rejected" : "Not verified yet"}</h3>
          {version.checked_at !== null && <p>{when(version.checked_at)}</p>}
          {version.check_reason !== null && <p className="pre">{version.check_reason}</p>}
          {closed !== null && <p>{closed}</p>}
        </div>
        {closed === null && (
          <>
            <p>
              {verified
                ? "If this was a mistake you can still reject the file. Your reason replaces the note."
                : version.expired
                  ? "This document has expired, so it can only be rejected."
                  : "Download the file and compare it with what it claims to be. This does not approve the customer."}
            </p>
            <div className="on-dark-field" style={{ marginTop: 16 }}>
              <Field id="check_note" label={verified || version.expired ? "Why are you rejecting it?" : "Note (needed to reject)"} value={note} onChange={setNote} rows={2} disabled={busy}
                hint="Kept with the file. Leave out customer details." />
            </div>
            <div className="row">
              {!verified && !version.expired && <button type="button" className="btn primary" disabled={busy} onClick={() => decide("verify")}>Mark as verified</button>}
              <button type="button" className="btn on-dark" disabled={busy} onClick={() => decide("reject")}>Reject file</button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/** A linked record by its own name, or its number when the name cannot be read. */
function RecordName({ link, tenantId }: { link: DocumentLink; tenantId: string }) {
  const { linked_type: type, linked_id: id } = link;
  const customers = useCustomerNames([type === "CUSTOMER" ? id : null]);
  const { data } = useLoad<string>(
    type === "CUSTOMER" ? null : `${type}/${id}`,
    async () => {
      if (type === "REQUEST") return requestTypeLabel((await getOperationalRequest(id)).request_type);
      const found = await getCase(id, tenantId);
      return found.summary ?? words(found.case_type);
    },
    ""
  );
  return <Link href={hrefOf(link)}>{type === "CUSTOMER" ? (customers[id] ? `${customers[id]} (${id})` : id) : (data ?? id)}</Link>;
}

function Links({ document, tenantId, colleagues, reload }: {
  document: DocumentDetail; tenantId: string; colleagues: Colleagues; reload: () => Promise<void>;
}) {
  const { can } = useStaff();
  const [type, setType] = useState<RecordType>("CASE");
  const [id, setId] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const { run, busy, error, setError } = useChange(reload);
  const now = document.links.filter((l) => l.removed_at === null);
  const before = document.links.filter((l) => l.removed_at !== null);
  const choices = (Object.keys(RECORDS) as RecordType[]).filter((t) => can(RECORDS[t].needs));

  const add = async () => {
    const linked_id = id.trim();
    if (!linked_id) {
      setError(`Give the ${RECORDS[type].label.toLowerCase()} to link to.`);
      return;
    }
    const body = { linked_type: type, linked_id };
    if (await run(["link", body], (key) => linkDocument(tenantId, document.id, body, key))) setId("");
  };
  const remove = async (link: DocumentLink) => {
    if (!reason.trim()) {
      setError("Say why you are removing the link first.");
      return;
    }
    if (await run(["unlink", link.id, reason.trim()], (key) => unlinkDocument(tenantId, document.id, link.id, reason.trim(), key))) {
      setRemoving(null);
      setReason("");
    }
  };

  return (
    <section className="section">
      <h2>Linked records</h2>
      <p className="muted small" style={{ marginTop: 6 }}>{document.classification === "RESTRICTED"
          ? "To see this document, someone must be able to open one of these and be allowed restricted documents."
          : "Anyone who can open one of these can see this document."}</p>
      {error && <Alert>{error}</Alert>}
      {now.map((link) => (
        <div key={link.id} className="entry">
          <div className="head">
            <div className="wrap-any">
              {RECORDS[link.linked_type].label}: <RecordName link={link} tenantId={tenantId} />
              <div className="muted small">{colleagues.nameOf(link.added_by_subject)}, {when(link.added_at)}</div>
            </div>
            {can("document.link") && now.length > 1 && removing !== link.id && (
              <button type="button" className="btn" disabled={busy} onClick={() => { setRemoving(link.id); setReason(""); setError(null); }}>Remove link</button>
            )}
          </div>
          {removing === link.id && (
            <div className="stack">
              <Field id="unlink_reason" label="Why should this link be removed?" value={reason} onChange={setReason} disabled={busy}
                hint="The document itself is kept, and the old link stays in its history." />
              <div className="row">
                <button type="button" className="btn primary" disabled={busy} onClick={() => void remove(link)}>Remove this link</button>
                <button type="button" className="btn" disabled={busy} onClick={() => setRemoving(null)}>Keep it</button>
              </div>
            </div>
          )}
        </div>
      ))}
      {can("document.link") && choices.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary>Link to another record</summary>
          <div className="stack">
            <Field id="link_type" label="Link to a" value={type} onChange={(t) => setType(t as RecordType)} disabled={busy}
              options={choices.map((t) => ({ value: t, label: RECORDS[t].label.toLowerCase() }))} />
            <Field id="link_id" label={RECORDS[type].id} value={id} onChange={setId} disabled={busy}
              hint={type === "CUSTOMER" ? "Shown under the customer’s name on their page." : "Shown under the reference numbers at the bottom of its page."} />
            <button type="button" className="btn" disabled={busy} onClick={() => void add()}>Link document</button>
          </div>
        </details>
      )}
      {before.length > 0 && (
        <details>
          <summary>Removed links</summary>
          {before.map((link) => (
            <p key={link.id} className="entry wrap-any">
              {RECORDS[link.linked_type].label}: <RecordName link={link} tenantId={tenantId} />, removed {when(link.removed_at as string)}
            </p>
          ))}
        </details>
      )}
    </section>
  );
}

export default function DocumentPage() {
  const { tenantId, subject, can } = useStaff();
  const colleagues = useColleagues();
  const { types } = useDocumentTypes();
  const documentId = useParams().documentId as string;
  const from = useSearchParams().get("from");
  const { data: document, loading, error, status, setData } = useLoad<DocumentDetail>(
    tenantId === null ? null : documentId,
    () => getDocument(tenantId as string, documentId),
    "This document could not be loaded."
  );
  const [sent, setSent] = useState(false);
  const reload = async () => {
    if (tenantId === null) return;
    const next = await getDocument(tenantId, documentId);
    setData((d) => (d === null || d.id === next.id ? next : d));
  };
  useRecheck(document?.latest_version.content_state === "SCANNING", reload);

  if (tenantId === null) return null;
  if (loading) return <div className="page"><p className="muted">Loading document…</p></div>;
  if (status === 404) {
    return <div className="page"><h1>Document not found</h1><p className="muted" style={{ marginTop: 10 }}>There is no such document, or you cannot open any record it belongs to.</p></div>;
  }
  if (document === null) return <div className="page"><Alert>{error}</Alert></div>;

  // Back to where the person came from, but only to a record this document is linked to.
  const linked = document.links.filter((l) => l.removed_at === null);
  const origin = linked.find((l) => `${l.linked_type}:${l.linked_id}` === from) ?? linked[0];

  const version = document.current_version ?? document.latest_version;
  const state = FILE_STATES[version.content_state];
  const latest = document.latest_version;
  const replacement = latest.id === version.id ? null : latest;
  const wasVerified = version.check_state === "UNVERIFIED" &&
    document.versions.some((v) => v.version_number < version.version_number && v.check_state === "VERIFIED");
  const type = types?.find((t) => t.code === document.document_type);
  const mayOpen = (v: DocumentVersion) =>
    document.classification !== "RESTRICTED" || can("document.view_restricted") || v.uploaded_by_subject === subject;
  const slow = latest.content_state === "SCANNING" && Date.now() - new Date(latest.created_at).getTime() > SLOW_SCAN_MS;
  const slowText = slow ? " This is taking longer than usual. If it does not finish, tell your administrator." : "";

  return (
    <div className="page narrow">
      {origin && <Link href={hrefOf(origin)} className="back">Back to the {RECORDS[origin.linked_type].label.toLowerCase()}</Link>}
      <p className="muted" style={{ fontSize: 15 }}>
        {document.document_type_label}{document.classification === "RESTRICTED" ? ", restricted" : ""}, added {when(document.created_at)}
      </p>
      <h1 className="wrap-any" style={{ marginTop: 6 }}>{document.title}</h1>

      <div role="status" style={{ marginTop: 14 }}>
        <p><strong data-state={version.content_state} className={version.content_state === "QUARANTINED" ? "late" : undefined}>{state.label}</strong></p>
        {state.next && <p style={{ marginTop: 6 }}>{state.next}{replacement === null ? slowText : ""}</p>}
        {replacement && (
          <div className="notice">
            <div>
              <h2>Replacement: {FILE_STATES[replacement.content_state].label.toLowerCase()}</h2>
              <p>{FILE_STATES[replacement.content_state].next}{slowText} Until a replacement passes its virus check, the file below stays in use.</p>
            </div>
          </div>
        )}
      </div>

      {version.content_state === "AVAILABLE" && (
        <div style={{ marginTop: 20 }}>
          {mayOpen(version)
            ? <Download documentId={document.id} version={version} primary />
            : <p className="muted">This file is restricted and someone else uploaded it, so you cannot download it.</p>}
        </div>
      )}

      <dl className="tiles">
        <Tile label="File">{version.original_name}</Tile>
        {version.media_type !== null && version.size_bytes !== null && (
          <Tile label="Kind and size">{KINDS[version.media_type] ?? version.media_type}, {size(version.size_bytes)}</Tile>
        )}
        <Tile label="Issued">{version.issue_date === null ? "Not given" : day(version.issue_date)}</Tile>
        <Tile label="Expires"><Expiry version={version} /></Tile>
      </dl>

      {(version.same_file_as?.length ?? 0) > 0 && (
        <div className="notice">
          <div>
            <h2>The same file is in another document</h2>
            <p>
              This can be fine, for example one form signed by two people. Compare:{" "}
              {version.same_file_as?.map((id, i) => <span key={id}>{i > 0 ? ", " : ""}<Link href={`/documents/${id}`}>document {i + 1}</Link></span>)}
            </p>
          </div>
        </div>
      )}
      {wasVerified && <p style={{ marginTop: 20 }}>An earlier file was verified. That does not cover this one, which needs its own check.</p>}

      {version.content_state === "AVAILABLE" && (
        <Check key={version.id} document={document} version={version} tenantId={tenantId} colleagues={colleagues} reload={reload} />
      )}

      {can("document.upload") && type !== undefined && (
        <details style={{ marginTop: 20 }}>
          <summary>{document.current_version !== null ? "Replace this file" : version.content_state === "QUARANTINED" || version.content_state === "REFUSED" ? "Send another file" : "Send the file again"}</summary>
          <p style={{ marginTop: 10 }}>The new file takes over once it passes its virus check. Earlier files stay in the history.</p>
          <UploadForm
            id="version"
            fixed={type}
            action="Send file"
            start={async ({ version: body }, key) => {
              setSent(false);
              const made = await addDocumentVersion(tenantId, document.id, body, key);
              return { documentId: document.id, versionId: made.id };
            }}
            onSent={() => {
              setSent(true);
              reload().catch(() => {});
            }}
          />
        </details>
      )}
      <div role="status">{sent && <p className="good">The file was sent. It is checked for viruses before anyone can download it.</p>}</div>

      <Links document={document} tenantId={tenantId} colleagues={colleagues} reload={reload} />

      <section className="section">
        <h2>Versions</h2>
        {document.versions.map((v) => (
          <div key={v.id} className="entry">
            <div className="head">
              <div className="wrap-any">
                <strong>Version {v.version_number}{v.id === document.current_version?.id ? ", in use" : ""}</strong>
                <div>{v.original_name}</div>
                <div className="muted small">{FILE_STATES[v.content_state].label}. {v.content_state === "AVAILABLE" ? `${checkedText(v, colleagues.nameOf)}. ` : ""}{colleagues.nameOf(v.uploaded_by_subject)}, {when(v.created_at)}</div>
                {v.id !== version.id && v.check_reason !== null && <p className="pre small">{v.check_reason}</p>}
              </div>
              {v.id !== version.id && v.content_state === "AVAILABLE" && mayOpen(v) && <Download documentId={document.id} version={v} label={`Download version ${v.version_number}`} />}
            </div>
          </div>
        ))}
      </section>

      <details style={{ marginTop: 28 }}>
        <summary>Reference numbers</summary>
        <dl className="pairs">
          <Pair label="Document ID"><span className="mono">{document.id}</span></Pair>
          <Pair label="Version ID"><span className="mono">{version.id}</span></Pair>
        </dl>
        {can("audit.view") && <Link href={`/audit?type=DOCUMENT&id=${document.id}`} className="back">See its audit trail</Link>}
      </details>
    </div>
  );
}
