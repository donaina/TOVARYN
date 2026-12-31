"use client";

// The institution's own case types and branches. Both may be empty: then the
// built-in types are offered and cases are not kept by branch.

import { useLoad, useStaff } from "@/components/hooks";
import { listBranches, listCaseTypes, type BranchChoice, type CaseTypeChoice } from "@/lib/api";
import { words } from "@/lib/format";

export function useCaseLists() {
  const { tenantId } = useStaff();
  const { data, loading, error } = useLoad<{ types: CaseTypeChoice[]; branches: BranchChoice[] }>(
    // Asked for at once, not after the person's permissions arrive. Otherwise a
    // form would look ready, then lock again just as it is being sent.
    tenantId,
    () => Promise.all([listCaseTypes(tenantId as string), listBranches(tenantId as string)])
      .then(([types, branches]) => ({ types, branches })),
    "The lists of case types and branches could not be loaded."
  );
  return {
    loading,
    error,
    types: data?.types ?? [],
    /** Where this person can open a case. */
    branches: (data?.branches ?? []).filter((b) => b.mine),
    typeName: (code: string) => data?.types.find((t) => t.code === code)?.label ?? words(code),
    branchName: (code: string) => data?.branches.find((b) => b.code === code)?.label ?? code
  };
}
