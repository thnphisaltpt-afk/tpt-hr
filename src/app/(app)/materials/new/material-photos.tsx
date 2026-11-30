"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/components/ui/cn";

export const MAX_PHOTOS = 10;
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;

export interface PickedPhoto {
  key: string;
  file: File;
  url: string;
}

/**
 * Photos of a material inside its form. Nothing is sent until the form is saved: new picks are previewed from the
 * device, and removing a saved photo only marks it (undo until saved). The first photo left is the cover in lists.
 * The server still checks each file's real type and size; the checks here only give a quick, clear message.
 */
export function MaterialPhotos({
  saved,
  removed,
  onRemovedChange,
  added,
  onAddedChange,
}: {
  saved: { id: string; fileName: string }[];
  removed: string[];
  onRemovedChange: (ids: string[]) => void;
  added: PickedPhoto[];
  onAddedChange: (photos: PickedPhoto[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef(added);
  latest.current = added;
  // Free the device previews when the form goes away.
  useEffect(
    () => () => latest.current.forEach((p) => URL.revokeObjectURL(p.url)),
    [],
  );

  const kept = saved.filter((p) => !removed.includes(p.id)).length;
  const room = MAX_PHOTOS - kept - added.length;

  function pick(files: FileList | File[] | null) {
    if (!files) return;
    const list = Array.from(files);
    const bad = list.filter((f) => !TYPES.includes(f.type));
    const big = list.filter(
      (f) => TYPES.includes(f.type) && f.size > MAX_BYTES,
    );
    const ok = list.filter(
      (f) => TYPES.includes(f.type) && f.size <= MAX_BYTES,
    );
    const take = ok.slice(0, Math.max(0, room));
    const notes = [
      bad.length && `ข้ามไฟล์ที่ไม่ใช่รูป JPG/PNG/WEBP ${bad.length} ไฟล์`,
      big.length && `ข้ามรูปที่ใหญ่เกิน 10 MB ${big.length} รูป`,
      ok.length > take.length && `ใส่ได้สูงสุด ${MAX_PHOTOS} รูปต่อวัสดุ`,
    ].filter(Boolean);
    setError(notes.join(" · "));
    if (take.length)
      onAddedChange([
        ...added,
        ...take.map((file) => ({
          key: `${file.name}-${file.size}-${Math.random()}`,
          file,
          url: URL.createObjectURL(file),
        })),
      ]);
    if (input.current) input.current.value = "";
  }

  function drop(p: PickedPhoto) {
    URL.revokeObjectURL(p.url);
    onAddedChange(added.filter((x) => x.key !== p.key));
  }

  // The cover is the first photo that will still be there after saving.
  const coverId =
    saved.find((p) => !removed.includes(p.id))?.id ?? added[0]?.key;

  const tile =
    "group/photo relative h-28 w-28 overflow-hidden rounded-xl border bg-surface shadow-card transition-[border-color,box-shadow,transform] duration-200";
  const badge = (text: string, cls: string) => (
    <span
      className={cn(
        "absolute left-1.5 top-1.5 rounded-full px-1.5 py-px text-[10.5px] font-semibold shadow-card",
        cls,
      )}
    >
      {text}
    </span>
  );

  return (
    <div
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        pick(e.dataTransfer.files);
      }}
      className={cn(
        "rounded-xl border border-dashed p-3 transition-colors sm:p-4",
        dragging
          ? "border-brand bg-brand-soft"
          : "border-line-strong bg-surface/50",
      )}
    >
      <ul className="flex flex-wrap gap-3" aria-label="รูปวัสดุ">
        {saved.map((p) => {
          const gone = removed.includes(p.id);
          return (
            <li
              key={p.id}
              className={cn(
                tile,
                gone
                  ? "border-danger/50"
                  : "border-line hover:border-brand/50 hover:shadow-lift",
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/attachments/${p.id}`}
                alt={p.fileName}
                className={cn(
                  "h-full w-full object-cover transition",
                  gone && "scale-95 opacity-30 grayscale",
                )}
              />
              {p.id === coverId && badge("รูปหลัก", "bg-brand text-white")}
              {gone ? (
                <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-panel/75 text-center backdrop-blur-[1px]">
                  <span className="text-[11px] font-semibold text-danger">
                    จะลบเมื่อบันทึก
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onRemovedChange(removed.filter((id) => id !== p.id))
                    }
                    className="rounded-md bg-panel px-2 py-0.5 text-[11px] font-semibold text-brand shadow-card ring-1 ring-line hover:bg-brand-soft"
                  >
                    เก็บไว้
                  </button>
                </span>
              ) : (
                <RemoveButton
                  label={`ลบรูป ${p.fileName}`}
                  onClick={() => onRemovedChange([...removed, p.id])}
                />
              )}
            </li>
          );
        })}
        {added.map((p) => (
          <li key={p.key} className={cn(tile, "animate-badge border-brand/40")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={p.url}
              alt={p.file.name}
              className="h-full w-full object-cover"
            />
            {p.key === coverId
              ? badge("รูปหลัก", "bg-brand text-white")
              : badge("ใหม่", "bg-panel text-brand ring-1 ring-brand/30")}
            <RemoveButton
              label={`เอารูป ${p.file.name} ออก`}
              onClick={() => drop(p)}
            />
          </li>
        ))}
        {room > 0 && (
          <li>
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="flex h-28 w-28 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong bg-panel text-[12px] font-medium text-muted transition-colors hover:border-brand/60 hover:bg-brand-soft hover:text-brand focus-visible:border-brand"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-soft text-brand">
                <Icon name="image" size={18} />
              </span>
              เพิ่มรูป
            </button>
          </li>
        )}
      </ul>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={TYPES.join(",")}
        onChange={(e) => pick(e.target.files)}
        aria-label="เลือกรูปวัสดุ"
      />
      <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
        <Icon name="upload" size={13} />
        {dragging
          ? "ปล่อยรูปเพื่อเพิ่ม"
          : `ลากรูปมาวาง หรือกด “เพิ่มรูป” · JPG, PNG, WEBP ไม่เกิน 10 MB · สูงสุด ${MAX_PHOTOS} รูป · รูปแรกเป็นรูปหลัก`}
      </p>
      {error && (
        <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function RemoveButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title="ลบรูปนี้"
      className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/60 text-white shadow-card backdrop-blur transition hover:bg-danger focus-visible:opacity-100 sm:opacity-0 sm:group-hover/photo:opacity-100"
    >
      <Icon name="close" size={12} strokeWidth={2.5} duotone={false} />
    </button>
  );
}
