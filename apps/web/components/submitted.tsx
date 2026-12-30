"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { Pair, Sign } from "@/components/ui";

/** Shown once a request is in: one person has signed, a second still has to. */
export function Submitted({ requestId, title, children, back }: {
  requestId: string;
  title: string;
  children: ReactNode;
  back: { href: string; label: string };
}) {
  return (
    <div className="page narrow" role="status">
      <Sign status="PENDING_APPROVAL" size={64} />
      <h1 style={{ marginTop: 20 }}>{title}</h1>
      <p style={{ marginTop: 10 }}>
        Someone else must approve it before anything changes. You cannot approve your own request.
      </p>
      <dl className="tiles">{children}</dl>
      <div className="row" style={{ marginTop: 24 }}>
        <Link href={`/operational-requests/${requestId}`} className="btn primary">See the request</Link>
        <Link href={back.href} className="btn">{back.label}</Link>
      </div>
      <dl className="pairs" style={{ marginTop: 24 }}>
        <Pair label="Request ID"><span className="mono">{requestId}</span></Pair>
      </dl>
    </div>
  );
}
