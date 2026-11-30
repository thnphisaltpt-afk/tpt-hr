"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/components/ui/cn";

/** Material photos on the detail page: one large photo (opens full size) and a strip to switch between them. */
export function MaterialGallery({
  photos,
  name,
  editHref,
}: {
  photos: { id: string; fileName: string }[];
  name: string;
  editHref?: string;
}) {
  const [active, setActive] = useState(0);
  const current = photos[Math.min(active, photos.length - 1)];

  if (!current) {
    return (
      <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-surface/60 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand">
          <Icon name="image" size={20} />
        </span>
        <span className="text-sm text-muted">ยังไม่มีรูปวัสดุ</span>
        {editHref && (
          <Link
            href={editHref}
            className="text-sm font-medium text-brand hover:underline"
          >
            + เพิ่มรูป
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <a
        href={`/api/attachments/${current.id}`}
        target="_blank"
        rel="noreferrer"
        className="group/cover relative block overflow-hidden rounded-xl border border-line bg-surface shadow-card"
        title="เปิดรูปขนาดเต็ม"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- served by the permission-checked attachments API */}
        <img
          key={current.id}
          src={`/api/attachments/${current.id}`}
          alt={`${name} — ${current.fileName}`}
          className="aspect-[4/3] w-full object-cover transition-transform duration-500 group-hover/cover:scale-[1.04] motion-safe:animate-[backdrop-in_.35s_ease-out]"
        />
        <span className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-slate-900/65 to-transparent px-3 pb-2 pt-6 text-[11.5px] font-medium text-white">
          <span className="flex items-center gap-1 opacity-0 transition-opacity group-hover/cover:opacity-100">
            <Icon name="eye" size={13} /> เปิดขนาดเต็ม
          </span>
          {photos.length > 1 && (
            <span className="rounded-full bg-slate-900/50 px-2 py-px tabular-nums">
              {active + 1}/{photos.length}
            </span>
          )}
        </span>
      </a>
      {photos.length > 1 && (
        <ul className="flex flex-wrap gap-2" aria-label="เลือกรูป">
          {photos.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setActive(i)}
                aria-label={`ดูรูปที่ ${i + 1}`}
                aria-pressed={i === active}
                className={cn(
                  "block overflow-hidden rounded-lg border-2 transition-[border-color,transform,opacity] duration-200 hover:-translate-y-0.5",
                  i === active
                    ? "border-brand"
                    : "border-transparent opacity-70 hover:opacity-100",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/attachments/${p.id}`}
                  alt=""
                  loading="lazy"
                  className="h-12 w-12 object-cover"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
      {editHref && (
        <Link
          href={editHref}
          className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand hover:underline"
        >
          <Icon name="image" size={13} /> เพิ่ม / เปลี่ยนรูป
        </Link>
      )}
    </div>
  );
}
