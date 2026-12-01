"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

const EVERY_MS = 60_000;

/** True while the user is typing in a field, or a screen has marked unsaved edits with data-unsaved="true". */
function busyEditing() {
  if (document.querySelector('[data-unsaved="true"]')) return true;
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !["button", "submit", "reset", "checkbox", "radio", "file", "range", "color"].includes((el as HTMLInputElement).type);
  return false;
}

/**
 * Keeps every open screen current without WebSocket: every 60 s, and at once when the window gets focus or the tab
 * becomes visible again, it asks /api/changes for a tiny marker. Only when the marker differs from last time does it
 * re-read the page with router.refresh() — server data is fetched again while scroll position and anything typed in
 * forms stay as they are. It waits while the user is typing or has unsaved edits, and tries again when they leave the
 * field. Hidden tabs, overlapping rounds and failed calls are skipped silently.
 */
export function LiveSync({ stamp }: { stamp: string }) {
  const router = useRouter();
  // The marker of the data on screen (set by the server at each render, so a change made between page load and the
  // first poll is still noticed). Each refresh brings a new one.
  const shown = useRef(stamp);
  useEffect(() => { shown.current = stamp; }, [stamp]);
  useEffect(() => {
    let stopped = false;
    let busy = false;
    let pending = false;

    const apply = () => {
      if (stopped || !pending || document.hidden || busyEditing()) return;
      pending = false;
      router.refresh();
    };
    const check = async () => {
      if (stopped || busy || document.hidden) return;
      busy = true;
      try {
        const r = await fetch("/api/changes", { cache: "no-store", headers: { accept: "application/json" } });
        if (!r.ok) return;
        const latest = ((await r.json()) as { stamp: string }).stamp;
        if (latest !== shown.current) pending = true;
        apply();
      } catch {
        /* offline or restarting: try again next round, never bother the user */
      } finally {
        busy = false;
      }
    };
    const onVisible = () => { if (!document.hidden) void check(); };
    // Leaving a field (or saving) may let a waiting refresh through.
    const onFocusOut = () => setTimeout(apply, 300);

    void check();
    const timer = setInterval(check, EVERY_MS);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, [router]);
  return null;
}
