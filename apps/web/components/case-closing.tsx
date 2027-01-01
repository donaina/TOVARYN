"use client";

// What must be done before a case closes, done and not done, and closing it.

import { CaseForm, useFields } from "@/components/case-form";
import { choose, type CaseLists } from "@/components/case-lists";
import type { Change } from "@/components/case-moves";
import { useStaff } from "@/components/hooks";
import { Field } from "@/components/ui";
import type { CaseWire } from "@/lib/api";

/** Each rule that applies to this case. The server worked out which are unmet. */
function rulesFor(item: CaseWire): { code: string; rule: string; unmet: string | null }[] {
  const unmet = new Map((item.closure_blockers ?? []).map((b) => [b.code, b.message]));
  const complaint = item.kind === "COMPLAINT";
  const rule = (code: string, text: string, applies = true) => (applies ? [{ code, rule: text, unmet: unmet.get(code) ?? null }] : []);
  return [
    ...rule("NOT_RESOLVED", "It is resolved"),
    ...rule("REQUIRED_TASK_OPEN", "Every required task is finished"),
    ...rule("EVIDENCE_MISSING", "There is evidence", item.evidence_required),
    ...rule("ACKNOWLEDGEMENT_MISSING", "The customer was told the complaint arrived", complaint && item.acknowledgement_required),
    ...rule("FINAL_ANSWER_MISSING", "The customer was given a final answer", complaint),
    ...rule("SECOND_PERSON_NEEDED", "Someone else closes it", item.second_person_closes)
      // Nobody has resolved it yet, so it is not known who that will be.
      .map((r) => (unmet.has("NOT_RESOLVED") ? { ...r, unmet: "Whoever resolves it cannot close it." } : r))
  ];
}

function Checks({ item }: { item: CaseWire }) {
  return (
    <ul className="checks">
      {rulesFor(item).map(({ code, rule, unmet }) => (
        <li key={code} data-done={unmet === null}>
          <strong>{unmet === null ? "Done" : "Not yet"}</strong>
          <span>{rule}.{unmet !== null && <small>{unmet}</small>}</span>
        </li>
      ))}
    </ul>
  );
}

export function Closing({ item, busy, change }: { item: CaseWire; busy: boolean; change: Change }) {
  const { can } = useStaff();
  const { values, set, clear } = useFields({ why: "" });
  if (item.status === "CLOSED") return null;
  if (item.status !== "RESOLVED") {
    return <details><summary>What must be done before it closes</summary><Checks item={item} /></details>;
  }
  const blockers = (item.closure_blockers ?? []).map((b) => b.code);
  const unanswered = blockers.includes("FINAL_ANSWER_MISSING");
  const ready = blockers.every((code) => code === "FINAL_ANSWER_MISSING");
  return (
    <section className="section" aria-labelledby="closing">
      <h2 id="closing">Before this case closes</h2>
      <Checks item={item} />
      {item.linked_request_ids.length > 0 && (
        <p className="muted small" style={{ marginTop: 12 }}>
          Closing changes nothing in the core banking system. If a linked request has a change that is not confirmed, it stays that way.
        </p>
      )}
      {can("case.close") && ready && (
        <CaseForm button="Close case" primary busy={busy} onSaved={clear}
          problem={() => (unanswered && !values.why.trim() ? "Record the final answer below, or say why there is none." : null)}
          send={() => change("close", unanswered ? { no_answer_reason: values.why.trim() } : {}, "The case was closed.")}>
          {unanswered && (
            <Field id="no_answer_reason" label="Why is there no final answer?" value={values.why} onChange={set("why")} rows={2} disabled={busy}
              hint="Only if the customer could not be given one. Otherwise record the answer under “What the customer was told”." />
          )}
        </CaseForm>
      )}
    </section>
  );
}

/** Resolving, and sending back or reopening. */
export function Outcome({ item, lists, busy, change }: { item: CaseWire; lists: CaseLists; busy: boolean; change: Change }) {
  const { can } = useStaff();
  const { values, set, clear } = useFields({ note: "", category: "", why: "" });
  const closed = item.status === "CLOSED";
  const complaint = item.kind === "COMPLAINT";

  if (closed || item.status === "RESOLVED") {
    if (!can(closed ? "case.close" : "case.update")) return null;
    return (
      <CaseForm title={closed ? "Reopen this case" : "Send this case back"} button={closed ? "Reopen case" : "Send back"} primary busy={busy} onSaved={clear}
        problem={() => (values.why.trim() ? null : "Say why the case needs more work.")}
        send={() => (closed
          ? change("reopen", { reason: values.why.trim() }, "The case was reopened.")
          : change("status", { status: "IN_PROGRESS", reason: values.why.trim() }, "The case was sent back."))}>
        <Field id="reason" label="Why does it need more work?" value={values.why} onChange={set("why")} rows={3} disabled={busy} />
      </CaseForm>
    );
  }
  if (!can("case.update")) return null;
  return (
    <CaseForm title="Resolve this case" button="Resolve case" primary busy={busy} onSaved={clear}
      problem={() => (!values.note.trim() ? "Say how the case was resolved." : complaint && !values.category ? "Choose how the complaint ended." : null)}
      send={() => change("status", {
        status: "RESOLVED", note: values.note.trim(), ...(complaint ? { resolution_category: values.category } : {})
      }, "The case was resolved.")}>
      {complaint && (
        <Field id="resolution_category" label="How did the complaint end?" value={values.category} onChange={set("category")} disabled={busy}
          options={choose("Choose one", lists.codes.RESOLUTION_CATEGORY)} />
      )}
      <Field id="resolution" label="How was it resolved?" value={values.note} onChange={set("note")} rows={3} disabled={busy}
        hint={item.second_person_closes ? "Whoever resolves it cannot also close it." : undefined} />
    </CaseForm>
  );
}
