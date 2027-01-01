"use client";

// What a case holds besides its comments and evidence: the complaint and what the
// customer was told, tasks, related records, and the history.

import Link from "next/link";
import { useState } from "react";

import { CaseForm, ListFoot, useCasePart, useFields } from "@/components/case-form";
import { choose, type CaseLists } from "@/components/case-lists";
import type { Colleagues } from "@/components/staff";
import { useStaff } from "@/components/hooks";
import { Field, Pair } from "@/components/ui";
import { ACTIONS } from "@/lib/actions";
import type { CaseWire } from "@/lib/api";
import type { CaseAdditions, CaseHistoryWire, CaseLinkWire, CaseTaskWire, ContactKind } from "@/lib/cases";
import { when, words } from "@/lib/format";

/** Sends one addition. Resolves to what went wrong, or null once saved and shown. */
export type Add = <A extends keyof CaseAdditions>(
  _action: A, _body: CaseAdditions[A][0], _done: string, _show: (_saved: CaseAdditions[A][1]) => void
) => Promise<string | null>;

interface PartProps {
  item: CaseWire;
  lists: CaseLists;
  colleagues: Colleagues;
  busy: boolean;
  add: Add;
}

// ── Complaint ────────────────────────────────────────────────────────────────

const TOLD: Record<ContactKind, string> = { ACKNOWLEDGEMENT: "Told that the complaint arrived", FINAL_ANSWER: "Given a final answer" };

export function ComplaintSection({ item, lists, colleagues, busy, add }: PartProps) {
  const { can } = useStaff();
  const contacts = useCasePart("contacts", item.complaint ? item.id : null);
  const { values, set, clear } = useFields({ kind: "", method: "", at: "", note: "" });
  const c = item.complaint;
  if (!c) return null;
  const waiting = c.acknowledge_due_at !== null && !contacts.loading && !contacts.items.some((k) => k.kind === "ACKNOWLEDGEMENT");
  const late = waiting && item.status !== "CLOSED" && Date.parse(c.acknowledge_due_at as string) <= Date.now();

  return (
    <>
      <section className="section">
        <h2>What the customer said</h2>
        <blockquote className="said pre">{c.statement}</blockquote>
        <dl className="pairs">
          <Pair label="About">{lists.codeName("COMPLAINT_CATEGORY", c.category)}</Pair>
          <Pair label="Arrived">{when(c.received_at)}, {lists.codeName("CHANNEL", c.channel).toLowerCase()}</Pair>
          {waiting && <Pair label="Tell them it arrived by"><span className={late ? "late" : undefined}>{when(c.acknowledge_due_at as string)}{late && ", past"}</span></Pair>}
          {c.resolution_category && <Pair label="How it ended">{lists.codeName("RESOLUTION_CATEGORY", c.resolution_category)}</Pair>}
          {c.no_answer_reason && <Pair label="Why there is no final answer"><span className="pre">{c.no_answer_reason}</span></Pair>}
        </dl>
      </section>

      <section className="section">
        <h2>What the customer was told</h2>
        <p className="muted small">TOVARYN sends nothing. Contact the customer yourself, then record it here.</p>
        {contacts.items.map((k) => (
          <div key={k.id} className="told">
            <strong>{TOLD[k.kind] ?? words(k.kind)}</strong>
            <p className="pre">{k.note}</p>
            <div className="muted small">
              {when(k.contacted_at)}, {lists.codeName("CONTACT_METHOD", k.method).toLowerCase()}. Recorded by {colleagues.nameOf(k.recorded_by_subject).replace(/^You$/, "you")}
            </div>
          </div>
        ))}
        <ListFoot of={contacts} none="Nothing recorded yet." more="Load more contacts" />
        {item.status !== "CLOSED" && can("case.update") && (
          <CaseForm title="Record that you told the customer" button="Record contact" busy={busy} onSaved={clear}
            problem={() => (!values.kind ? "Choose what the customer was told."
              : !values.method ? "Choose how you told them."
              : !values.at ? "Say when you told them."
              : values.note.trim() ? null : "Write what the customer was told.")}
            send={() => add("contacts", {
              kind: values.kind as ContactKind, method: values.method, contacted_at: new Date(values.at).toISOString(), note: values.note.trim()
            }, "The contact was recorded.", contacts.put)}>
            <Field id="contact_kind" label="What were they told?" value={values.kind} onChange={set("kind")} disabled={busy}
              options={[{ value: "", label: "Choose one" }, { value: "ACKNOWLEDGEMENT", label: "That the complaint arrived" }, { value: "FINAL_ANSWER", label: "The final answer" }]} />
            <Field id="contact_method" label="How?" value={values.method} onChange={set("method")} disabled={busy} options={choose("Choose one", lists.codes.CONTACT_METHOD)} />
            <Field id="contact_at" label="When?" type="datetime-local" value={values.at} onChange={set("at")} disabled={busy} />
            <Field id="contact_note" label="What exactly?" value={values.note} onChange={set("note")} rows={3} disabled={busy}
              hint="This cannot be changed later. Correct a mistake with another entry." />
          </CaseForm>
        )}
      </section>
    </>
  );
}

// ── Tasks ────────────────────────────────────────────────────────────────────

function Task({ task, item, colleagues, busy, add, put }: Omit<PartProps, "lists"> & { task: CaseTaskWire; put: (_t: CaseTaskWire) => void }) {
  const { subject, can } = useStaff();
  const { values, set, clear } = useFields({ why: "" });
  const isOpen = task.status === "OPEN";
  const late = isOpen && task.due_at !== null && Date.parse(task.due_at) <= Date.now();
  const mayFinish = isOpen && item.status !== "CLOSED" && (can("case.update") || task.assignee_subject === subject);
  const finish = `tasks/${task.id}/finish` as const;
  return (
    <div className="entry">
      <div className="head">
        <div className="wrap-any">
          <strong>{task.title}</strong>
          <div className="muted small">
            {isOpen ? "To do" : task.status === "DONE" ? "Done" : "Cancelled"}
            {task.required && ", required before closing"}
            {task.assignee_subject && `, for ${colleagues.nameOf(task.assignee_subject).replace(/^You$/, "you")}`}
            {isOpen && task.due_at && <>, <span className={late ? "late" : undefined}>{late ? "was due" : "due"} {when(task.due_at)}</span></>}
            {task.finished_by_subject && task.finished_at && `, by ${colleagues.nameOf(task.finished_by_subject).replace(/^You$/, "you")} on ${when(task.finished_at)}`}
          </div>
          {task.cancel_reason && <p className="pre">{task.cancel_reason}</p>}
        </div>
        {mayFinish && (
          <CaseForm button="Mark as done" busy={busy} send={() => add(finish, { outcome: "DONE" }, "The task is done.", put)} />
        )}
      </div>
      {/* Clearing one's own closing rule needs someone who may close the case. */}
      {mayFinish && (!task.required || can("case.close")) && (
        <CaseForm title="Cancel this task" button="Cancel task" busy={busy} onSaved={clear}
          problem={() => (values.why.trim() ? null : "Say why the task is not needed.")}
          send={() => add(finish, { outcome: "CANCELLED", reason: values.why.trim() }, "The task was cancelled.", put)}>
          <Field id={`cancel-${task.id}`} label="Why is it not needed?" value={values.why} onChange={set("why")} rows={2} disabled={busy} />
        </CaseForm>
      )}
    </div>
  );
}

export function TasksSection(props: PartProps) {
  const { item, colleagues, busy, add } = props;
  const { can } = useStaff();
  const tasks = useCasePart("tasks", item.id);
  const { values, set, clear } = useFields({ title: "", who: "", due: "", required: "no" });
  const open = item.status !== "RESOLVED" && item.status !== "CLOSED";
  return (
    <section className="section">
      <h2>Tasks</h2>
      {tasks.items.map((t) => <Task key={t.id} task={t} item={item} colleagues={colleagues} busy={busy} add={add} put={tasks.put} />)}
      <ListFoot of={tasks} none="No tasks yet." more="Load more tasks" />
      {open && can("case.update") && (
        <CaseForm title="Add a task" button="Add task" busy={busy} onSaved={clear}
          problem={() => (values.title.trim() ? null : "Say what needs doing.")}
          send={() => add("tasks", {
            title: values.title.trim(),
            required: values.required === "yes",
            ...(values.who ? { assignee_subject: values.who } : {}),
            ...(values.due ? { due_at: new Date(values.due).toISOString() } : {})
          }, "The task was added.", tasks.put)}>
          <Field id="task_title" label="What needs doing?" value={values.title} onChange={set("title")} disabled={busy} />
          <Field id="task_required" label="Must it be done before the case closes?" value={values.required} onChange={set("required")} disabled={busy}
            options={[{ value: "no", label: "No" }, { value: "yes", label: "Yes" }]} />
          {colleagues.list !== null && (
            <Field id="task_who" label="Who is it for? (optional)" value={values.who} onChange={set("who")} disabled={busy}
              options={[{ value: "", label: "Anyone working on the case" }, ...colleagues.list.map((s) => ({ value: s.subject, label: s.display_name }))]}
              hint={item.restricted ? "On a restricted case, only the person or team it is with." : "Nobody is notified."} />
          )}
          <Field id="task_due" label="Due (optional)" type="datetime-local" value={values.due} onChange={set("due")} disabled={busy} />
        </CaseForm>
      )}
    </section>
  );
}

// ── Related records ──────────────────────────────────────────────────────────

const LINKED: Record<CaseLinkWire["linked_type"], string> = { CASE: "Another case", ACCOUNT: "Account", TRANSACTION: "Transaction" };

export function LinksSection({ item, lists, busy, add }: PartProps) {
  const { can } = useStaff();
  const links = useCasePart("links", item.id);
  const { values, set, clear } = useFields({ type: "ACCOUNT", reference: "" });
  const editable = item.status !== "CLOSED" && can("case.update");
  const typed = links.items.some((l) => l.linked_type !== "CASE");
  return (
    <section className="section">
      <h2>Related records</h2>
      {links.items.map((l) => (
        <div key={l.id} className="entry head">
          <div className="wrap-any">
            {l.linked_case ? (
              <>
                <strong><Link href={`/cases/${l.reference}`}>{l.linked_case.summary}</Link></strong>
                <div className="muted small">{lists.typeName(l.linked_case.case_type)}. {words(l.linked_case.status)}</div>
              </>
            ) : <><strong>{LINKED[l.linked_type]}</strong> <span className="mono">{l.reference}</span></>}
          </div>
          {editable && (
            <button type="button" className="text-button" disabled={busy} aria-label={`Remove ${l.linked_case?.summary ?? `${LINKED[l.linked_type]} ${l.reference}`}`}
              onClick={() => void add(`links/${l.id}/remove`, {}, "The related record was removed.", () => links.drop(l.id))}>Remove</button>
          )}
        </div>
      ))}
      <ListFoot of={links} none="No related records yet." more="Load more records" />
      {typed && <p className="muted small" style={{ marginTop: 10 }}>Account and transaction numbers are typed by staff and not checked with the core banking system.</p>}
      {editable && (
        <CaseForm title="Add a related record" button="Add record" busy={busy} onSaved={clear}
          problem={() => (values.reference.trim() ? null : values.type === "CASE" ? "Paste the other case’s ID." : "Type the number.")}
          send={() => add("links", { linked_type: values.type as CaseLinkWire["linked_type"], reference: values.reference.trim() }, "The related record was added.", links.put)}>
          <Field id="link_type" label="What is it?" value={values.type} onChange={set("type")} disabled={busy}
            options={Object.entries(LINKED).map(([value, label]) => ({ value, label }))} />
          <Field id="link_reference" label={values.type === "CASE" ? "Case ID" : `${LINKED[values.type as "ACCOUNT"]} number`} value={values.reference} onChange={set("reference")} disabled={busy}
            hint={values.type === "CASE" ? "Copy it from that case’s reference numbers." : "Never a card number."} />
        </CaseForm>
      )}
    </section>
  );
}

// ── History ──────────────────────────────────────────────────────────────────

const FACTS: Record<string, string> = {
  status: "Status", assignee_subject: "With", team_id: "Team", priority: "Priority", branch_code: "Branch", sla_due_at: "Deadline", resolution_category: "How it ended"
};

function Entry({ entry, lists, colleagues }: { entry: CaseHistoryWire; lists: CaseLists; colleagues: Colleagues }) {
  const shown = (fact: string, value: string | null | undefined): string => {
    if (!value) return fact === "assignee_subject" ? "nobody" : "none";
    switch (fact) {
      case "assignee_subject": return colleagues.nameOf(value);
      case "team_id": return lists.teamName(value);
      case "branch_code": return lists.branchName(value);
      case "sla_due_at": return when(value);
      case "resolution_category": return lists.codeName("RESOLUTION_CATEGORY", value);
      default: return words(value);
    }
  };
  const changed = Object.keys(FACTS).filter((f) => (entry.before[f] ?? null) !== (entry.after[f] ?? null));
  return (
    <li className="entry">
      <strong>{ACTIONS[entry.action] ?? words(entry.action)}</strong>
      <div className="muted small wrap-any">{colleagues.nameOf(entry.actor_subject)}, {when(entry.at)}</div>
      {entry.about && <p className="wrap-any">{entry.about}</p>}
      {entry.text && <p className="pre">{entry.text}</p>}
      {changed.map((f) => (
        <div key={f} className="small">{FACTS[f]}: {f in entry.before && entry.action !== "case.created" ? `${shown(f, entry.before[f])} → ` : ""}{shown(f, entry.after[f])}</div>
      ))}
    </li>
  );
}

/** Asked for only when wanted: reading it on a restricted case is recorded. */
export function HistorySection({ item, lists, colleagues, revision }: Pick<PartProps, "item" | "lists" | "colleagues"> & { revision: number }) {
  const [wanted, setWanted] = useState(false);
  const history = useCasePart("timeline", wanted ? item.id : null, revision);
  return (
    <section className="section">
      <h2>History</h2>
      <button type="button" className="btn" style={{ marginTop: 12 }} aria-expanded={wanted} onClick={() => setWanted(!wanted)}>{wanted ? "Hide history" : "Show history"}</button>
      {wanted && (
        <>
          <ol className="plain">{history.items.map((e) => <Entry key={e.id} entry={e} lists={lists} colleagues={colleagues} />)}</ol>
          <ListFoot of={history} none="Nothing yet." more="Load older history" />
        </>
      )}
    </section>
  );
}
