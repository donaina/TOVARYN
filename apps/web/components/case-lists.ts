"use client";

// The institution's own case types, branches and teams. Each may be empty. With no
// types the built-in ones are offered; with no branches cases are not kept by branch.

import { useLoad, useStaff } from "@/components/hooks";
import { listBranches, listCaseTypes, listTeams, type BranchChoice, type CaseTypeChoice, type TeamChoice } from "@/lib/api";
import { words } from "@/lib/format";

export function useCaseLists() {
  const { tenantId } = useStaff();
  const { data, loading, error } = useLoad<{ types: CaseTypeChoice[]; branches: BranchChoice[]; teams: TeamChoice[] }>(
    // Asked for at once, not after the person's permissions arrive. Otherwise a
    // form would look ready, then lock again just as it is being sent.
    tenantId,
    () => Promise.all([listCaseTypes(tenantId as string), listBranches(tenantId as string), listTeams(tenantId as string)])
      .then(([types, branches, teams]) => ({ types, branches, teams })),
    "The lists of case types, branches and teams could not be loaded."
  );
  return {
    loading,
    error,
    types: data?.types ?? [],
    /** Where this person can open a case. */
    branches: (data?.branches ?? []).filter((b) => b.mine),
    typeName: (code: string) => data?.types.find((t) => t.code === code)?.label ?? words(code),
    branchName: (code: string) => data?.branches.find((b) => b.code === code)?.label ?? code,
    /** Only teams in use are listed. */
    teamName: (id: string) => data?.teams.find((t) => t.id === id)?.label ?? (data === null ? "…" : "A team no longer in use")
  };
}
