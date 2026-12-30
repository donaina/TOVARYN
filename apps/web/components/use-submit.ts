"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { useAttempt } from "@/components/hooks";
import { countsChanged } from "@/components/nav";
import { errorText, isSignedOut } from "@/components/ui";

/**
 * Send one form. `problem` is what is wrong with it, or null to send. What was
 * typed stays, and sending the same form again after a lost answer reuses its
 * idempotency key, so it cannot create a second record.
 */
export function useSubmit<B, R>(send: (_body: B, _key: string) => Promise<R>) {
  const router = useRouter();
  const attempt = useAttempt();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<R | null>(null);

  const submit = (problem: string | null, body: () => B) => {
    if (busy) return;
    setError(problem);
    if (problem !== null) return;
    const command = body();
    setBusy(true);
    send(command, attempt.keyFor(command)).then(
      (r) => {
        attempt.done();
        setReceipt(r);
        setBusy(false);
        countsChanged();
      },
      (err) => {
        setBusy(false);
        if (isSignedOut(err)) {
          router.push("/login");
          return;
        }
        setError(errorText(err, "This was not sent. Try again."));
      }
    );
  };
  return { submit, busy, error, receipt };
}
