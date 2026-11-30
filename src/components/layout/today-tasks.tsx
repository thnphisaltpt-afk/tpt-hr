"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { afterLaunch } from "@/lib/launch-gate";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icon";
import type { TodayTask } from "@/services/today";

/** Today's date in the company's timezone (yyyy-mm-dd), so "once a day" turns over at Thai midnight. */
const todayKey = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" });
const storeKey = (user: string) => `em-today:${user}`;

/**
 * "งานวันนี้" (v1.32): the work waiting for this user, as a list in the middle of the screen.
 * Pops up by itself once a day on the first visit (not while the first-time tour runs, and never when there is nothing
 * to do); after that the top-bar button opens it again. Remembered per browser, which is only a convenience.
 */
export function TodayTasks({ tasks, user, auto }: { tasks: TodayTask[]; user: string; auto: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const total = tasks.reduce((n, t) => n + t.count, 0);
  const urgent = tasks.some((t) => t.urgent);

  useEffect(() => {
    if (!auto || tasks.length === 0) return;
    let seen: string | null = null;
    try {
      seen = localStorage.getItem(storeKey(user));
    } catch {}
    if (seen === todayKey()) return;
    // v1.47: after the launch intro, if one is playing.
    let t: ReturnType<typeof setTimeout> | undefined;
    const stop = afterLaunch(() => (t = setTimeout(() => setOpen(true), 500)));
    return () => {
      stop();
      if (t) clearTimeout(t);
    };
  }, [auto, tasks.length, user]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const close = () => {
    try {
      localStorage.setItem(storeKey(user), todayKey());
    } catch {}
    setOpen(false);
  };
  const today = new Date().toLocaleDateString("th-TH", {
    timeZone: "Asia/Bangkok",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group relative flex h-9 w-9 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-brand"
        title="งานวันนี้"
        aria-label={total ? `งานวันนี้ ${tasks.length} เรื่อง` : "งานวันนี้"}
      >
        <Icon name="check" size={19} />
        {tasks.length > 0 && (
          <span
            className={cn(
              "absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none text-white ring-2 ring-panel",
              urgent ? "bg-danger" : "bg-fg/70",
            )}
          >
            {tasks.length}
          </span>
        )}
      </button>
      <dialog
        ref={ref}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => e.target === ref.current && close()}
        aria-labelledby="today-title"
        className="max-h-[85vh] w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-modal border border-line bg-panel p-0 text-fg shadow-pop backdrop:bg-slate-900/50 open:flex open:flex-col"
      >
        <div className="relative border-b border-line px-6 py-4">
          <span className="absolute inset-x-0 top-0 h-[3px] bg-brand" aria-hidden="true" />
          <h2 id="today-title" className="text-[18px] font-semibold leading-snug">
            งานวันนี้
          </h2>
          <p className="mt-0.5 text-sm text-muted">{today}</p>
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {tasks.length === 0 ? (
            <p className="flex items-center gap-2 px-3 py-6 text-sm text-muted">
              <Icon name="check" size={18} className="text-success" /> ไม่มีงานค้างสำหรับคุณวันนี้
            </p>
          ) : (
            <ul className="divide-y divide-line/70">
              {tasks.map((t) => (
                <li key={t.key}>
                  <Link
                    href={t.href}
                    onClick={close}
                    className="group flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-surface-2"
                  >
                    <span
                      className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                        t.urgent ? "bg-danger/10 text-danger" : "bg-brand-soft text-brand",
                      )}
                      aria-hidden="true"
                    >
                      <Icon name={t.icon} size={17} />
                    </span>
                    <span className="min-w-0 flex-1 text-[14.5px] font-medium">
                      {t.label}
                      {t.urgent && <span className="ml-1.5 text-[12px] font-normal text-danger">· เร่งด่วน</span>}
                    </span>
                    <span className={cn("shrink-0 text-[15px] font-semibold tabular-nums", t.urgent && "text-danger")}>
                      {t.count.toLocaleString("th-TH")}{" "}
                      <span className="text-[12px] font-normal text-muted">{t.unit}</span>
                    </span>
                    <Icon name="back" size={15} className="shrink-0 rotate-180 text-muted group-hover:text-brand" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-line bg-surface px-6 py-3">
          <span className="text-[12px] text-muted">เปิดดูอีกครั้งได้จากปุ่ม ✓ ที่แถบด้านบน</span>
          <button type="button" onClick={close} className={buttonClass("primary")} autoFocus>
            รับทราบ
          </button>
        </div>
      </dialog>
    </>
  );
}
