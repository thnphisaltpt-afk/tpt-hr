"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";

/** A record page of a list (e.g. /requisitions/abc123) — the only links that open in the side panel. */
const DETAIL = /^\/(equipment|materials|requisitions|purchase-orders|maintenance|loans|stocktakes|material-returns|vehicles|vehicle-trips|jobs)\/(?!new\b|import\b|bulk-edit\b|approve\b|issue\b|receive\b|return\b|inspect\b|status\b|drafts\b|print-many\b|reorder\b|templates\b|fuel\b)[^/?#]+$/;

const withEmbed = (href: string) => {
  const u = new URL(href, window.location.origin);
  u.searchParams.set("embed", "1");
  return u.pathname + u.search;
};

/**
 * Side panel (v1.43, phase 2 of the v2 structure): clicking a row of any list opens the document in a panel on the
 * right, so the list stays put. ‹ › move to the previous/next row of the same table; "เปิดเต็มหน้า" opens it normally;
 * closing refreshes the list so statuses changed in the panel show at once. Ctrl/⌘-click, middle-click and small
 * screens keep the normal behaviour.
 */
export function PeekPanel() {
  const router = useRouter();
  const pathname = usePathname();
  const [href, setHref] = useState<string | null>(null);
  const rows = useRef<string[]>([]);
  const changed = useRef(false);

  const close = useCallback(() => {
    setHref(null);
    if (changed.current) router.refresh();
    changed.current = false;
  }, [router]);

  useEffect(() => close(), [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      if (window.innerWidth < 1024) return;
      const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank") return;
      const table = a.closest("table");
      if (!table || a.closest("aside, header, nav, dialog")) return;
      const url = new URL(a.href, window.location.origin);
      if (url.origin !== window.location.origin || !DETAIL.test(url.pathname)) return;
      e.preventDefault();
      // The rows of this table, for ‹ ›: one href per row (the stretched row link or the first record link).
      rows.current = [...table.querySelectorAll("tbody tr")]
        .map((tr) => (tr.querySelector("a[data-row-anchor]") ?? tr.querySelector("a[href]")) as HTMLAnchorElement | null)
        .map((x) => (x ? new URL(x.href).pathname : ""))
        .filter((p) => DETAIL.test(p));
      setHref(url.pathname);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || !e.data || typeof e.data !== "object") return;
      if (e.data.type === "peek-changed") changed.current = true;
      if (e.data.type === "peek-nav" && typeof e.data.href === "string") {
        setHref(null);
        router.push(e.data.href);
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [router]);

  useEffect(() => {
    if (!href) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [href, close]);

  if (!href) return null;
  const at = rows.current.indexOf(href);
  const go = (d: number) => {
    const next = rows.current[at + d];
    if (next) setHref(next);
  };
  const btn = "flex h-8 items-center gap-1 rounded-lg px-2.5 text-sm text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-40";

  return (
    <>
      <div className="no-print fixed inset-0 z-40 bg-slate-900/25" onClick={close} aria-hidden="true" />
      <aside
        className="no-print fixed bottom-3 right-3 top-3 z-50 flex w-[min(820px,calc(100vw-320px))] flex-col overflow-hidden rounded-[18px] bg-bg shadow-pop ring-1 ring-line"
        aria-label="รายละเอียดเอกสาร"
      >
        <div className="flex h-12 shrink-0 items-center gap-1 border-b border-line bg-panel px-2">
          <button type="button" className={btn} onClick={() => go(-1)} disabled={at <= 0} title="รายการก่อนหน้า">
            <Icon name="back" size={15} /> ก่อนหน้า
          </button>
          <button type="button" className={btn} onClick={() => go(1)} disabled={at < 0 || at >= rows.current.length - 1} title="รายการถัดไป">
            ถัดไป <Icon name="back" size={15} className="rotate-180" />
          </button>
          {at >= 0 && (
            <span className="ml-1 text-xs tabular-nums text-muted">
              {at + 1} / {rows.current.length}
            </span>
          )}
          <a href={href} className={`${btn} ml-auto`} onClick={(e) => { e.preventDefault(); setHref(null); router.push(href); }}>
            เปิดเต็มหน้า ↗
          </a>
          <button type="button" className={btn} onClick={close} aria-label="ปิด (Esc)" title="ปิด (Esc)">
            <Icon name="close" size={16} />
          </button>
        </div>
        <iframe key={href} src={withEmbed(href)} title="รายละเอียดเอกสาร" className="min-h-0 w-full flex-1 border-0 bg-bg" />
      </aside>
    </>
  );
}

/**
 * Inside the panel (?embed=1): links to other pages open in the main window, and any server action marks the list as
 * changed so it refreshes when the panel closes.
 */
export function EmbedBridge() {
  useEffect(() => {
    const here = window.location.pathname;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.ctrlKey || e.metaKey) return;
      const url = new URL(a.href, window.location.origin);
      if (url.origin !== window.location.origin || url.pathname === here || url.pathname.startsWith("/api/") || url.pathname.startsWith("/print/")) return;
      e.preventDefault();
      window.parent.postMessage({ type: "peek-nav", href: url.pathname + url.search }, window.location.origin);
    };
    const onSubmit = () => window.parent.postMessage({ type: "peek-changed" }, window.location.origin);
    document.addEventListener("click", onClick, true);
    // Any write from the panel (fetch with a body) means the list behind it may be out of date.
    const orig = window.fetch;
    window.fetch = (input, init) => {
      if (init?.method && init.method !== "GET") onSubmit();
      return orig(input, init);
    };
    return () => {
      document.removeEventListener("click", onClick, true);
      window.fetch = orig;
    };
  }, []);
  return null;
}
