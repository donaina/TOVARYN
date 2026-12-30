"use client";

import { useContext } from "react";

import { CasesContext } from "./cases";

export default function CasesPage() {
  const cases = useContext(CasesContext);
  if (cases === null || cases.loading) return null;
  return (
    <p className="muted">
      {cases.empty ? "Nothing to show. Open a case, or choose another status." : "Choose a case to work on it."}
    </p>
  );
}
