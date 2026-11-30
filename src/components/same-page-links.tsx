"use client";

import { useEffect } from "react";

/**
 * Same-page filter links (v1.54). In the production build (Next.js 15.5), a client-side navigation that only changes
 * the query of the page already open — a quick tag, a KPI card such as “กำลังซ่อมบำรุง”, a page number — fetches the
 * new page but never shows it, so the click looks dead. Moving to another page is not affected, and the dev server
 * does not show the problem. Until that is fixed upstream, such clicks load the page directly, the same way the filter
 * form's “ค้นหา” button already does. New tabs, modified clicks and in-page anchors (#…) are left alone.
 */
export function SamePageLinks() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      const here = window.location;
      if (url.origin !== here.origin || url.pathname !== here.pathname) return;
      if (url.search === here.search) return; // same page and query: an in-page anchor or a no-op, let it be
      e.preventDefault();
      e.stopPropagation();
      window.location.assign(url.href);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
