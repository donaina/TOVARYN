"use client";

import { useEffect, useRef, useState } from "react";

import { readCustomer } from "@/lib/api";

const AT_ONCE = 4;

/**
 * Names for customer references. TOVARYN keeps only the reference; the name
 * lives in the core banking system, so each is asked for once and a few at a
 * time. A name that cannot be read is left out and the reference stays.
 */
export function useCustomerNames(references: readonly (string | null | undefined)[]): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  const waiting = useRef<string[]>([]);
  const running = useRef(0);
  const wanted = [...new Set(references.filter((r): r is string => !!r))].join("\n");

  useEffect(() => {
    const next = () => {
      while (running.current < AT_ONCE) {
        const reference = waiting.current.shift();
        if (reference === undefined) return;
        running.current++;
        readCustomer(reference)
          .then((c) => setNames((n) => ({ ...n, [reference]: c.display_name })), () => {})
          .finally(() => {
            running.current--;
            next();
          });
      }
    };
    for (const reference of wanted === "" ? [] : wanted.split("\n")) {
      if (asked.current.has(reference)) continue;
      asked.current.add(reference);
      waiting.current.push(reference);
    }
    next();
  }, [wanted]);

  return names;
}
