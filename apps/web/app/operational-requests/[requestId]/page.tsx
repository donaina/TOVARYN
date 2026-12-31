"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useCustomerNames } from "@/components/customer-names";
import { Documents } from "@/components/documents";
import { useAttempt, useLoad, useStaff } from "@/components/hooks";
import { Settle, SettledBy } from "@/components/settle";
import { useReasons } from "@/components/reason-field";
import { AssignTo, useColleagues, type Colleagues } from "@/components/staff";
import { Alert, Field, Pair, Sign, Tile, errorText, isSignedOut, requestState } from "@/components/ui";
import {
  REQUEST_TYPES,
  getOperationalRequest,
  listLegalForms,
  listOffices,
  listSavingsProducts,
  moveRequest,
  readCustomer,
  requestTypeLabel,
  type OperationalRequestDetail,
  type RequestMoves,
} from "@/lib/api";
import { day, masked, when, words } from "@/lib/format";
import { useApprovals } from "../approvals";

/** What the maker asks for, as one sentence. */
function statement(request: OperationalRequestDetail, customer: string | null, product: string | null): string {
  const maker = request.maker.display_name;
  const { command } = request;
  if (command && "new_phone_masked" in command) {
    const last = command.new_phone_masked.replace(/\D/g, "");
    return `${maker} asks to change ${customer}’s phone number${last ? ` to one ending ${last}` : ""}.`;
  }
  if (command && "firstname" in command) {
    return `${maker} asks to add ${command.firstname} ${command.lastname} as a customer.`;
  }
  if (command && "product_id" in command) {
    return `${maker} asks to apply for ${product ?? `product ${command.product_id}`} for ${customer}.`;
  }
  return `${maker} submitted this request.`;
}

/** What happened after approval, in words that never claim more than is known. */
function Outcome({ request, colleagues }: { request: OperationalRequestDetail; colleagues: Colleagues }) {
  if (request.status !== "APPROVED") return null;
  if (request.settled_by_staff && (request.outcome_status === "SUCCEEDED" || request.outcome_status === "FAILED")) {
    return (
      <div className={request.outcome_status === "SUCCEEDED" ? "good" : "alert"}>
        {request.outcome_status === "SUCCEEDED"
          ? "The core banking system did not confirm this change. A colleague checked and recorded that it worked."
          : "The core banking system did not confirm this change. A colleague checked and recorded that it did not happen."}
        <SettledBy request={request} colleagues={colleagues} />
      </div>
    );
  }
  if (request.outcome_status === "SUCCEEDED") {
    return <div className="good">The core banking system confirmed this change{request.resolved_at ? ` on ${when(request.resolved_at)}` : ""}.</div>;
  }
  if (request.outcome_status === "FAILED") {
    return <Alert>This was approved but could not be carried out. Submit a new request if it is still needed.</Alert>;
  }
  if (request.outcome_status === "UNKNOWN") {
    return (
      <div className="notice">
        <div>
          <h2>This change is not confirmed</h2>
          <p>
            The core banking system did not answer after the change was sent. It may have worked. TOVARYN will not send it
            again. Check the customer’s record before anyone submits another request.
          </p>
        </div>
      </div>
    );
  }
  return <div className="good">Approved. The change is being sent to the core banking system.</div>;
}

export default function OperationalRequestDetailPage() {
  const { tenantId, subject, can } = useStaff();
  const colleagues = useColleagues();
  const router = useRouter();
  const requestId = useParams().requestId as string | undefined;
  const approvals = useApprovals();
  const attempt = useAttempt();

  const { data: request, loading, error, status, setData } = useLoad<OperationalRequestDetail>(
    tenantId !== null && requestId ? requestId : null,
    () => getOperationalRequest(requestId as string),
    "This request could not be loaded."
  );
  const reference = request?.customer_reference ?? null;
  const customerName = useCustomerNames([reference]);
  const [product, setProduct] = useState<{ id: number; name: string } | null>(null);

  const reasons = useReasons(request?.request_type ?? null);
  // What the change would replace. Once it has worked, the old number is gone.
  const showsPhone = !!request?.command && "new_phone_masked" in request.command && request.outcome_status !== "SUCCEEDED";
  const current = useLoad(
    showsPhone && reference !== null ? `${reference}/${request?.updated_at}` : null,
    () => readCustomer(reference as string),
    "Could not be read"
  );
  const isNewCustomer = !!request?.command && "firstname" in request.command;
  const offices = useLoad(isNewCustomer ? "offices" : null, listOffices, "");
  const legalForms = useLoad(isNewCustomer ? "legal-forms" : null, listLegalForms, "");
  const named = (list: { id: number; name: string }[] | null, id: number) => {
    const found = list?.find((o) => o.id === id);
    return found ? `${found.name} (${id})` : id;
  };

  const [note, setNote] = useState("");
  const [deciding, setDeciding] = useState<"approve" | "reject" | null>(null);
  const [decision, setDecision] = useState<"approve" | "reject" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [why, setWhy] = useState("");
  const [moving, setMoving] = useState(false);
  const [moveProblem, setMoveProblem] = useState<string | null>(null);

  useEffect(() => {
    setNote("");
    setDecision(null);
    setProblem(null);
    setWhy("");
    setMoveProblem(null);
  }, [requestId]);

  // The name helps the checker, but the product number alone is enough to go on.
  const productId = request?.command && "product_id" in request.command ? request.command.product_id : null;
  useEffect(() => {
    if (productId === null) return;
    let current = true;
    listSavingsProducts().then(
      (list) => {
        const found = list.find((p) => p.id === productId);
        if (current && found) setProduct({ id: productId, name: found.name });
      },
      () => {}
    );
    return () => { current = false; };
  }, [productId]);

  const page = (content: React.ReactNode) => {
    const body = (
      <>
        <Link href="/operational-requests" className={approvals ? "back phone-only" : "back"}>Back to approvals</Link>
        {content}
      </>
    );
    return approvals ? <article>{body}</article> : <article className="page">{body}</article>;
  };

  if (tenantId === null) return null;
  if (loading) return page(<p className="muted">Loading request…</p>);
  if (status === 404) return page(<><h1>Request not found</h1><p className="muted">There is no request with ID {requestId}.</p></>);
  if (request === null) return page(<Alert>{error ?? "Missing request ID."}</Alert>);

  const { command } = request;
  const type = REQUEST_TYPES[request.request_type];
  const customer = reference === null ? null : (customerName[reference] ?? `customer ${reference}`);
  const productName = product !== null && product.id === productId ? product.name : null;
  const mine = request.maker.subject === subject;
  const waiting = request.status === "PENDING_APPROVAL";
  const due = approvals?.items.find((i) => i.id === request.id)?.sla_due_at;
  const next = approvals?.nextAfter(request.id) ?? null;

  // Why this person cannot decide, or null when they can.
  let blocked: string | null = null;
  if (mine) blocked = "You submitted this request, so someone else must decide it.";
  else if (!can("workflow.approve")) blocked = "You can read this request, but your role does not decide requests.";
  else if (type === undefined) blocked = "This type of request cannot be decided here.";
  else if (command === undefined) blocked = "You do not have access to the customer details, so you cannot decide this request.";

  const reload = () => getOperationalRequest(request.id).then(setData, () => {});

  const decide = (action: "approve" | "reject") => {
    if (type === undefined) return;
    const decision_note = note.trim();
    if (!decision_note) {
      setProblem("Say why you are approving or rejecting first.");
      return;
    }
    setProblem(null);
    setDeciding(action);
    const body = { expected_version: request.version, decision_note };
    type[action](request.id, body, attempt.keyFor([request.id, action, body])).then(
      () => {
        attempt.done();
        setDeciding(null);
        setDecision(action);
        approvals?.markDecided(request.id, action === "approve" ? "APPROVED" : "REJECTED");
      },
      (err) => {
        setDeciding(null);
        if (isSignedOut(err)) {
          router.push("/login");
          return;
        }
        if ((err as { code?: string }).code === "BANKOS_RESOURCE_VERSION_CONFLICT") {
          setProblem("Someone else changed this request. It has been reloaded; check it and try again.");
          void reload();
          return;
        }
        setProblem(errorText(err, "Your decision was not saved. Try again."));
      }
    );
  };

  /** Hand the request to a colleague, or take it back before anyone decides. */
  const move = <A extends keyof RequestMoves>(action: A, body: RequestMoves[A]) => {
    setMoveProblem(null);
    setMoving(true);
    moveRequest(request.request_type, request.id, action, body, attempt.keyFor([request.id, action, body])).then(
      async () => {
        attempt.done();
        if (action === "withdraw") approvals?.markDecided(request.id, "CANCELLED");
        await reload();
        setMoving(false);
      },
      (err) => {
        setMoving(false);
        if (isSignedOut(err)) {
          router.push("/login");
          return;
        }
        if ((err as { code?: string }).code === "BANKOS_RESOURCE_VERSION_CONFLICT") {
          setMoveProblem("Someone else changed this request. It has been reloaded; check it and try again.");
          void reload();
          return;
        }
        setMoveProblem(errorText(err, "This was not saved. Try again."));
      }
    );
  };

  const signed = decision === null ? request.status : decision === "approve" ? "APPROVED" : "REJECTED";

  return page(
    <>
      <p className="muted" style={{ fontSize: 15 }}>
        {requestTypeLabel(request.request_type)}, submitted {when(request.created_at)}
        {waiting && due ? `. Decide by ${when(due)}` : ""}
      </p>
      <h2 className="statement">{statement(request, customer, productName)}</h2>

      {decision === null && !waiting && (
        <p className="muted" style={{ marginTop: 14 }}>{requestState(request.status, request.outcome_status)}</p>
      )}
      {decision === null && <Outcome request={request} colleagues={colleagues} />}

      <dl className="tiles">
        {command === undefined && <Tile label="Customer details">You do not have access to them</Tile>}
        {command === null && (
          <Tile label="Details">Not recorded, so this cannot be carried out. You can only reject it.</Tile>
        )}
        {showsPhone && (
          <Tile label="Current phone number">
            {current.loading ? "Loading…" : current.error ?? (current.data?.phone_masked ? masked(current.data.phone_masked) : "None recorded")}
          </Tile>
        )}
        {command && "new_phone_masked" in command && (
          <Tile label="New phone number" isNew>{masked(command.new_phone_masked)}</Tile>
        )}
        {command && "firstname" in command && (
          <>
            <Tile label="New customer" isNew>{command.firstname} {command.lastname}</Tile>
            <Tile label="Active from">{command.active ? day(command.activation_date) : "Not active yet"}</Tile>
            <Tile label="Office">{named(offices.data, command.office_id)}</Tile>
            <Tile label="Legal form">{named(legalForms.data, command.legal_form_id)}</Tile>
          </>
        )}
        {command && "product_id" in command && (
          <>
            <Tile label="Savings product" isNew>{productName ? `${productName} (${command.product_id})` : command.product_id}</Tile>
            <Tile label="Application date">{day(command.submitted_on_date)}</Tile>
          </>
        )}
        {reference !== null && (
          <Tile label="Customer">
            <Link href={`/customers/${encodeURIComponent(reference)}`}>
              {customerName[reference] ? `${customerName[reference]} (${reference})` : reference}
            </Link>
          </Tile>
        )}
        <Tile label="Reason">{request.reason_code ? reasons.labelOf(request.reason_code) : "Not recorded"}</Tile>
        <Tile label="Evidence">{request.evidence_reference ?? "None"}</Tile>
        {request.assignee_subject !== null && <Tile label="Assigned to">{colleagues.nameOf(request.assignee_subject)}</Tile>}
      </dl>

      <Documents key={request.id} type="REQUEST" id={request.id} />

      {request.status === "APPROVED" && request.outcome_status === "UNKNOWN" && decision === null && (
        <Settle key={request.id} request={request} colleagues={colleagues} onSettled={() => void reload()} />
      )}

      {(waiting || decision !== null) && (
        <section className="decision" aria-label="Your decision">
          <div className="signers">
            <Sign status={signed} size={84} />
            <dl>
              <dt>Submitted by</dt>
              <dd>{request.maker.display_name}{mine ? " (you)" : ""}</dd>
              <dt>{decision === null ? "Second person" : words(signed)}</dt>
              <dd>{decision === null ? (blocked === null ? "Waiting for you" : "Waiting") : "By you"}</dd>
            </dl>
          </div>
          <div className="decide">
            {decision !== null ? (
              <div role="status">
                <h3>{decision === "approve" ? "Request approved" : "Request rejected"}</h3>
                <p>
                  {decision === "approve"
                    ? "The change is being sent to the core banking system. It is not done until that system confirms it."
                    : "Nothing will be changed. Your note is kept with the request."}
                </p>
                <div className="row">
                  {next !== null && <Link href={`/operational-requests/${next}`} className="btn primary">Next request</Link>}
                  {decision === "approve" && (
                    <button type="button" className="btn on-dark" onClick={() => void reload().then(() => setDecision(null))}>
                      Check the outcome
                    </button>
                  )}
                </div>
              </div>
            ) : blocked !== null ? (
              <p>{blocked}</p>
            ) : (
              <>
                {problem && <Alert>{problem}</Alert>}
                <div className="on-dark-field">
                  <Field
                    id="decision_note"
                    label="Why are you approving or rejecting?"
                    value={note}
                    onChange={setNote}
                    rows={2}
                    disabled={deciding !== null}
                    hint="Leave out customer details. This note is kept in the audit record."
                  />
                </div>
                <div className="row">
                  <button type="button" className="btn primary" disabled={deciding !== null || command === null} onClick={() => decide("approve")}>
                    {deciding === "approve" ? "Approving…" : "Approve request"}
                  </button>
                  <button type="button" className="btn on-dark" disabled={deciding !== null} onClick={() => decide("reject")}>
                    {deciding === "reject" ? "Rejecting…" : "Reject"}
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {waiting && decision === null && type !== undefined && (mine || can("request.assign")) && (
        <div style={{ marginTop: 20 }}>
          {moveProblem && <Alert>{moveProblem}</Alert>}
          {can("request.assign") && (
            <details>
              <summary>{request.assignee_subject === null ? "Assign to a colleague" : "Assign to someone else"}</summary>
              <AssignTo
                key={`${request.id}/${request.assignee_subject}`}
                colleagues={colleagues}
                except={[request.maker.subject, request.assignee_subject]}
                busy={moving || deciding !== null}
                onAssign={(assignee_subject) => move("assign", { expected_version: request.version, assignee_subject })}
              />
            </details>
          )}
          {mine && (
            <details>
              <summary>Withdraw this request</summary>
              <div className="stack">
                <p>Nobody will be able to approve it afterwards. If it is needed again, submit a new one.</p>
                <Field id="withdraw_reason" label="Why? (optional)" value={why} onChange={setWhy} disabled={moving}
                  hint="Leave out customer details. This is kept in the audit record." />
                <button type="button" className="btn" disabled={moving}
                  onClick={() => move("withdraw", { expected_version: request.version, ...(why.trim() ? { reason: why.trim() } : {}) })}>
                  {moving ? "Withdrawing…" : "Withdraw request"}
                </button>
              </div>
            </details>
          )}
        </div>
      )}

      <details style={{ marginTop: 20 }}>
        <summary>Reference numbers</summary>
        <dl className="pairs">
          <Pair label="Request ID"><span className="mono">{request.id}</span></Pair>
          {request.operation_id && <Pair label="Operation ID"><span className="mono">{request.operation_id}</span></Pair>}
          {request.external_reference && <Pair label="Core banking reference"><span className="mono">{request.external_reference}</span></Pair>}
          <Pair label="Last updated">{when(request.updated_at)}</Pair>
        </dl>
        {can("audit.view") && <Link href={`/audit?type=OPERATIONAL_REQUEST&id=${request.id}`} className="back">See its audit trail</Link>}
      </details>
    </>
  );
}
