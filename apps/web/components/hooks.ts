"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { useAuth } from "@/components/auth-provider";
import { errorText, isSignedOut } from "@/components/ui";
import { generateIdempotencyKey } from "@/lib/api";

/** The signed-in person, sending anyone else to sign in. */
export function useStaff(): { tenantId: string | null; subject: string | null; can: (_permission: string) => boolean } {
  const { isAuthenticated, tenantId, subject, can } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!isAuthenticated) router.push("/login");
  }, [isAuthenticated, router]);
  return isAuthenticated ? { tenantId, subject, can } : { tenantId: null, subject: null, can };
}

export interface Loaded<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  /** HTTP status of the failure, when there was one. */
  status: number | null;
  setData: (_next: T | null | ((_current: T | null) => T | null)) => void;
}

/**
 * Load once per key. A null key waits. An answer that arrives after the key
 * changed is dropped, and an ended session goes to sign-in.
 */
export function useLoad<T>(key: string | null, load: () => Promise<T>, fallback: string): Loaded<T> {
  const router = useRouter();
  const [data, setData] = useState<T | null>(null);
  const [failure, setFailure] = useState<{ text: string; status: number | null } | null>(null);
  const [settled, setSettled] = useState<string | null>(null);
  const latest = useRef(load);
  latest.current = load;

  useEffect(() => {
    if (key === null) return;
    let current = true;
    setData(null);
    setFailure(null);
    latest.current().then(
      (value) => {
        if (!current) return;
        setData(value);
        setSettled(key);
      },
      (err) => {
        if (!current) return;
        if (isSignedOut(err)) {
          router.push("/login");
          return;
        }
        setFailure({ text: errorText(err, fallback), status: (err as { status?: number }).status ?? null });
        setSettled(key);
      }
    );
    return () => { current = false; };
  }, [key, fallback, router]);

  return {
    data: settled === key ? data : null,
    loading: key !== null && settled !== key,
    error: settled === key ? (failure?.text ?? null) : null,
    status: settled === key ? (failure?.status ?? null) : null,
    setData
  };
}

/**
 * One idempotency key per distinct command. Retrying the same thing after a
 * lost answer reuses its key, so it cannot be recorded twice; `done` starts anew.
 */
export function useAttempt(): { keyFor: (_command: unknown) => string; done: () => void } {
  const attempt = useRef<{ command: string; key: string } | null>(null);
  const keyFor = useCallback((command: unknown) => {
    const text = JSON.stringify(command);
    if (attempt.current?.command !== text) attempt.current = { command: text, key: generateIdempotencyKey() };
    return attempt.current.key;
  }, []);
  const done = useCallback(() => { attempt.current = null; }, []);
  return { keyFor, done };
}
