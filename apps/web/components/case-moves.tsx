"use client";

// Giving a case to someone, and changing how urgent it is or when it is due.

import { CaseForm, useFields } from "@/components/case-form";
import { choose, type CaseLists } from "@/components/case-lists";
import { AssignTo, type Colleagues } from "@/components/staff";
import { useStaff } from "@/components/hooks";
import { Field } from "@/components/ui";
import type { CaseWire } from "@/lib/api";
import type { CaseChanges } from "@/lib/cases";
import { when, words } from "@/lib/format";

export const PRIORITIES = ["LOW", "NORMAL", "HIGH"].map((p) => ({ value: p, label: words(p) }));

type Body<A extends keyof CaseChanges> = Omit<CaseChanges[A][0], "expected_version">;
export type Change = <A extends keyof CaseChanges>(_action: A, _body: Body<A>, _done: string) => Promise<string | null>;

interface MoveProps {
  item: CaseWire;
  lists: CaseLists;
  busy: boolean;
  change: Change;
}

function Team({ item, lists, busy, change }: MoveProps) {
  const { values, set, clear } = useFields({ team: "" });
  const teams = lists.teams.filter((t) => t.id !== item.team_id).map((t) => ({ code: t.id, label: t.label }));
  if (teams.length === 0) return null;
  return (
    <CaseForm title="Give to a team" button="Give to team" busy={busy} onSaved={clear}
      problem={() => (values.team ? null : "Choose a team.")}
      send={() => change("assign", { team_id: values.team }, "The case was given to the team.")}>
      <Field id="team" label="Team" value={values.team} onChange={set("team")} options={choose("Choose a team", teams)} disabled={busy}
        hint={`It waits in the team’s list until someone takes it.${item.assignee_subject === null ? "" : " The person who has it now loses it."}`} />
    </CaseForm>
  );
}

function Priority({ item, busy, change }: MoveProps) {
  const { values, set, clear } = useFields({ priority: "" });
  const others = PRIORITIES.filter((p) => p.value !== item.priority);
  return (
    <CaseForm title="Change priority" button="Change priority" busy={busy} onSaved={clear}
      problem={() => (values.priority ? null : "Choose a priority.")}
      send={() => change("priority", { priority: values.priority }, "The priority was changed.")}>
      <Field id="priority" label="Priority" value={values.priority} onChange={set("priority")} disabled={busy}
        options={[{ value: "", label: `Now ${words(item.priority).toLowerCase()}` }, ...others]} />
    </CaseForm>
  );
}

function Escalate({ busy, change }: MoveProps) {
  const { values, set, clear } = useFields({ why: "" });
  return (
    <CaseForm title="Escalate" button="Escalate case" busy={busy} onSaved={clear}
      problem={() => (values.why.trim() ? null : "Say why it needs more attention.")}
      send={() => change("escalate", { reason: values.why.trim() }, "The case was escalated.")}>
      <Field id="escalate_reason" label="Why does it need more attention?" value={values.why} onChange={set("why")} rows={3} disabled={busy}
        hint="It becomes high priority, and goes to another team if your institution set one for this type. Nobody is notified." />
    </CaseForm>
  );
}

function Deadline({ item, busy, change }: MoveProps) {
  const { values, set, clear } = useFields({ due: "", why: "" });
  const label = item.sla_due_at ? "Move the deadline" : "Set a deadline";
  return (
    <CaseForm title={label} button={label} busy={busy} onSaved={clear}
      problem={() => (!values.due ? "Choose the new deadline." : values.why.trim() ? null : "Say why the deadline is changing.")}
      send={() => change("deadline", { due_at: new Date(values.due).toISOString(), reason: values.why.trim() }, "The deadline was changed.")}>
      <Field id="due" label="New deadline" type="datetime-local" value={values.due} onChange={set("due")} disabled={busy}
        hint={item.first_due_at ? `The first deadline, ${when(item.first_due_at)}, is kept and still counted.` : undefined} />
      <Field id="deadline_reason" label="Why?" value={values.why} onChange={set("why")} rows={2} disabled={busy} />
    </CaseForm>
  );
}

function Branch({ item, lists, busy, change }: MoveProps) {
  const { values, set, clear } = useFields({ branch: "", why: "" });
  const branches = lists.allBranches.filter((b) => b.code !== item.branch_code);
  if (branches.length === 0) return null;
  const leaving = branches.some((b) => b.code === values.branch && !b.mine);
  return (
    <CaseForm title={item.branch_code ? "Move to another branch" : "Give it a branch"} button="Move case" busy={busy} onSaved={clear}
      problem={() => (!values.branch ? "Choose a branch." : values.why.trim() ? null : "Say why the case is moving.")}
      send={() => change("branch", { branch_code: values.branch, reason: values.why.trim() }, "The case was moved.")}>
      <Field id="branch" label="Branch" value={values.branch} onChange={set("branch")} disabled={busy} options={choose("Choose a branch", branches)}
        hint={leaving ? "That branch is not on your profile, so you will not see this case again."
          : "The person and team it is with now are cleared."} />
      <Field id="branch_reason" label="Why?" value={values.why} onChange={set("why")} rows={2} disabled={busy} />
    </CaseForm>
  );
}

/** Folded forms for everything that can be changed about a case, by what this person may do. */
export function CaseMoves({ colleagues, ...props }: MoveProps & { colleagues: Colleagues }) {
  const { subject, can } = useStaff();
  const { item, lists, busy, change } = props;
  const open = item.status !== "RESOLVED" && item.status !== "CLOSED";
  const limits = [
    item.restricted && "This is a restricted case: giving it to someone lets them see it.",
    item.branch_code && `They see it only if their profile covers ${lists.branchName(item.branch_code)}. TOVARYN cannot check that for you.`
  ].filter(Boolean).join(" ");
  return (
    <>
      {open && can("case.assign") && (
        <>
          <details>
            <summary>Assign to someone else</summary>
            {limits && <p className="muted small" style={{ marginTop: 10, maxWidth: 560 }}>{limits}</p>}
            <AssignTo
              key={`${item.id}/${item.assignee_subject}`}
              colleagues={colleagues}
              except={[item.assignee_subject, subject]}
              busy={busy}
              onAssign={(assignee_subject) => void change("assign", { assignee_subject }, "The case was assigned.")}
            />
          </details>
          <Team {...props} />
        </>
      )}
      {open && can("case.update") && <><Priority {...props} /><Escalate {...props} /></>}
      {open && can("case.deadline") && item.sla_state !== "PAUSED" && <Deadline {...props} />}
      {can("case.assign") && <Branch {...props} />}
    </>
  );
}
