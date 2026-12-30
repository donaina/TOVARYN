// The menu beside every page. Hidden until someone has signed in.

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { getDashboardCounts } from "@/lib/api";
import { roleName } from "@/lib/format";
import { useAuth } from "./auth-provider";

const COUNTS_CHANGED = "tovaryn:counts-changed";

/** Call after a change that moves the numbers in the menu. */
export function countsChanged(): void {
  window.dispatchEvent(new Event(COUNTS_CHANGED));
}

/** Goes up each time `countsChanged` is called, so a list can load again. */
export function useCountsRevision(): number {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const bump = () => setRevision((r) => r + 1);
    window.addEventListener(COUNTS_CHANGED, bump);
    return () => window.removeEventListener(COUNTS_CHANGED, bump);
  }, []);
  return revision;
}

export function Nav() {
  const { username, roles, isAuthenticated, tenantId, can, logout } = useAuth();
  const path = usePathname();
  const [counts, setCounts] = useState<{ approvals: number; cases: number } | null>(null);

  const countsCases = can("case.view");
  useEffect(() => {
    if (!isAuthenticated || tenantId === null || !countsCases) return;
    let current = true;
    const load = () => {
      getDashboardCounts(tenantId).then(
        (c) => {
          if (!current) return;
          const by = c.cases.by_status;
          setCounts({
            approvals: c.operational_requests.by_status.PENDING_APPROVAL ?? 0,
            cases: c.cases.total - (by.RESOLVED ?? 0) - (by.CLOSED ?? 0)
          });
        },
        () => { if (current) setCounts(null); } // The menu works without its numbers.
      );
    };
    load();
    window.addEventListener(COUNTS_CHANGED, load);
    return () => {
      current = false;
      window.removeEventListener(COUNTS_CHANGED, load);
    };
  }, [isAuthenticated, tenantId, countsCases, path]);

  if (!isAuthenticated) return null;

  const items = [
    { label: "Home", href: "/dashboard" },
    { label: "Approvals", href: "/operational-requests", count: counts?.approvals, needs: "request.view" },
    { label: "Customers", href: "/customers", also: "/onboarding", needs: "customer.read" },
    { label: "Cases", href: "/cases", count: counts?.cases, needs: "case.view" },
    { label: "Notifications", href: "/notifications", needs: "notification.view" },
    { label: "Audit trail", href: "/audit", needs: "audit.view" }
  ].filter((item) => item.needs === undefined || can(item.needs));

  const isHere = (item: { href: string; also?: string }) =>
    [item.href, item.also].some((p) => p !== undefined && (path === p || path.startsWith(`${p}/`)));

  return (
    <header className="menu">
      <div className="menu-inner">
        <Link href="/dashboard" className="brand">TOVARYN</Link>
        <nav aria-label="Main">
          <ul>
            {items.map((item) => (
              <li key={item.href}>
                <Link href={item.href} aria-current={isHere(item) ? "page" : undefined}>
                  <span>{item.label}</span>
                  {!!item.count && <span className="count">{item.count}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="who">
          <strong>{username ?? "Signed in"}</strong>
          {roles.length > 0 && <span>{roles.map(roleName).join(", ")}</span>}
          <button type="button" className="text-button" onClick={logout}>Sign out</button>
        </div>
      </div>
    </header>
  );
}
