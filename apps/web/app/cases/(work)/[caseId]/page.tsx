"use client";

import Link from "next/link";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { Closing, Outcome } from "@/components/case-closing";
import { EvidenceForm } from "@/components/case-evidence";
import { CaseForm, ListFoot, useCasePart, useFields } from "@/components/case-form";
import { useCaseLists } from "@/components/case-lists";
import { CaseMoves, type Change } from "@/components/case-moves";
import { ComplaintSection, HistorySection, LinksSection, TasksSection, type Add } from "@/components/case-work";
import { useCustomerNames } from "@/components/customer-names";
import { DocumentsSection, Download, useRecordDocuments } from "@/components/documents";
import { useAttempt, useLoad, useStaff } from "@/components/hooks";
import { useColleagues } from "@/components/staff";
import { Alert, Field, Pair, Tile, errorText, isSignedOut } from "@/components/ui";
import { getCase, isWholeCase, type CaseWire } from "@/lib/api";
import { sendCaseAction, type CaseActions } from "@/lib/cases";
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

/** Refusals that mean the case is no longer as it is shown here. */
const OUT_OF_DATE = new Set(["BANKOS_RESOURCE_VERSION_CONFLICT", "BANKOS_CASE_ALREADY_TAKEN", "BANKOS_CASE_CLOSE_BLOCKED", "BANKOS_CASE_SECOND_PERSON"]);

const BACK = <Link href="/cases" className="back phone-only">Back to cases</Link>;

function CaseView({ tenantId, caseId }: { tenantId: string; caseId: string }) {
  const { subject, can } = useStaff();
  const colleagues = useColleagues();
  const lists = useCaseLists();
  const list = useContext(CasesContext);
  const router = useRouter();

  const { data: item, loading, error: failed, status, setData } = useLoad<CaseWire>(caseId, () => getCase(caseId, tenantId), "Failed to load case.");
  const comments = useCasePart("comments", caseId);
  const evidence = useCasePart("evidence", caseId);
  const [busy, setBusy] = useState(false);
  /** A problem with a button that has no form of its own. */
  const [problem, setProblem] = useState<string | null>(null);
  const [evidenceProblem, setEvidenceProblem] = useState<string | null>(null);
  /** Read out to people who cannot see the page change. */
  const [saved, setSaved] = useState("");
  const [gone, setGone] = useState(false);
  const [revision, setRevision] = useState(0);
  const { values, set, clear } = useFields({ comment: "" });

  // Anything sent twice would be recorded twice, so a retry reuses its key.
  const attempt = useAttempt();
  const customer = item?.customer_reference ?? null;
  const customerName = useCustomerNames([customer]);
  const documents = useRecordDocuments("CASE", item?.id ?? null);

  // The case may have been left open when this person moved on to another.
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  const reload = useCallback(
    () => getCase(caseId, tenantId).then((fresh) => { if (here.current) setData(fresh); }, () => {}),
    [caseId, tenantId, setData]
  );

  if (gone) {
    return (
      <article>
        <div className="good" role="status">Saved. You can no longer see this case, because of where it is now.</div>
        <Link href="/cases" className="btn">All cases</Link>
      </article>
    );
  }
  if (loading) return <article>{BACK}<p className="muted">Loading case…</p></article>;
  if (!item) return <article>{BACK}<Alert>{status === 404 ? "Case not found." : failed}</Alert></article>;

  const person = colleagues.nameOf;

  /** Sends one change. Resolves to what went wrong, or null once `onSaved` has shown it. */
  async function run<A extends keyof CaseActions>(action: A, body: CaseActions[A][0], onSaved: (_result: CaseActions[A][1]) => void): Promise<string | null> {
    setBusy(true);
    setSaved("");
    setProblem(null);
    try {
      const result = await sendCaseAction(tenantId, caseId, action, body, attempt.keyFor([caseId, action, body]));
      attempt.done();
      if (here.current) onSaved(result);
      return null;
    } catch (err) {
      if (isSignedOut(err)) {
        router.push("/login");
        return null;
      }
      const code = (err as { code?: string }).code ?? "";
      if (OUT_OF_DATE.has(code)) await reload();
      return code === "BANKOS_RESOURCE_VERSION_CONFLICT"
        ? "Someone else changed this case. It has been reloaded; check it and try again."
        : errorText(err, "The change was not saved.");
    } finally {
      setBusy(false);
    }
  }

  const change: Change = (action, body, done) =>
    run(action, { ...body, expected_version: item.version } as CaseActions[typeof action][0], (changed) => {
      if (!isWholeCase(changed)) {
        list?.remove(caseId);
        setGone(true);
        return;
      }
      setData(changed);
      list?.update(changed);
      setSaved(done);
      setRevision((r) => r + 1);
      // A reason is kept as a comment.
      comments.refresh();
    });

  const add: Add = (action, body, done, show) =>
    run(action, body, (result) => {
      show(result);
      setSaved(done);
      setRevision((r) => r + 1);
      // What is added can settle a closing rule.
      void reload();
    });

  const addEvidence = async (body: CaseActions["evidence"][0]): Promise<boolean> => {
    const wrong = await add("evidence", body, "The evidence was added.", (added) => {
      evidence.put(added);
      // A customer's document is now linked to this case too.
      if (added.document_id) documents.refresh().catch(() => {});
    });
    setEvidenceProblem(wrong);
    return wrong === null;
  };

  const closed = item.status === "CLOSED";
  const open = !closed && item.status !== "RESOLVED";
  const late = open && item.sla_state === "BREACHED";
  const mine = subject !== null && item.assignee_subject === subject;
  const mayTake = open && can("case.take") && item.assignee_subject === null
    && (item.team_id === null || lists.teams.some((t) => t.id === item.team_id && t.mine));

  const now: Change = async (...args) => {
    const wrong = await change(...args);
    setProblem(wrong);
    return wrong;
  };
  const button = (label: string, onClick: () => void, primary = false) => (
    <button type="button" className={primary ? "btn primary" : "btn"} disabled={busy} onClick={onClick}>{label}</button>
  );
  const section = { item, lists, colleagues, busy, add };

  return (
    <article>
      {BACK}
      <p role="status" className="sr-only">{saved}</p>
      <p className="muted" style={{ fontSize: 15 }}>
        <strong data-status={item.status}>{words(item.status)}</strong>. {lists.typeName(item.case_type)}, opened {when(item.opened_at)}
        {item.reopen_count > 0 && `, reopened ${item.reopen_count === 1 ? "once" : `${item.reopen_count} times`}`}
        {item.restricted && <>. <strong>Restricted case</strong></>}
      </p>
      <h2 className="statement">{item.summary ?? "Case"}</h2>

      {problem && <Alert>{problem}</Alert>}

      {open && (
        <section aria-label="Actions" className="row" style={{ marginTop: 22 }}>
          {can("case.update") && (NEXT_STEPS[item.status] ?? []).map((step, i) => (
            <span key={step.status}>
              {button(step.label, () => void now("status", { status: step.status }, `The case is now: ${words(step.status).toLowerCase()}.`), i === 0 && item.status !== "IN_PROGRESS")}
            </span>
          ))}
          {mayTake
            ? button("Take this case", () => void now("take", {}, "The case is yours."))
            : can("case.assign") && subject !== null && !mine &&
              button("Assign to me", () => void now("assign", { assignee_subject: subject }, "The case is yours."))}
        </section>
      )}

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
              {item.first_due_at && when(item.first_due_at) !== when(item.sla_due_at) && `, first ${when(item.first_due_at)}`}
            </>
          ) : "None set"}
        </Tile>
        <Tile label="Priority">{words(item.priority)}{item.escalated_at && `, escalated ${when(item.escalated_at)}`}</Tile>
        {item.branch_code && <Tile label="Branch">{lists.branchName(item.branch_code)}</Tile>}
        {item.resolution_note && <Tile label="How it was resolved" isNew>{item.resolution_note}</Tile>}
      </dl>

      <div style={{ marginTop: 20 }}>
        <Closing item={item} busy={busy} change={change} />
        <Outcome item={item} lists={lists} busy={busy} change={change} />
        <CaseMoves item={item} lists={lists} colleagues={colleagues} busy={busy} change={change} />
      </div>

      <ComplaintSection {...section} />
      <TasksSection {...section} />

      <section className="section">
        <h2>Comments</h2>
        <p className="muted small">Only staff see these.</p>
        {comments.items.map((c) => (
          <div key={c.id} className="entry">
            <div className="muted small wrap-any">{person(c.author_subject)}, {when(c.created_at)}{WHY[c.purpose] && `. ${WHY[c.purpose]}`}</div>
            <p className="pre">{c.body}</p>
          </div>
        ))}
        <ListFoot of={comments} none="No comments yet." more="Load more comments" />
        {!closed && can("case.comment") && (
          <CaseForm button="Add comment" busy={busy} onSaved={clear}
            problem={() => (values.comment.trim() ? null : "Write a comment first.")}
            send={() => add("comments", { body: values.comment.trim() }, "The comment was added.", comments.put)}>
            <Field id="comment" label="Add a comment" value={values.comment} onChange={set("comment")} rows={3} />
          </CaseForm>
        )}
      </section>

      <LinksSection {...section} />

      <DocumentsSection documents={documents} />

      <section className="section">
        <h2>Evidence</h2>
        {evidence.items.map((e) => (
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
        <ListFoot of={evidence} none="No evidence yet." more="Load more evidence" />
        {!closed && can("case.evidence") && (
          <details style={{ marginTop: 10 }}>
            <summary>Add evidence to this case</summary>
            {evidenceProblem && <Alert>{evidenceProblem}</Alert>}
            <EvidenceForm documents={documents} customer={customer} busy={busy} onProblem={setEvidenceProblem} onAdd={addEvidence} />
          </details>
        )}
      </section>

      <HistorySection item={item} lists={lists} colleagues={colleagues} revision={revision} />

      <details style={{ marginTop: 28 }}>
        <summary>Reference numbers</summary>
        <dl className="pairs">
          <Pair label="Case ID"><span className="mono">{item.id}</span></Pair>
          <Pair label="Last updated">{when(item.updated_at)}</Pair>
          {item.resolved_at && (
            <Pair label="Resolved">{when(item.resolved_at)}{item.resolved_by_subject && `, by ${person(item.resolved_by_subject).replace(/^You$/, "you")}`}</Pair>
          )}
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

export default function CaseDetailPage() {
  const { tenantId } = useStaff();
  const caseId = useParams().caseId as string | undefined;
  if (tenantId === null) return null;
  if (!caseId) return <article>{BACK}<Alert>Missing case ID.</Alert></article>;
  // A fresh page for each case, so nothing typed or still loading for one shows on another.
  return <CaseView key={caseId} tenantId={tenantId} caseId={caseId} />;
}
