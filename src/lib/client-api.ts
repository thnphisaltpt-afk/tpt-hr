"use client";

import { useCallback, useRef, useState } from "react";

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public details?: unknown,
  ) {
    super(message);
  }
  /** Field errors from a 400 VALIDATION_ERROR, keyed by field path. */
  get fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    const out: Record<string, string> = {};
    for (const d of this.details as { path?: string; message?: string }[]) if (d?.path && d.message) out[d.path] ??= d.message;
    return out;
  }
}

/**
 * Random Idempotency-Key. crypto.randomUUID() only exists in secure contexts (https or localhost),
 * so other PCs opening http://<LAN IP>:3002 need the getRandomValues fallback.
 */
export function newKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** JSON fetch against our API. Mutations carry an Idempotency-Key so a retried request is never applied twice. */
export async function apiFetch<T = unknown>(path: string, init: { method?: string; body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
  const method = init.method ?? (init.body === undefined ? "GET" : "POST");
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(method !== "GET" ? { "idempotency-key": init.idempotencyKey ?? newKey() } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError("NETWORK", "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบเครือข่ายแล้วลองใหม่", 0);
  }
  // A 401 elsewhere means the session ended; on the login page it is the answer to a wrong password, shown in the form.
  if (res.status === 401 && typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiError(e.code ?? "HTTP_" + res.status, e.message ?? "เกิดข้อผิดพลาด กรุณาลองใหม่", res.status, e.details);
  }
  return data as T;
}

/**
 * Wraps a mutation: one in flight at a time (ignores double clicks), exposes loading state,
 * and reuses the same idempotency key until the request succeeds.
 */
export function useMutation<A extends unknown[], R>(fn: (key: string, ...args: A) => Promise<R>) {
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);
  const key = useRef<string | null>(null);
  const run = useCallback(
    async (...args: A): Promise<R | undefined> => {
      if (busy.current) return undefined;
      busy.current = true;
      setLoading(true);
      key.current ??= newKey();
      try {
        const r = await fn(key.current, ...args);
        key.current = null;
        return r;
      } finally {
        busy.current = false;
        setLoading(false);
      }
    },
    [fn],
  );
  return { run, loading };
}
