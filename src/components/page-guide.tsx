"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { stopReading } from "@/components/manual/reader";
import type { ComponentType } from "react";

/** Which guide section belongs to a page: the section whose page path is the longest prefix of the current path. */
const PATHS = [
  "/dashboard", "/equipment", "/maintenance", "/materials", "/stocktakes", "/requisitions", "/jobs", "/loans", "/material-returns",
  "/vehicles", "/vehicle-trips", "/vehicle-depreciation", "/purchase-orders", "/reports", "/weekly", "/expenses", "/notifications",
  "/audit-logs", "/profile", "/settings", "/backdate",
];
const pathFor = (pathname: string) =>
  PATHS.filter((p) => pathname === p || pathname.startsWith(p + "/")).sort((a, b) => b.length - a.length)[0] ?? null;

/**
 * Header "วิธีใช้" button: opens a side panel with this page's chapter of the full user manual (Settings → คู่มือการใช้งาน),
 * screenshots included. The manual loads only when the panel is opened, so pages stay light.
 */
export function PageGuideButton() {
  const pathname = usePathname();
  const href = pathFor(pathname);
  const dialog = useRef<HTMLDialogElement>(null);
  const [chapter, setChapter] = useState<{ id: string; num: number; title: string } | null>(null);
  const [View, setView] = useState<{ C: ComponentType<{ id: string }> } | null>(null);

  // A new page closes the panel; its guide loads again on the next click.
  useEffect(() => {
    dialog.current?.close();
    setChapter(null);
  }, [pathname]);

  if (!href || pathname === "/settings/manual") return null;

  const open = async () => {
    const m = await import("@/components/manual/manual-doc");
    setView({ C: m.ManualChapter });
    setChapter(m.manualChapterFor(href));
    if (!dialog.current?.open) dialog.current?.showModal();
  };

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="group flex h-9 items-center gap-1.5 rounded-md px-2 text-muted transition-colors hover:bg-surface-2 hover:text-brand"
        title="วิธีใช้หน้านี้"
        aria-label="วิธีใช้หน้านี้"
        aria-haspopup="dialog"
      >
        <Icon name="book" size={18} />
        <span className="hidden text-sm font-medium xl:inline">วิธีใช้</span>
      </button>
      <dialog
        ref={dialog}
        className="page-guide m-0 ml-auto h-full max-h-none w-full max-w-[780px] border-l border-line bg-panel p-0 text-fg shadow-pop backdrop:bg-slate-900/40"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close(); // click on the dimmed backdrop
        }}
        aria-labelledby="page-guide-title"
        onClose={() => stopReading()}
      >
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-wide text-brand">วิธีใช้หน้านี้</p>
              <h2 id="page-guide-title" className="mt-0.5 text-lg font-semibold">
                {chapter ? `บทที่ ${chapter.num} ${chapter.title}` : "คู่มือการใช้งาน"}
              </h2>
            </div>
            <button type="button" onClick={() => dialog.current?.close()} className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-fg" aria-label="ปิด" autoFocus>
              <Icon name="close" />
            </button>
          </div>
          <div className="scroll-thin flex-1 overflow-y-auto bg-white">
            {chapter && View ? <View.C id={chapter.id} /> : <p className="p-5 text-sm text-muted">ยังไม่มีคู่มือสำหรับหน้านี้</p>}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line px-5 py-3">
            <Link href={chapter ? `/settings/manual#man-${chapter.id}` : "/settings/manual"} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
              <Icon name="book" size={16} /> เปิดคู่มือการใช้งานทั้งเล่ม
            </Link>
          </div>
        </div>
      </dialog>
    </>
  );
}
