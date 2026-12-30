"use client";

// Messages TOVARYN was asked to send, and what became of them. Read only.

import Link from "next/link";
import { useState } from "react";

import { useLoad, useStaff } from "@/components/hooks";
import { useColleagues } from "@/components/staff";
import { Alert, Field, Pair, errorText } from "@/components/ui";
import { listNotifications, type NotificationPage, type NotificationWire } from "@/lib/api";
import { masked, plural, when, words } from "@/lib/format";

// The mail provider taking a message is not the message arriving.
const STATUS: Record<string, string> = {
  QUEUED: "Waiting to be sent",
  SENDING: "Being sent",
  PROVIDER_ACCEPTED: "Sent, delivery not confirmed",
  DELIVERED: "Delivered",
  FAILED: "Not delivered",
  EXPIRED: "Expired before it was sent",
  CANCELLED: "Cancelled"
};
const CHOICES = [{ value: "", label: "All notifications" }, ...Object.entries(STATUS).map(([value, label]) => ({ value, label }))];

const ABOUT: Record<string, { label: string; href: string; needs: string }> = {
  OPERATIONAL_REQUEST: { label: "Request", href: "/operational-requests/", needs: "request.view" },
  CASE: { label: "Case", href: "/cases/", needs: "case.view" }
};

const TITLES: Record<string, string> = {
  "operation.result.succeeded": "Change confirmed",
  "operation.result.failed": "Change not carried out",
  "operation.result.unknown": "Change not confirmed"
};

/** "request.decision.approved" → "Request approved": the last word says what happened. */
const title = (key: string) => {
  if (TITLES[key]) return TITLES[key];
  const parts = key.split(".");
  return words([parts[0], parts.at(-1)].join(" "));
};

function Details({ item, sentBy, can }: { item: NotificationWire; sentBy: string; can: (_p: string) => boolean }) {
  const about = ABOUT[item.business_reference.type];
  return (
    <dl className="pairs">
      <Pair label={about?.label ?? words(item.business_reference.type)}>
        {about && can(about.needs)
          ? <Link href={`${about.href}${item.business_reference.id}`} className="mono">{item.business_reference.id}</Link>
          : <span className="mono">{item.business_reference.id}</span>}
      </Pair>
      <Pair label="Asked for by">{sentBy}</Pair>
      <Pair label="Message">{item.template_key}, version {item.template_version}</Pair>
      {item.deliveries.map((d) => (
        <Pair key={d.attempt} label={`Attempt ${d.attempt}`}>
          {d.status === "ACCEPTED" ? "Taken by the mail provider" : `Failed: ${d.error_message ?? d.error_code ?? "no reason given"}`}, {when(d.created_at)}
        </Pair>
      ))}
      {item.deliveries.length === 0 && <Pair label="Attempts">None yet</Pair>}
      {item.receipt && <Pair label="Provider’s report">{item.receipt.status === "DELIVERED" ? "Delivered" : "Not delivered"}, {when(item.receipt.received_at)}</Pair>}
      {item.expires_at && <Pair label="Not sent after">{when(item.expires_at)}</Pair>}
      <Pair label="Correlation ID"><span className="mono">{item.correlation_id}</span></Pair>
    </dl>
  );
}

export default function NotificationsPage() {
  const { tenantId, can } = useStaff();
  const colleagues = useColleagues();
  const [status, setStatus] = useState("");
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const allowed = can("notification.view");
  const query = { status: status || undefined };
  const { data, loading, error, setData } = useLoad<NotificationPage>(
    tenantId !== null && allowed ? `${tenantId}/${status}` : null,
    () => listNotifications(tenantId as string, query),
    "The notifications could not be loaded."
  );
  if (tenantId === null) return null;

  const loadMore = () => {
    if (!data?.page.next_cursor) return;
    setMore({ busy: true, error: null });
    listNotifications(tenantId, { ...query, cursor: data.page.next_cursor }).then(
      (page) => {
        // The filter may have changed while this was on its way.
        setData((d) => (d?.page.next_cursor === data.page.next_cursor ? { ...page, data: [...d.data, ...page.data] } : d));
        setMore({ busy: false, error: null });
      },
      (err) => setMore({ busy: false, error: errorText(err, "More notifications could not be loaded.") })
    );
  };

  return (
    <div className="page">
      <h1>Notifications</h1>
      {!allowed && <p className="muted" style={{ marginTop: 16 }}>Your role does not include notifications.</p>}
      {allowed && (
        <>
          <p className="muted" style={{ marginTop: 6 }}>Messages TOVARYN was asked to send, newest first.</p>
          <div className="filters" style={{ maxWidth: 340 }}>
            <Field id="status" label="Show" value={status} onChange={setStatus} options={CHOICES} />
          </div>
        </>
      )}
      {loading && <p className="section muted">Loading notifications…</p>}
      {error && <Alert>{error}</Alert>}
      {data?.data.length === 0 && <p className="section muted">{status ? "No notifications with this status." : "Nothing has been sent yet."}</p>}
      {data && data.data.length > 0 && (
        <ol className="trail">
          {data.data.map((n) => (
            <li key={n.id}>
              <details>
                <summary>
                  <span className="trail-when">{when(n.created_at)}</span>
                  <strong>{title(n.template_key)}</strong>
                  <span className="trail-who">{n.audience === "STAFF" ? "Staff" : "Customer"}, {masked(n.recipient_masked)}</span>
                  <span className={n.status === "FAILED" || n.status === "EXPIRED" ? "late" : undefined}>
                    {STATUS[n.status] ?? words(n.status)}{n.status === "FAILED" && n.attempt_count > 1 ? ` after ${plural(n.attempt_count, "attempt")}` : ""}
                  </span>
                </summary>
                <Details item={n} sentBy={colleagues.nameOf(n.created_by_subject)} can={can} />
              </details>
            </li>
          ))}
        </ol>
      )}
      {data?.page.next_cursor && (
        <button type="button" className="btn" style={{ marginTop: 20 }} onClick={loadMore} disabled={more.busy}>{more.busy ? "Loading…" : "Load more"}</button>
      )}
      {more.error && <Alert>{more.error}</Alert>}
    </div>
  );
}
