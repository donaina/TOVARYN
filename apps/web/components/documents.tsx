"use client";

// Documents on a case, a customer or a request (issue #197). When the feature is
// switched off the API answers 404, and nothing here is shown.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { useAttempt, useLoad, useStaff } from "@/components/hooks";
import { useColleagues, type Colleagues } from "@/components/staff";
import { Alert, Field, errorText, isSignedOut } from "@/components/ui";
import {
  DOCUMENT_MAX_BYTES,
  createDocument,
  downloadFile,
  kindOf,
  listDocumentTypes,
  listDocuments,
  sendFile,
  type ContentState,
  type DocumentPage,
  type DocumentSummary,
  type DocumentType,
  type DocumentVersion,
  type RecordType,
  type VersionBody,
} from "@/lib/documents";
import { day } from "@/lib/format";

/** What each file state is called, and what to do about it. */
export const FILE_STATES: Record<ContentState, { label: string; next: string | null }> = {
  AWAITING_CONTENT: { label: "Upload not finished", next: "The file has not arrived. If nobody is sending it now, send it again." },
  SCANNING: { label: "Being checked for viruses", next: "It can be downloaded once the check has passed. This page updates by itself." },
  AVAILABLE: { label: "Ready", next: null },
  QUARANTINED: { label: "Locked: a virus was found", next: "Nobody can download this file. Ask for a clean copy and do not open the original." },
  REFUSED: { label: "Could not be checked for viruses", next: "It may have a password or be too complex to check, so nobody can download it. Ask for a copy without a password." },
  ABANDONED: { label: "Upload not finished", next: "The file never arrived. Send it again." }
};

export function checkedText(version: DocumentVersion, nameOf: Colleagues["nameOf"]): string {
  if (version.check_state === "UNVERIFIED") return "Not verified yet";
  const who = version.checked_by_subject === null ? "" : ` by ${nameOf(version.checked_by_subject).replace(/^You$/, "you")}`;
  return `${version.check_state === "VERIFIED" ? "Verified" : "Rejected"}${who}`;
}

export function Expiry({ version }: { version: DocumentVersion }) {
  if (version.expiry_date === null) return <>None</>;
  return version.expired ? <span className="late">Expired {day(version.expiry_date)}</span> : <>{day(version.expiry_date)}</>;
}

/** Look again while something is still changing: often at first, then less. */
export function useRecheck(active: boolean, check: () => Promise<unknown>): void {
  const latest = useRef(check);
  latest.current = check;
  useEffect(() => {
    if (!active) return;
    const started = Date.now();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      timer = setTimeout(() => {
        if (document.visibilityState === "hidden") {
          wait();
          return;
        }
        // A failed look changes nothing on screen; the next one may work.
        latest.current().catch(() => {}).finally(() => { if (!stopped) wait(); });
      }, Date.now() - started < 60_000 ? 2_500 : 15_000);
    };
    wait();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active]);
}

export interface DocumentTypes {
  /** False until known, and when the feature is off or not for this person. */
  on: boolean;
  /** Null when the list could not be read. */
  types: DocumentType[] | null;
}

export function useDocumentTypes(): DocumentTypes {
  const { tenantId, can } = useStaff();
  const { data, error, status } = useLoad<DocumentType[]>(
    tenantId !== null && can("document.view") ? tenantId : null,
    () => listDocumentTypes(tenantId as string),
    "The document types could not be loaded."
  );
  return { on: data !== null || (error !== null && status !== 404 && status !== 403), types: data };
}

const PAGE = 50;
const PAGE_MAX = 200;

export interface RecordDocuments extends DocumentTypes {
  record: { type: RecordType; id: string } | null;
  data: DocumentPage | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  more: () => Promise<void>;
}

/** One record's documents. A null id waits. */
export function useRecordDocuments(type: RecordType, id: string | null): RecordDocuments {
  const { tenantId } = useStaff();
  const { on, types } = useDocumentTypes();
  const record = id === null ? null : { type, id };
  const key = on && tenantId !== null && record !== null ? `${tenantId}/${type}/${id}` : null;
  const showing = useRef(key);
  showing.current = key;
  const { data, loading, error, setData } = useLoad<DocumentPage>(
    key,
    () => listDocuments(tenantId as string, record as { type: RecordType; id: string }, PAGE),
    "The documents could not be loaded."
  );
  const fetchInto = async (limit: number, cursor: string | undefined, merge: (_page: DocumentPage) => DocumentPage) => {
    if (key === null || record === null || tenantId === null) return;
    const page = await listDocuments(tenantId, record, limit, cursor);
    if (showing.current === key) setData(merge(page));
  };
  const items = data?.items ?? [];
  const refresh = () => fetchInto(Math.min(PAGE_MAX, Math.max(PAGE, items.length)), undefined, (page) => page);
  const more = () => fetchInto(PAGE, data?.next_cursor ?? undefined, (page) => ({ ...page, items: [...items, ...page.items] }));
  useRecheck(items.some((d) => d.latest_version.content_state === "SCANNING"), refresh);
  return { on, types, record, data, loading, error, refresh, more };
}

/** Saves one version's file. A refusal is said here, beside the button. */
export function Download({ documentId, version, label = "Download", primary = false }: {
  documentId: string;
  version: { id: string; original_name: string };
  label?: string;
  primary?: boolean;
}) {
  const { tenantId } = useStaff();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (tenantId === null) return null;
  const download = () => {
    setBusy(true);
    setError(null);
    downloadFile(tenantId, documentId, version).then(
      () => setBusy(false),
      (err) => {
        setBusy(false);
        if (isSignedOut(err)) router.push("/login");
        else setError(errorText(err, "The file could not be downloaded."));
      }
    );
  };
  return (
    <div>
      <button type="button" className={primary ? "btn primary" : "btn"} disabled={busy} onClick={download}>{busy ? "Downloading…" : label}</button>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

async function fileProblem(file: File | null): Promise<{ problem: string } | { file: File; kind: string }> {
  if (file === null) return { problem: "Choose a file first." };
  if (file.size === 0) return { problem: "This file is empty. Choose another one." };
  if (file.size > DOCUMENT_MAX_BYTES) return { problem: "This file is larger than 10 MB. Choose a smaller one." };
  try {
    const kind = await kindOf(file);
    return kind === null ? { problem: "This is not a PDF, JPEG or PNG file, whatever its name says. Choose another one." } : { file, kind };
  } catch {
    return { problem: "This file could not be read. Choose it again." };
  }
}

/**
 * Choose a file and send it. `start` records what is coming and answers with
 * where to send it. Sending the same thing again after a failure reuses its key
 * and its place, so it cannot be added twice.
 */
export function UploadForm({ id, types, fixed, action, start, onSent }: {
  id: string;
  /** Types to choose from; leave out when `fixed` says which it is. */
  types?: readonly DocumentType[];
  fixed?: DocumentType;
  action: string;
  start: (_fields: { type: string; title: string; version: VersionBody }, _key: string) => Promise<{ documentId: string; versionId: string }>;
  onSent: (_title: string) => void;
}) {
  const { tenantId } = useStaff();
  const router = useRouter();
  const attempt = useAttempt();
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [issued, setIssued] = useState("");
  const [expires, setExpires] = useState("");
  const [round, setRound] = useState(0);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);

  const type = fixed ?? types?.find((t) => t.code === code);
  const rule = type?.expiry_rule ?? "NONE";
  const busy = progress !== null;

  const send = async () => {
    if (sending.current || tenantId === null) return;
    sending.current = true;
    try {
      setError(null);
      if (type === undefined) return setError("Choose what kind of document it is.");
      if (!fixed && !title.trim()) return setError("Give the document a title.");
      if (title.trim().length > 200) return setError("Use a title of at most 200 characters.");
      const checked = await fileProblem(file);
      if ("problem" in checked) return setError(checked.problem);
      if (rule === "REQUIRED" && !expires) return setError("This kind of document needs its expiry date.");
      if (rule !== "NONE" && issued && expires && issued > expires) return setError("The expiry date is before the issue date.");
      const fields = {
        type: type.code,
        title: title.trim(),
        version: {
          original_name: checked.file.name.slice(-200),
          ...(issued ? { issue_date: issued } : {}),
          ...(rule !== "NONE" && expires ? { expiry_date: expires } : {})
        }
      };
      setProgress(0);
      const place = await start(fields, attempt.keyFor([fields, checked.file.size, checked.file.lastModified]));
      await sendFile(tenantId, place.documentId, place.versionId, checked.file, checked.kind, setProgress);
      attempt.done();
      setCode("");
      setTitle("");
      setFile(null);
      setIssued("");
      setExpires("");
      setRound((r) => r + 1);
      onSent(fields.title);
    } catch (err) {
      if (isSignedOut(err)) router.push("/login");
      else setError(errorText(err, "The document was not sent. Try again."));
    } finally {
      sending.current = false;
      setProgress(null);
    }
  };

  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <p className="muted small">Use made-up files only. This system is not approved for real people’s papers yet.</p>
      {types && (
        <>
          <Field id={`${id}_type`} label="Kind of document" value={code} onChange={setCode} disabled={busy}
            options={[{ value: "", label: "Choose a kind" }, ...types.map((t) => ({ value: t.code, label: t.label }))]}
            hint={type?.classification === "RESTRICTED" ? "Restricted: only you and a few colleagues can open this file." : undefined} />
          <Field id={`${id}_title`} label="Title" value={title} onChange={setTitle} disabled={busy} />
        </>
      )}
      <div className="field">
        <label htmlFor={`${id}_file`}>File</label>
        <input key={round} id={`${id}_file`} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          aria-describedby={`${id}_file-hint`} disabled={busy} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <p id={`${id}_file-hint`} className="hint">PDF, JPEG or PNG, up to 10 MB.</p>
      </div>
      <Field id={`${id}_issued`} label="Issue date (optional)" type="date" value={issued} onChange={setIssued} disabled={busy} />
      {rule !== "NONE" && (
        <Field id={`${id}_expires`} label={rule === "REQUIRED" ? "Expiry date" : "Expiry date (optional)"} type="date"
          value={expires} onChange={setExpires} disabled={busy} />
      )}
      {progress !== null && (
        <div>
          <label htmlFor={`${id}_progress`} className="small">{progress < 100 ? `Sending the file, ${progress}%` : "Saving the file…"}</label>
          <progress id={`${id}_progress`} max={100} value={progress} />
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      <button type="submit" className="btn primary" disabled={busy}>{busy ? "Sending…" : action}</button>
    </form>
  );
}

function Row({ item, from, nameOf }: { item: DocumentSummary; from: string; nameOf: Colleagues["nameOf"] }) {
  const version = item.current_version ?? item.latest_version;
  const replacement = item.latest_version.id === version.id ? null : item.latest_version;
  return (
    <tr>
      <th scope="row">
        <Link href={`/documents/${item.id}?from=${encodeURIComponent(from)}`} className="wrap-any">{item.title}</Link>
        <div className="muted small">{item.document_type_label}{item.classification === "RESTRICTED" ? ", restricted" : ""}</div>
      </th>
      <td>
        <span className={version.content_state === "QUARANTINED" ? "late" : undefined}>{FILE_STATES[version.content_state].label}</span>
        {replacement && <div className="muted small">Replacement: {FILE_STATES[replacement.content_state].label.toLowerCase()}</div>}
      </td>
      <td>{checkedText(version, nameOf)}</td>
      <td><Expiry version={version} /></td>
    </tr>
  );
}

export function DocumentsSection({ documents, children }: { documents: RecordDocuments; children?: ReactNode }) {
  const { tenantId, can } = useStaff();
  const colleagues = useColleagues();
  const [added, setAdded] = useState<string | null>(null);
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const { on, types, record, data, loading, error } = documents;
  if (!on || record === null || tenantId === null) return null;

  const loadMore = () => {
    setMore({ busy: true, error: null });
    documents.more().then(
      () => setMore({ busy: false, error: null }),
      (err) => setMore({ busy: false, error: errorText(err, "More documents could not be loaded.") })
    );
  };
  return (
    <section id="documents" className="section">
      <h2>Documents</h2>
      {loading && <p className="muted" style={{ marginTop: 12 }}>Loading documents…</p>}
      {error && <Alert>{error}</Alert>}
      {data?.items.length === 0 && <p className="muted" style={{ marginTop: 12 }}>No documents yet.</p>}
      {data && data.items.length > 0 && (
        <div className="table-scroll">
          <table className="table">
            <thead><tr><th scope="col">Document</th><th scope="col">File</th><th scope="col">Verified</th><th scope="col">Expires</th></tr></thead>
            <tbody>
              {data.items.map((item) => <Row key={item.id} item={item} from={`${record.type}:${record.id}`} nameOf={colleagues.nameOf} />)}
            </tbody>
          </table>
        </div>
      )}
      {data?.next_cursor && (
        <button type="button" className="btn" style={{ marginTop: 16 }} onClick={loadMore} disabled={more.busy}>{more.busy ? "Loading…" : "Load more documents"}</button>
      )}
      {more.error && <Alert>{more.error}</Alert>}
      <div role="status">
        {added !== null && <p className="good">“{added}” was added. It is checked for viruses before anyone can download it.</p>}
      </div>
      {can("document.upload") && (
        <details style={{ marginTop: 10 }}>
          <summary>Add a document</summary>
          {types === null ? (
            <Alert>The kinds of document could not be loaded, so nothing can be added right now. Reload the page to try again.</Alert>
          ) : types.length === 0 ? (
            <p className="muted" style={{ marginTop: 10 }}>Your institution has not approved any kinds of document yet, so nothing can be added.</p>
          ) : (
            <UploadForm
              id="document"
              types={types}
              action="Add document"
              start={async ({ type, title, version }, key) => {
                setAdded(null);
                const made = await createDocument(tenantId, {
                  document_type: type, title, version, link: { linked_type: record.type, linked_id: record.id }
                }, key);
                return { documentId: made.id, versionId: made.latest_version.id };
              }}
              onSent={(title) => {
                setAdded(title);
                documents.refresh().catch(() => {});
              }}
            />
          )}
        </details>
      )}
      {children}
    </section>
  );
}

/** The whole section for a page that needs nothing else from it. */
export function Documents({ type, id }: { type: RecordType; id: string }) {
  return <DocumentsSection documents={useRecordDocuments(type, id)} />;
}
