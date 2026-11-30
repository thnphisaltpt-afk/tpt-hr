"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { buttonClass } from "./button";
import { Icon } from "./icon";

export interface BulkMenuItem {
  href: string;
  label: string;
  hint?: string;
  /** A file download (Excel export / template): a plain link, not client navigation. */
  download?: boolean;
}

/**
 * "ทำหลายรายการ" menu in a list page's header (v1.33): the bulk pages (issue, receive, return, approve, print, cancel
 * drafts, change status), Excel import and export, gathered in one place instead of a row of buttons.
 */
export function BulkMenu({ items, label = "ทำหลายรายการ" }: { items: (BulkMenuItem | false | null | undefined)[]; label?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const list = items.filter((i): i is BulkMenuItem => !!i);
  useEffect(() => {
    const close = (e: MouseEvent | KeyboardEvent) => {
      const d = ref.current;
      if (!d?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !d.contains(e.target as Node)) d.open = false;
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  if (!list.length) return null;
  return (
    <details ref={ref} className="relative">
      <summary className={`${buttonClass("secondary")} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
        <Icon name="layers" size={16} /> {label}
        <Icon name="back" size={13} className="-rotate-90 text-muted" />
      </summary>
      <div className="absolute right-0 z-30 mt-1 w-72 overflow-hidden rounded-lg border border-line bg-panel py-1 shadow-pop">
        {list.map((i) =>
          i.download ? (
            <a key={i.href} href={i.href} className="block px-3.5 py-2 text-sm hover:bg-surface-2">
              <span className="font-medium text-fg">{i.label}</span>
              {i.hint && <span className="block text-xs text-muted">{i.hint}</span>}
            </a>
          ) : (
            <Link key={i.href} href={i.href} className="block px-3.5 py-2 text-sm hover:bg-surface-2" onClick={() => ref.current && (ref.current.open = false)}>
              <span className="font-medium text-fg">{i.label}</span>
              {i.hint && <span className="block text-xs text-muted">{i.hint}</span>}
            </Link>
          ),
        )}
      </div>
    </details>
  );
}
