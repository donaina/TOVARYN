"use client";

// The institution's own case types, complaint lists, branches and teams. Each may be
// empty. With no types the built-in ones are offered; with no branches cases are not
// kept by branch.

import { useMemo } from "react";

import { useLoad, useStaff } from "@/components/hooks";
import { listBranches, listCaseTypes, listTeams, type BranchChoice, type CaseTypeChoice, type CodeLists, type TeamChoice } from "@/lib/api";
import { words } from "@/lib/format";

const NO_CODES: CodeLists = { COMPLAINT_CATEGORY: [], CHANNEL: [], RESOLUTION_CATEGORY: [], CONTACT_METHOD: [] };

export function useCaseLists() {
  const { tenantId } = useStaff();
  const { data, loading, error } = useLoad<{ types: CaseTypeChoice[]; codes: CodeLists; branches: BranchChoice[]; teams: TeamChoice[] }>(
    // Asked for at once, not after the person's permissions arrive. Otherwise a
    // form would look ready, then lock again just as it is being sent.
    tenantId,
    () => Promise.all([listCaseTypes(tenantId as string), listBranches(tenantId as string), listTeams(tenantId as string)])
      .then(([{ items: types, codes }, branches, teams]) => ({ types, codes, branches, teams })),
    "The lists of case types, branches and teams could not be loaded."
  );
  return useMemo(() => ({
    loading,
    error,
    types: data?.types ?? [],
    codes: { ...NO_CODES, ...data?.codes },
    /** Where this person can open a case. */
    branches: (data?.branches ?? []).filter((b) => b.mine),
    /** Where this person can move a case. */
    allBranches: data?.branches ?? [],
    teams: data?.teams ?? [],
    typeName: (code: string) => data?.types.find((t) => t.code === code)?.label ?? words(code),
    branchName: (code: string) => data?.branches.find((b) => b.code === code)?.label ?? code,
    codeName: (list: keyof CodeLists, code: string) => data?.codes?.[list]?.find((c) => c.code === code)?.label ?? words(code),
    /** Only teams in use are listed. */
    teamName: (id: string) => data?.teams.find((t) => t.id === id)?.label ?? (data === null ? "…" : "A team no longer in use")
  }), [data, loading, error]);
}

export type CaseLists = ReturnType<typeof useCaseLists>;

/** Choices for a field, after an empty one that says what to do. */
export const choose = (first: string, items: readonly { code: string; label: string }[]) =>
  [{ value: "", label: first }, ...items.map((i) => ({ value: i.code, label: i.label }))];
