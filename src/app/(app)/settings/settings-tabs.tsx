"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";

/** Settings sections as a frosted tab bar; a raised pill slides behind the current tab. */
export function SettingsTabs({
  tabs,
}: {
  tabs: { href: string; label: string }[];
}) {
  const pathname = usePathname();
  const bar = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(
    null,
  );
  const activeHref = tabs.find((t) =>
    t.href === "/settings"
      ? pathname === "/settings"
      : pathname.startsWith(t.href),
  )?.href;

  useLayoutEffect(() => {
    const measure = () => {
      const el = bar.current?.querySelector<HTMLElement>(
        'a[aria-current="page"]',
      );
      setPill(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [activeHref]);

  return (
    <nav
      ref={bar}
      aria-label="หมวดการตั้งค่า"
      className="glass-card scroll-thin relative mb-6 flex gap-1 overflow-x-auto overflow-y-hidden rounded-xl border p-1"
    >
      {pill && (
        <span
          className="absolute bottom-1 top-1 rounded-lg bg-panel shadow-[0_6px_16px_-8px_rgb(234_88_12/0.45),0_1px_2px_rgb(15_23_42/0.08)] ring-1 ring-brand/25 transition-[left,width] duration-300 ease-out"
          style={{ left: pill.left, width: pill.width }}
          aria-hidden="true"
        >
          <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-gradient-to-r from-orange-400 to-brand" />
        </span>
      )}
      {tabs.map((t) => {
        const active = t.href === activeHref;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative whitespace-nowrap rounded-lg px-3.5 py-2 text-sm transition-colors",
              active
                ? "font-semibold text-fg"
                : "font-medium text-muted hover:bg-white/60 hover:text-fg",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
