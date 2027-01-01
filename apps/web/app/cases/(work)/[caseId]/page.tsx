"use client";

import Link from "next/link";
import { useCallback, useContext, useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { EvidenceForm } from "@/components/case-evidence";
import { useCaseLists } from "@/components/case-lists";
import { useCustomerNames } from "@/components/customer-names";
import { DocumentsSection, Download, useRecordDocuments } from "@/components/documents";
import { useAttempt, useStaff } from "@/components/hooks";
import { AssignTo, useColleagues } from "@/components/staff";
import { Alert, Field, Pair, Tile, errorText, isSignedOut } from "@/components/ui";
import {
  getCase,
  isWholeCase,
  listCaseEntries,
  sendCaseAction,
  type CaseActionBodies,
  type CaseCommentWire,
  type CaseEvidenceWire,
  type CaseReceipt,
  type CaseWire,
} from "@/lib/api";
import { when, words } from "@/lib/format";
import { CasesContext } from "../cases";

/** Moves offered for each status. The API enforces the same lifecycle. */
const NEXT_STEPS: Record<string, { status: string; label: string }[]> = {
  NEW: [{ status: "IN_PROGRESS", label: "Start work" }],
  ASSIGNED: [{ status: "IN_PROGRESS", label: "Start work" }],
  IN_PROGRESS: [{ status: "PENDING_EXTERNAL_INPUT", label: "Wait for outside input" }],
  PENDING_EXTERNAL_INPUT: [{ status: "IN_PROGRESS", label: "Resume work" }],
  CLOSED: [],
};

const DEADLINE_NOTE: Record<string, string> = {
  WARNING: ", soon",
  BREACHED: ", past",
  PAUSED: ", paused while waiting",
};

/** Shown beside a comment that is the reason for a change. */
const WHY: Record<string, string> = {
  BRANCH_MOVED: "Moved the case to another branch",
  ESCALATED: "Escalated the case",
  DEADLINE_MOVED: "Moved the deadline",
  RESOLVED: "Resolved the case",
  SENT_BACK: "Sent the case back",
  REOPENED: "Reopened the case",
  NO_ANSWER: "Closed without a final answer",
};

export default function CaseDetailPage() {
  const { tenantId, subject, can } = useStaff();
  const colleagues = useColleagues();
  const lists = useCaseLists();
  const list = useContext(CasesContext);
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

  const [resolution, setResolution] = useState("");
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");

  // A comment sent twice would be recorded twice, so a retry reuses its key.
  const attempt = useAttempt();
  const customer = item?.customer_reference ?? null;
  const customerName = useCustomerNames([customer]);
  const documents = useRecordDocuments("CASE", item?.id ?? null);

  const fail = useCallback(
    (err: unknown, fallback: string) => {
      if (isSignedOut(err)) {
        router.push("/login");
        return;
      }
      setError(errorText(err, fallback));
    },
    [router]
  );

  useEffect(() => {
    if (tenantId === null) return;
    if (!caseId) {
      setError("Missing case ID.");
      setLoading(false);
      return;
    }
    let current = true;
    setLoading(true);
    setError(null);
    setItem(null);
    setResolution("");
    setReason("");
    setComment("");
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
  }, [tenantId, caseId, fail]);

  const back = <Link href="/cases" className="back phone-only">Back to cases</Link>;
  const errorBox = error && <Alert>{error}</Alert>;

  if (loading) return <article>{back}<p className="muted">Loading case…</p></article>;
  if (!item || tenantId === null) return <article>{back}{errorBox}</article>;

  const person = colleagues.nameOf;

  async function run<A extends keyof CaseActionBodies>(action: A, body: CaseActionBodies[A]) {
    if (item === null || tenantId === null) return null;
    setBusy(true);
    setError(null);
    try {
      const result = await sendCaseAction(tenantId, item.id, action, body, attempt.keyFor([item.id, action, body]));
      attempt.done();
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
    const changed = updated as CaseWire | CaseReceipt;
    if (!isWholeCase(changed)) {
      // Saved, but this person can no longer see the case.
      router.push("/cases");
      return;
    }
    setItem(changed);
    list?.update(changed);
    setResolution("");
    setReason("");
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

  const addEvidence = async (body: CaseActionBodies["evidence"]): Promise<boolean> => {
    const added = await run("evidence", body);
    if (added === null) return false;
    if (evidenceCursor === null) setEvidence((list) => [...list, added]);
    // A customer's document is now linked to this case too.
    if (added.document_id) documents.refresh().catch(() => {});
    return true;
  };

  const resolve = () => {
    if (!resolution.trim()) {
      setError("Say how the case was resolved.");
      return;
    }
    void change("status", { status: "RESOLVED", expected_version: item.version, note: resolution.trim() });
  };

  const closed = item.status === "CLOSED";
  const workAgain = () => {
    if (!reason.trim()) {
      setError("Say why the case needs more work.");
      return;
    }
    const given = { reason: reason.trim(), expected_version: item.version };
    void (closed ? change("reopen", given) : change("status", { status: "IN_PROGRESS", ...given }));
  };
  const open = !closed && item.status !== "RESOLVED";
  const version = { expected_version: item.version };

  const button = (label: string, onClick: () => void, primary = false) => (
    <button type="button" className={primary ? "btn primary" : "btn"} disabled={busy} onClick={onClick}>{label}</button>
  );
  const moreEntries = (kind: "comments" | "evidence") => {
    const cursor = kind === "comments" ? commentCursor : evidenceCursor;
    listCaseEntries(tenantId, item.id, kind, cursor).then((next) => {
      if (kind === "comments") {
        setComments((l) => [...l, ...(next.items as CaseCommentWire[])]);
        setCommentCursor(next.next_cursor);
      } else {
        setEvidence((l) => [...l, ...(next.items as CaseEvidenceWire[])]);
        setEvidenceCursor(next.next_cursor);
      }
    }, (err) => fail(err, `More ${kind} could not be loaded.`));
  };
  const late = open && item.sla_state === "BREACHED";

  return (
    <article>
      {back}
      <p className="muted" style={{ fontSize: 15 }}>
        <strong data-status={item.status}>{words(item.status)}</strong>. {lists.typeName(item.case_type)}, opened {when(item.opened_at)}
        {item.restricted && <>. <strong>Restricted case</strong></>}
      </p>
      <h2 className="statement">{item.summary ?? "Case"}</h2>

      {errorBox}

      <section aria-label="Actions" className="row" style={{ marginTop: 22 }}>
        {can("case.update") && (NEXT_STEPS[item.status] ?? []).map((step, i) => (
          <span key={step.status}>
            {button(step.label, () => void change("status", { status: step.status, ...version }), i === 0 && item.status !== "IN_PROGRESS")}
          </span>
        ))}
        {item.status === "RESOLVED" && can("case.close") && button("Close case", () => void change("close", version), true)}
        {open && can("case.assign") && subject !== null && item.assignee_subject !== subject &&
          button("Assign to me", () => void change("assign", { assignee_subject: subject, ...version }))}
      </section>

      <dl className="tiles">
        <Tile label="Customer">
          {customer === null ? "None" : (
            <Link href={`/customers/${encodeURIComponent(customer)}`}>
              {customerName[customer] ? `${customerName[customer]} (${customer})` : customer}
            </Link>
          )}
        </Tile>
        <Tile label="Assigned to">{item.assignee_subject === null ? "Nobody yet" : person(item.assignee_subject)}</Tile>
        {item.team_id && <Tile label="Team">{lists.teamName(item.team_id)}</Tile>}
        <Tile label="Deadline">
          {item.sla_due_at ? (
            <>
              <span className={late ? "late" : undefined}>{when(item.sla_due_at)}{DEADLINE_NOTE[item.sla_state ?? ""]}</span>
              {item.completed_late && ", resolved late"}
              {item.first_due_at && item.first_due_at !== item.sla_due_at && `, first ${when(item.first_due_at)}`}
            </>
          ) : "None set"}
        </Tile>
        <Tile label="Priority">{words(item.priority)}{item.escalated_at && `, escalated ${when(item.escalated_at)}`}</Tile>
        {item.branch_code && <Tile label="Branch">{lists.branchName(item.branch_code)}</Tile>}
        {item.resolution_note && <Tile label="How it was resolved" isNew>{item.resolution_note}</Tile>}
      </dl>

      {!open && can(closed ? "case.close" : "case.update") && (
        <details style={{ marginTop: 20 }}>
          <summary>{closed ? "Reopen this case" : "Send this case back"}</summary>
          <div className="stack">
            <Field id="reason" label="Why does it need more work?" value={reason} onChange={setReason} rows={3} />
            {button(closed ? "Reopen case" : "Send back", workAgain, true)}
          </div>
        </details>
      )}

      {open && (
        <div style={{ marginTop: 20 }}>
          {can("case.update") && (
            <details>
              <summary>Resolve this case</summary>
              <div className="stack">
                <Field id="resolution" label="How was it resolved?" value={resolution} onChange={setResolution} rows={3} />
                {button("Resolve case", resolve, true)}
              </div>
            </details>
          )}
          {can("case.assign") && (
            <details>
              <summary>Assign to someone else</summary>
              <AssignTo
                key={`${item.id}/${item.assignee_subject}`}
                colleagues={colleagues}
                except={[item.assignee_subject, subject]}
                busy={busy}
                onAssign={(assignee_subject) => void change("assign", { assignee_subject, ...version })}
              />
            </details>
          )}
        </div>
      )}

      <section className="section">
        <h2>Comments</h2>
        {comments.length === 0 && <p className="muted" style={{ marginTop: 10 }}>No comments yet.</p>}
        {comments.map((c) => (
          <div key={c.id} className="entry">
            <div className="muted small wrap-any">{person(c.author_subject)}, {when(c.created_at)}{WHY[c.purpose] && `. ${WHY[c.purpose]}`}</div>
            <p className="pre">{c.body}</p>
          </div>
        ))}
        {commentCursor !== null && <div style={{ marginTop: 14 }}>{button("Load more comments", () => moreEntries("comments"))}</div>}
        {!closed && can("case.comment") && (
          <div className="stack" style={{ marginTop: 20 }}>
            <Field id="comment" label="Add a comment" value={comment} onChange={setComment} rows={3} />
            {button("Add comment", () => void addComment())}
          </div>
        )}
      </section>

      <DocumentsSection key={item.id} documents={documents} />

      <section className="section">
        <h2>Evidence</h2>
        {evidence.length === 0 && <p className="muted" style={{ marginTop: 10 }}>No evidence yet.</p>}
        {evidence.map((e) => (
          <div key={e.id} className="entry wrap-any">
            {!e.document_id || !e.document_version_id ? (
              <><strong>{e.title}</strong> ({e.document_reference})</>
            ) : (
              <div className="head">
                <strong><Link href={`/documents/${e.document_id}?from=CASE:${item.id}`}>{e.title}</Link></strong>
                {documents.on && <Download documentId={e.document_id} version={{ id: e.document_version_id, original_name: e.title }} label="Download this file" />}
              </div>
            )}
            {e.note && <p className="pre">{e.note}</p>}
            <div className="muted small">{person(e.added_by_subject)}, {when(e.added_at)}</div>
          </div>
        ))}
        {evidenceCursor !== null && <div style={{ marginTop: 14 }}>{button("Load more evidence", () => moreEntries("evidence"))}</div>}
        {!closed && can("case.evidence") && (
          <details style={{ marginTop: 10 }}>
            <summary>Add evidence to this case</summary>
            <EvidenceForm key={item.id} documents={documents} customer={customer} busy={busy} onProblem={setError} onAdd={addEvidence} />
          </details>
        )}
      </section>

      <details style={{ marginTop: 28 }}>
        <summary>History and reference numbers</summary>
        <dl className="pairs">
          <Pair label="Case ID"><span className="mono">{item.id}</span></Pair>
          <Pair label="Last updated">{when(item.updated_at)}</Pair>
          {item.resolved_at && <Pair label="Resolved">{when(item.resolved_at)}</Pair>}
          {item.closed_at && <Pair label="Closed">{when(item.closed_at)}</Pair>}
          {item.linked_request_ids.length > 0 && (
            <Pair label="Linked requests">
              {item.linked_request_ids.map((id) => (
                <div key={id}><Link href={`/operational-requests/${id}`} className="mono">{id}</Link></div>
              ))}
            </Pair>
          )}
        </dl>
        {can("audit.view") && <Link href={`/audit?type=CASE&id=${item.id}`} className="back">See its audit trail</Link>}
      </details>
    </article>
  );
}
