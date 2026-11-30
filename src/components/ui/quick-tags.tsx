"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { fmtNumber } from "@/lib/format";
import { cn } from "./cn";
import { Icon } from "./icon";

export interface TagOption {
  value: string;
  label: string;
  /** Items in this option under the current filters (when the page counts them). */
  count?: number;
  /** Items needing attention (e.g. low stock), shown as a small red count. */
  alert?: number;
}
export interface TagGroup {
  /** URL parameter the group sets, e.g. "status". */
  name: string;
  label: string;
  options: TagOption[];
}

const OPEN_KEY = "em-quick-tags-open";

/**
 * Quick tags (v1.53): every choice of every list filter as a chip that applies at once — no need to open the filter
 * form and press ค้นหา. The groups fold into one row that shows only what is picked (each with ✕ to drop it); "แท็กลัด"
 * opens them all, one row per filter. Each chip keeps the other filters in the URL and swaps only its own parameter.
 * Whether the tray is open is remembered on this browser.
 */
export function QuickTags({ basePath, groups, bare }: { basePath: string; groups: TagGroup[]; bare?: boolean }) {
  const sp = useSearchParams();
  const id = useId();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(OPEN_KEY) === "1");
    } catch {}
  }, []);
  const toggle = () =>
    setOpen((v) => {
      try {
        localStorage.setItem(OPEN_KEY, v ? "0" : "1");
      } catch {}
      return !v;
    });

  // options with a count of 0 are left out (unless picked); a group with nothing left is not shown
  const shown = groups
    .map((g) => {
      const cur = sp.get(g.name) ?? "";
      return { ...g, cur, options: g.options.filter((o) => o.count == null || o.count > 0 || o.value === cur) };
    })
    .filter((g) => g.options.length > 0);
  if (!shown.length) return null;

  const href = (name: string, value?: string) => {
    const q = new URLSearchParams(sp.toString());
    q.delete("page");
    q.delete("selected");
    if (value) q.set(name, value);
    else q.delete(name);
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const picked = shown.flatMap((g) => {
    const o = g.options.find((x) => x.value === g.cur);
    return o ? [{ g, o }] : [];
  });
  const chip = (on: boolean) =>
    cn(
      "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-[13px] transition-colors",
      on ? "border-brand bg-brand-soft font-semibold text-fg" : "border-line bg-card text-muted hover:border-line-strong hover:text-fg",
    );
  const num = "text-[12px] tabular-nums text-muted";

  return (
    <div className={cn("no-print", bare ? "mb-3" : "mt-3 border-t border-dashed border-line pt-3")}>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={id}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-semibold transition-colors",
            open ? "border-brand/45 bg-brand-soft/60 text-fg" : "border-line bg-card text-fg/80 hover:border-brand/45",
          )}
        >
          <Icon name="layers" size={14} />
          แท็กลัด
          <span className="text-[12px] font-normal text-muted">{shown.length} หมวด</span>
          <span className={cn("transition-transform duration-200", open && "rotate-180")}>
            <Icon name="chevronDown" size={14} />
          </span>
        </button>
        {picked.map(({ g, o }) => (
          <Link key={g.name} href={href(g.name)} className={cn(chip(true), "pr-2")} title={`เอา “${g.label}: ${o.label}” ออก`}>
            <span className="font-normal text-muted">{g.label}:</span> {o.label}
            <Icon name="close" size={12} className="text-muted" />
          </Link>
        ))}
        {!open && !picked.length && <span className="text-xs text-muted">กดเพื่อเลือก{shown.map((g) => g.label).slice(0, 3).join(" · ")}ได้ทันที</span>}
      </div>
      {open && (
        <div id={id} className="mt-2.5 grid gap-2">
          {shown.map((g) => {
            const total = g.options.every((o) => o.count != null) ? g.options.reduce((n, o) => n + (o.count ?? 0), 0) : null;
            return (
              <div key={g.name} className="grid gap-1.5 sm:grid-cols-[8.5rem_1fr] sm:items-start">
                <span className="pt-1 text-xs font-semibold text-fg/70">{g.label}</span>
                <nav aria-label={`เลือก${g.label}`} className="flex flex-wrap gap-1.5">
                  <Link href={href(g.name)} aria-current={!g.cur ? "page" : undefined} className={chip(!g.cur)}>
                    ทั้งหมด {total != null && <span className={num}>{fmtNumber(total)}</span>}
                  </Link>
                  {g.options.map((o) => (
                    <Link
                      key={o.value}
                      href={href(g.name, o.value)}
                      aria-current={o.value === g.cur ? "page" : undefined}
                      className={chip(o.value === g.cur)}
                      title={o.alert ? `${o.label}: ${o.count} รายการ · ใกล้หมด/หมด ${o.alert} รายการ` : o.count != null ? `${o.label}: ${o.count} รายการ` : o.label}
                    >
                      {o.label}
                      {o.count != null && <span className={num}>{fmtNumber(o.count)}</span>}
                      {!!o.alert && <span className="rounded-full bg-danger/10 px-1.5 text-[11px] font-semibold text-danger">{fmtNumber(o.alert)}</span>}
                    </Link>
                  ))}
                </nav>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
