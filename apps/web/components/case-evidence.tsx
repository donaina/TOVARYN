"use client";

// Adding evidence to a case: a document held in TOVARYN, or the reference of
// something kept elsewhere. Evidence names one exact version of a document.

import { useState } from "react";

import { useRecordDocuments, type RecordDocuments } from "@/components/documents";
import { useStaff } from "@/components/hooks";
import { Field } from "@/components/ui";
import type { CaseActionBodies } from "@/lib/api";
import type { DocumentSummary } from "@/lib/documents";

export function EvidenceForm({ documents, customer, busy, onProblem, onAdd }: {
  /** The case's own documents. */
  documents: RecordDocuments;
  /** The customer the case is about: their documents can be used too. */
  customer: string | null;
  busy: boolean;
  onProblem: (_text: string) => void;
  onAdd: (_body: CaseActionBodies["evidence"]) => Promise<boolean>;
}) {
  const { can } = useStaff();
  const theirs = useRecordDocuments("CUSTOMER", can("customer.read") ? customer : null);
  const [where, setWhere] = useState<"here" | "elsewhere">("here");
  const [chosen, setChosen] = useState("");
  const [reference, setReference] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");

  const ready = new Map<string, DocumentSummary>();
  for (const d of [...(documents.data?.items ?? []), ...(theirs.data?.items ?? [])]) {
    if (d.current_version !== null) ready.set(d.id, d);
  }
  const here = documents.on && where === "here";
  const version = ready.get(chosen)?.current_version ?? null;

  const add = async () => {
    if (here && version === null) return onProblem("Choose a document first.");
    if (!here && (!reference.trim() || !title.trim())) return onProblem("Evidence needs a document reference and a title.");
    if (!title.trim()) return onProblem("Give the evidence a title.");
    const done = await onAdd({
      ...(here && version !== null ? { document_version_id: version.id } : { document_reference: reference.trim() }),
      title: title.trim(),
      ...(note.trim() ? { note: note.trim() } : {})
    });
    if (!done) return;
    setChosen("");
    setReference("");
    setTitle("");
    setNote("");
  };

  return (
    <div className="stack">
      {documents.on && (
        <Field id="evidence_where" label="Where is it?" value={where} onChange={(v) => setWhere(v as "here" | "elsewhere")} disabled={busy}
          options={[{ value: "here", label: "A document in TOVARYN" }, { value: "elsewhere", label: "Kept somewhere else" }]} />
      )}
      {here ? (
        <Field
          id="evidence_document"
          label="Document"
          value={chosen}
          disabled={busy}
          onChange={(id) => {
            // Suggest the document's title, but never over what someone typed.
            if (!title.trim() || title === ready.get(chosen)?.title) setTitle(ready.get(id)?.title ?? "");
            setChosen(id);
          }}
          options={[
            { value: "", label: ready.size === 0 ? "None are ready to use" : "Choose a document" },
            ...[...ready.values()].map((d) => ({ value: d.id, label: `${d.title} (${d.document_type_label.toLowerCase()}${d.current_version?.check_state === "REJECTED" ? ", rejected" : ""})` }))
          ]}
          hint={`Documents of this case${theirs.record === null ? "" : " and its customer"} that passed their virus check. The file in use now is the one kept as evidence, even if it is replaced later.`}
        />
      ) : (
        <Field id="reference" label="Document reference" value={reference} onChange={setReference} disabled={busy} />
      )}
      <Field id="title" label="Title" value={title} onChange={setTitle} disabled={busy} />
      <Field id="evidence_note" label="Note (optional)" value={note} onChange={setNote} disabled={busy} />
      <button type="button" className="btn" disabled={busy} onClick={() => void add()}>Add evidence</button>
    </div>
  );
}
