"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/client-api";

/** Re-evaluate time-based notifications while the app is open, including across midnight. */
export function NotificationRefresh({ unread }: { unread: number }) {
  const router = useRouter();
  useEffect(() => {
    let stopped = false, busy = false, previous = unread;
    const poll = async () => {
      if (busy || document.hidden || stopped) return;
      busy = true;
      try {
        const result = await apiFetch<{ unread: number }>("/api/notifications?count=1");
        if (!stopped && result.unread !== previous) {
          previous = result.unread;
          router.refresh();
        }
      } catch { /* A failed background poll must not interrupt the user's current form. */ }
      finally { busy = false; }
    };
    const timer = setInterval(poll, 60_000);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => { stopped = true; clearInterval(timer); window.removeEventListener("focus", poll); document.removeEventListener("visibilitychange", poll); };
  }, [unread, router]);
  return null;
}
