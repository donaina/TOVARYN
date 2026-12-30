"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useRouter, useParams } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import {
  generateIdempotencyKey,
  getCase,
  listCaseEntries,
  sendCaseAction,
  type CaseActionBodies,
  type CaseCommentWire,
  type CaseEvidenceWire,
  type CaseWire,
} from "@/lib/api";

const pageStyle: CSSProperties = { maxWidth: 900, margin: "0 auto", padding: "0 1rem 3rem" };
const section: CSSProperties = { marginBottom: "1.75rem" };
const heading: CSSProperties = { fontSize: "1.125rem", marginBottom: "0.5rem", fontWeight: 600 };
const muted: CSSProperties = { color: "#6b7280", fontSize: "0.875rem" };
const link: CSSProperties = { color: "#2563eb", textDecoration: "none" };
const field: CSSProperties = {
  width: "100%",
  padding: "0.5rem",
  border: "1px solid #d1d5db",
  borderRadius: "0.375rem",
  fontSize: "0.95rem",
  boxSizing: "border-box",
};
const buttonRow: CSSProperties = { display: "flex", flexWrap: "wrap", gap: "0.5rem", marginTop: "0.5rem" };

/** Moves offered for each status. The API enforces the same lifecycle. */
const NEXT_STEPS: Record<string, { status: string; label: string }[]> = {
  NEW: [{ status: "IN_PROGRESS", label: "Start work" }],
  ASSIGNED: [{ status: "IN_PROGRESS", label: "Start work" }],
  IN_PROGRESS: [{ status: "PENDING_EXTERNAL_INPUT", label: "Wait for outside input" }],
  PENDING_EXTERNAL_INPUT: [{ status: "IN_PROGRESS", label: "Resume work" }],
  RESOLVED: [{ status: "IN_PROGRESS", label: "Resume work" }],
  CLOSED: [],
};

const when = (value: string) => new Date(value).toLocaleString();

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt style={muted}>{label}</dt>
      <dd style={{ margin: 0, fontSize: "0.95rem", overflowWrap: "anywhere" }}>{children}</dd>
    </>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  multiline = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (_value: string) => void;
  multiline?: boolean;
}) {
  return (
    <div style={{ marginTop: "0.5rem" }}>
      <label htmlFor={id} style={{ display: "block", fontSize: "0.875rem", fontWeight: 500 }}>{label}</label>
      {multiline ? (
        <textarea id={id} rows={3} value={value} onChange={(e) => onChange(e.target.value)} style={field} />
      ) : (
        <input id={id} value={value} onChange={(e) => onChange(e.target.value)} style={field} />
      )}
    </div>
  );
}

export default function CaseDetailPage() {
  const { isAuthenticated, tenantId, subject } = useAuth();
  const router = useRouter();
  const params = useParams();
  const caseId = params.caseId as string | undefined;

  const [item, setItem] = useState<CaseWire | null>(null);
  const [comments, setComments] = useState<CaseCommentWire[]>([]);
  const [commentCursor, setCommentCursor] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<CaseEvidenceWire[]>([]);
  const [evidenceCursor, setEvidenceCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [assignee, setAssignee] = useState("");
  const [resolution, setResolution] = useState("");
  const [comment, setComment] = useState("");
  const [reference, setReference] = useState("");
  const [title, setTitle] = useState("");
  const [evidenceNote, setEvidenceNote] = useState("");

  // Retrying the same action after a lost response must reuse its key, or a
  // comment could be recorded twice.
  const attempt = useRef<{ action: string; key: string } | null>(null);

  const fail = useCallback(
    (err: unknown, fallback: string) => {
      if ((err as { status?: number }).status === 401) {
        router.push("/login");
        return;
      }
      setError(err instanceof Error ? err.message : fallback);
    },
    [router]
  );

  useEffect(() => {
    if (!isAuthenticated || tenantId === null) {
      router.push("/login");
      return;
    }
    if (!caseId) {
      setError("Missing case ID.");
      setLoading(false);
      return;
    }
    let current = true;
    setLoading(true);
    setError(null);
    Promise.all([
      getCase(caseId, tenantId),
      listCaseEntries(tenantId, caseId, "comments"),
      listCaseEntries(tenantId, caseId, "evidence"),
    ]).then(
      ([loaded, commentPage, evidencePage]) => {
        if (!current) return;
        setItem(loaded);
        setComments(commentPage.items);
        setCommentCursor(commentPage.next_cursor);
        setEvidence(evidencePage.items);
        setEvidenceCursor(evidencePage.next_cursor);
        setLoading(false);
      },
      (err) => {
        if (!current) return;
        setLoading(false);
        if ((err as { status?: number }).status === 404) {
          setError("Case not found.");
          return;
        }
        fail(err, "Failed to load case.");
      }
    );
    return () => { current = false; };
  }, [router, isAuthenticated, tenantId, caseId, fail]);

  const back = (
    <nav style={{ marginBottom: "1rem" }}>
      <Link href="/cases" style={link}>← Back to cases</Link>
    </nav>
  );
  const errorBox = error && (
    <div
      role="alert"
      style={{
        background: "#fef2f2",
        border: "1px solid #fee2e2",
        color: "#991b1b",
        padding: "0.75rem",
        borderRadius: "0.375rem",
        marginBottom: "1rem",
      }}
    >
      {error}
    </div>
  );

  if (loading) return <div style={pageStyle}><p style={muted}>Loading case…</p></div>;
  if (!item || tenantId === null) return <div style={pageStyle}>{back}{errorBox}</div>;

  const person = (id: string) => (id === subject ? "You" : id);

  async function run<A extends keyof CaseActionBodies>(action: A, body: CaseActionBodies[A]) {
    if (item === null || tenantId === null) return null;
    const signature = `${action}:${JSON.stringify(body)}`;
    if (attempt.current?.action !== signature) {
      attempt.current = { action: signature, key: generateIdempotencyKey() };
    }
    setBusy(true);
    setError(null);
    try {
      const result = await sendCaseAction(tenantId, item.id, action, body, attempt.current.key);
      attempt.current = null;
      return result;
    } catch (err) {
      fail(err, "The change was not saved.");
      if ((err as { code?: string }).code === "BANKOS_RESOURCE_VERSION_CONFLICT") {
        setError("Someone else changed this case. It has been reloaded; check it and try again.");
        await getCase(item.id, tenantId).then(setItem, () => {});
      }
      return null;
    } finally {
      setBusy(false);
    }
  }

  const change = async <A extends "assign" | "status" | "close" | "reopen">(action: A, body: CaseActionBodies[A]) => {
    const updated = await run(action, body);
    if (updated === null) return;
    setItem(updated as CaseWire);
    setAssignee("");
    setResolution("");
  };

  const addComment = async () => {
    if (!comment.trim()) {
      setError("Write a comment first.");
      return;
    }
    const added = await run("comments", { body: comment.trim() });
    if (added === null) return;
    // With older pages still unloaded, "Load more" will bring this one in order.
    if (commentCursor === null) setComments((list) => [...list, added]);
    setComment("");
  };

  const addEvidence = async () => {
    if (!reference.trim() || !title.trim()) {
      setError("Evidence needs a document reference and a title.");
      return;
    }
    const added = await run("evidence", {
      document_reference: reference.trim(),
      title: title.trim(),
      ...(evidenceNote.trim() ? { note: evidenceNote.trim() } : {}),
    });
    if (added === null) return;
    if (evidenceCursor === null) setEvidence((list) => [...list, added]);
    setReference("");
    setTitle("");
    setEvidenceNote("");
  };

  const resolve = () => {
    if (!resolution.trim()) {
      setError("Say how the case was resolved.");
      return;
    }
    void change("status", { status: "RESOLVED", expected_version: item.version, note: resolution.trim() });
  };

  const closed = item.status === "CLOSED";
  const open = !closed && item.status !== "RESOLVED";
  const version = { expected_version: item.version };

  return (
    <div style={pageStyle}>
      {back}
      <h1 style={{ fontSize: "1.75rem", marginBottom: "0.25rem" }}>{item.summary ?? "Case"}</h1>
      <p style={{ ...muted, marginBottom: "1.5rem" }}>
        {item.case_type} · opened {when(item.opened_at)}
      </p>

      {errorBox}

      <section style={section}>
        <h2 style={heading}>Details</h2>
        <dl style={{ display: "grid", gridTemplateColumns: "minmax(110px, 170px) 1fr", gap: "0.5rem", margin: 0 }}>
          <Row label="Status"><strong>{item.status}</strong></Row>
          <Row label="Priority">{item.priority}</Row>
          <Row label="Assigned to">{item.assignee_subject === null ? "Nobody" : person(item.assignee_subject)}</Row>
          <Row label="Customer">
            {item.customer_reference === null ? "None" : (
              <Link href={`/customers/${encodeURIComponent(item.customer_reference)}`} style={link}>
                {item.customer_reference}
              </Link>
            )}
          </Row>
          {item.sla_due_at && <Row label="Due">{when(item.sla_due_at)} ({item.sla_state})</Row>}
          <Row label="Last updated">{when(item.updated_at)}</Row>
          {item.resolved_at && <Row label="Resolved">{when(item.resolved_at)}</Row>}
          {item.closed_at && <Row label="Closed">{when(item.closed_at)}</Row>}
          {item.resolution_note && <Row label="Resolution">{item.resolution_note}</Row>}
          {item.linked_request_ids.length > 0 && (
            <Row label="Linked requests">
              {item.linked_request_ids.map((id) => (
                <div key={id}><Link href={`/operational-requests/${id}`} style={link}>{id}</Link></div>
              ))}
            </Row>
          )}
          <Row label="Case ID">{item.id}</Row>
        </dl>
      </section>

      <section style={section}>
        <h2 style={heading}>Actions</h2>
        <div style={buttonRow}>
          {(NEXT_STEPS[item.status] ?? []).map((step) => (
            <button
              key={step.status}
              type="button"
              disabled={busy}
              onClick={() => void change("status", { status: step.status, ...version })}
            >
              {step.label}
            </button>
          ))}
          {item.status === "RESOLVED" && (
            <button type="button" disabled={busy} onClick={() => void change("close", version)}>Close case</button>
          )}
          {closed && (
            <button type="button" disabled={busy} onClick={() => void change("reopen", version)}>Reopen case</button>
          )}
          {open && subject !== null && item.assignee_subject !== subject && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void change("assign", { assignee_subject: subject, ...version })}
            >
              Assign to me
            </button>
          )}
        </div>

        {open && (
          <>
            <Field id="assignee" label="Assign to someone else (staff ID)" value={assignee} onChange={setAssignee} />
            <div style={buttonRow}>
              <button
                type="button"
                disabled={busy || !assignee.trim()}
                onClick={() => void change("assign", { assignee_subject: assignee.trim(), ...version })}
              >
                Assign
              </button>
            </div>
            <Field id="resolution" label="How was it resolved?" value={resolution} onChange={setResolution} multiline />
            <div style={buttonRow}>
              <button type="button" disabled={busy} onClick={resolve}>Resolve case</button>
            </div>
          </>
        )}
      </section>

      <section style={section}>
        <h2 style={heading}>Comments</h2>
        {comments.length === 0 && <p style={muted}>No comments yet.</p>}
        {comments.map((c) => (
          <div key={c.id} style={{ borderTop: "1px solid #e5e7eb", padding: "0.5rem 0" }}>
            <div style={muted}>{person(c.author_subject)} · {when(c.created_at)}</div>
            <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{c.body}</div>
          </div>
        ))}
        {commentCursor !== null && (
          <button
            type="button"
            onClick={() => {
              listCaseEntries(tenantId, item.id, "comments", commentCursor).then((next) => {
                setComments((list) => [...list, ...next.items]);
                setCommentCursor(next.next_cursor);
              }, (err) => fail(err, "Failed to load more comments."));
            }}
          >
            Load more comments
          </button>
        )}
        {!closed && (
          <>
            <Field id="comment" label="Add a comment" value={comment} onChange={setComment} multiline />
            <div style={buttonRow}>
              <button type="button" disabled={busy} onClick={() => void addComment()}>Add comment</button>
            </div>
          </>
        )}
      </section>

      <section style={section}>
        <h2 style={heading}>Evidence</h2>
        {evidence.length === 0 && <p style={muted}>No evidence yet.</p>}
        {evidence.map((e) => (
          <div key={e.id} style={{ borderTop: "1px solid #e5e7eb", padding: "0.5rem 0", overflowWrap: "anywhere" }}>
            <div><strong>{e.title}</strong> ({e.document_reference})</div>
            {e.note && <div style={{ whiteSpace: "pre-wrap" }}>{e.note}</div>}
            <div style={muted}>{person(e.added_by_subject)} · {when(e.added_at)}</div>
          </div>
        ))}
        {evidenceCursor !== null && (
          <button
            type="button"
            onClick={() => {
              listCaseEntries(tenantId, item.id, "evidence", evidenceCursor).then((next) => {
                setEvidence((list) => [...list, ...next.items]);
                setEvidenceCursor(next.next_cursor);
              }, (err) => fail(err, "Failed to load more evidence."));
            }}
          >
            Load more evidence
          </button>
        )}
        {!closed && (
          <>
            <Field id="reference" label="Document reference" value={reference} onChange={setReference} />
            <Field id="title" label="Title" value={title} onChange={setTitle} />
            <Field id="evidence_note" label="Note (optional)" value={evidenceNote} onChange={setEvidenceNote} />
            <div style={buttonRow}>
              <button type="button" disabled={busy} onClick={() => void addEvidence()}>Add evidence</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
