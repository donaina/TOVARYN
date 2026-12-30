"use client";

// Why a request is made: chosen from the institution's list when it keeps one,
// typed when it does not. The server refuses a code that is not on the list.

import { useLoad, useStaff } from "@/components/hooks";
import { Field } from "@/components/ui";
import { listRequestReasons, type RequestReason } from "@/lib/api";
import { reason } from "@/lib/format";

export function useReasons(requestType: string | null) {
  const { tenantId, can } = useStaff();
  const { data, loading } = useLoad<RequestReason[]>(
    tenantId !== null && requestType !== null && can("request.view") ? `${tenantId}/${requestType}` : null,
    () => listRequestReasons(tenantId as string, requestType as string),
    "The list of reasons could not be loaded."
  );
  return {
    loading,
    choices: (data ?? []).filter((r) => r.active),
    /** The institution's own words for a code, or the code made readable. */
    labelOf: (code: string) => data?.find((r) => r.code === code)?.label ?? reason(code)
  };
}

export function ReasonField({ requestType, example, value, onChange, disabled }: {
  requestType: string;
  example: string;
  value: string;
  onChange: (_value: string) => void;
  disabled: boolean;
}) {
  const { loading, choices } = useReasons(requestType);
  const common = { id: "reason_code", label: "Reason", value, onChange, disabled: disabled || loading };
  return choices.length > 0
    ? <Field {...common} options={[{ value: "", label: "Choose a reason" }, ...choices.map((r) => ({ value: r.code, label: r.label }))]} />
    : <Field {...common} hint={`Your institution’s code for this, for example ${example}. Leave out customer details.`} />;
}
