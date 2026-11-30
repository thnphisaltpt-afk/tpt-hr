"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ApiError, newKey } from "@/lib/client-api";
import { Button } from "./button";
import { cn } from "./cn";
import { ConfirmDialog } from "./confirm-dialog";
import { Icon } from "./icon";
import { useToast } from "./toast";

export interface AttachmentItem {
  id: string;
  fileName: string;
  mimeType: string;
  kind: string;
}

/**
 * Upload/list/delete files for a record. Images show as thumbnails, PDFs as links.
 * Validation (type by signature, 10 MB) happens on the server; the accept attribute only helps the picker.
 */
export function AttachmentPanel({
  module,
  refId,
  kinds,
  items,
  canEdit,
  compact,
}: {
  module: "equipment" | "material" | "maintenance" | "loan" | "company" | "goods_receipt" | "vehicle" | "vehicle_trip" | "fuel" | "requisition_expense";
  refId: string;
  kinds: { value: string; label: string; imagesOnly?: boolean }[];
  items: AttachmentItem[];
  canEdit: boolean;
  /** Small tiles and a one-line "+ แนบรูป" button (for several records on one page, e.g. bills of a job). */
  compact?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState(kinds[0].value);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [toDelete, setToDelete] = useState<AttachmentItem | null>(null);
  const current = kinds.find((k) => k.value === kind)!;

  const replaceInput = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState<AttachmentItem | null>(null);

  async function send(file: File, fileKind: string) {
    const form = new FormData();
    form.set("file", file);
    form.set("module", module);
    form.set("refId", refId);
    form.set("kind", fileKind);
    const res = await fetch("/api/attachments", { method: "POST", body: form, headers: { "idempotency-key": newKey() } });
    if (!res.ok) {
      const e = (await res.json().catch(() => null))?.error;
      throw new ApiError(e?.code ?? "UPLOAD", `${file.name}: ${e?.message ?? "อัปโหลดไม่สำเร็จ"}`, res.status);
    }
  }

  /** Swap one file: the new one is stored first, so a failed upload never loses the old photo. */
  async function replace(files: FileList | null) {
    const old = replacing;
    if (!old || !files?.length) return;
    setBusy(true);
    try {
      await send(files[0], old.kind);
      const res = await fetch(`/api/attachments/${old.id}`, { method: "DELETE", headers: { "idempotency-key": newKey() } });
      if (!res.ok) throw new ApiError("DELETE", (await res.json().catch(() => null))?.error?.message ?? "ลบรูปเดิมไม่สำเร็จ", res.status);
      toast({ tone: "success", title: "เปลี่ยนไฟล์เรียบร้อย" });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", title: "เปลี่ยนไฟล์ไม่สำเร็จ", message: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(false);
      setReplacing(null);
    }
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const file of Array.from(files)) await send(file, kind);
      toast({ tone: "success", title: "อัปโหลดไฟล์เรียบร้อย" });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", title: "อัปโหลดไม่สำเร็จ", message: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    if (!toDelete) return;
    setBusy(true);
    const res = await fetch(`/api/attachments/${toDelete.id}`, { method: "DELETE", headers: { "idempotency-key": newKey() } });
    setBusy(false);
    if (res.ok) {
      toast({ tone: "success", title: "ลบไฟล์เรียบร้อย" });
      setToDelete(null);
      router.refresh();
    } else {
      toast({ tone: "error", title: "ลบไฟล์ไม่สำเร็จ", message: (await res.json().catch(() => null))?.error?.message });
    }
  }

  if (compact) {
    const accept = current.imagesOnly ? "image/jpeg,image/png,image/webp" : "image/jpeg,image/png,image/webp,application/pdf";
    return (
      <div className="flex flex-wrap items-start gap-2">
        {items.map((f) => (
          <div key={f.id} className="group/file relative">
            <a href={`/api/attachments/${f.id}`} target="_blank" rel="noreferrer" title={f.fileName} className="block overflow-hidden rounded-md border border-line bg-surface hover:border-brand/50">
              {f.mimeType.startsWith("image/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/attachments/${f.id}`} alt={f.fileName} className="h-16 w-16 object-cover" />
              ) : (
                <span className="flex h-16 w-16 flex-col items-center justify-center gap-0.5 p-1 text-center text-[10px] text-fg/80">
                  <Icon name="report" size={16} className="text-danger" />
                  <span className="line-clamp-2 break-all">{f.fileName}</span>
                </span>
              )}
            </a>
            {canEdit && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setToDelete(f)}
                className="no-print absolute -right-1.5 -top-1.5 hidden h-5 w-5 items-center justify-center rounded-full bg-danger text-white shadow-card group-hover/file:flex focus-visible:flex"
                aria-label={`ลบ ${f.fileName}`}
                title="ลบรูปนี้"
              >
                <Icon name="close" size={11} strokeWidth={2.5} />
              </button>
            )}
          </div>
        ))}
        {items.length === 0 && !canEdit && <span className="text-xs text-muted">ไม่มีรูปบิล</span>}
        {canEdit && (
          <>
            <input ref={input} type="file" multiple hidden accept={accept} onChange={(e) => upload(e.target.files)} />
            <button
              type="button"
              disabled={busy}
              onClick={() => input.current?.click()}
              className="no-print flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-md border border-dashed border-line-strong text-[11px] font-medium text-muted transition-colors hover:border-brand/50 hover:bg-brand-soft hover:text-brand disabled:opacity-50"
              title="แนบรูปบิล / PDF"
            >
              <Icon name="plus" size={15} />
              แนบรูป
            </button>
          </>
        )}
        <ConfirmDialog open={!!toDelete} title="ลบไฟล์แนบ" danger confirmLabel="ลบไฟล์" loading={busy} onConfirm={remove} onCancel={() => setToDelete(null)}>
          ต้องการลบ “{toDelete?.fileName}” ใช่หรือไม่? การลบไม่สามารถย้อนกลับได้
        </ConfirmDialog>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {kinds.map((k) => {
        const list = items.filter((i) => i.kind === k.value);
        return (
          <div key={k.value}>
            <p className="mb-2.5 flex items-center gap-2 text-[12.5px] font-semibold text-fg/70">
              {k.label}
              <span className="rounded-full border border-line bg-surface px-1.5 text-[10.5px] tabular-nums text-muted">{list.length}</span>
            </p>
            {list.length === 0 ? (
              <p className="text-sm text-muted">ยังไม่มีไฟล์</p>
            ) : (
              <ul className="flex flex-wrap gap-3">
                {list.map((f) => (
                  <li key={f.id} className="group/file relative">
                    <a
                      href={`/api/attachments/${f.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="relative block overflow-hidden rounded-lg border border-line bg-surface shadow-card transition-[border-color,box-shadow] duration-200 hover:border-brand/50 hover:shadow-lift"
                      title={f.fileName}
                    >
                      {f.mimeType.startsWith("image/") ? (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/api/attachments/${f.id}`} alt={f.fileName} className="h-28 w-28 object-cover transition-transform duration-300 group-hover/file:scale-105" />
                          <span className="absolute inset-0 flex items-end justify-center bg-gradient-to-t from-slate-900/55 via-transparent to-transparent pb-2 opacity-0 transition-opacity duration-200 group-hover/file:opacity-100">
                            <span className="flex items-center gap-1 text-[11px] font-semibold text-white">
                              <Icon name="eye" size={13} /> เปิดดู
                            </span>
                          </span>
                        </>
                      ) : (
                        <span className="flex h-28 w-44 flex-col items-center justify-center gap-1.5 p-3 text-center text-xs text-fg/80">
                          <span className="flex h-9 w-9 items-center justify-center rounded-md bg-panel text-danger shadow-card ring-1 ring-line">
                            <Icon name="report" size={17} />
                          </span>
                          <span className="line-clamp-2 break-all">{f.fileName}</span>
                        </span>
                      )}
                    </a>
                    {canEdit && (
                      <div className="no-print mt-1.5 flex justify-between gap-1 text-xs">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => (setReplacing(f), replaceInput.current?.click())}
                          className="flex items-center gap-1 rounded px-1 py-0.5 font-medium text-brand hover:bg-brand-soft disabled:opacity-50"
                          aria-label={`เปลี่ยน ${f.fileName}`}
                        >
                          <Icon name="reset" size={12} /> เปลี่ยน
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setToDelete(f)}
                          className="flex items-center gap-1 rounded px-1 py-0.5 font-medium text-danger hover:bg-danger/5 disabled:opacity-50"
                          aria-label={`ลบ ${f.fileName}`}
                        >
                          <Icon name="trash" size={12} /> ลบ
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      {canEdit && (
        // Drop zone: dropped files go through the same upload (and the same server checks) as the picker.
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!busy) upload(e.dataTransfer.files);
          }}
          className={cn(
            "no-print flex flex-wrap items-center gap-3 rounded-lg border border-dashed px-4 py-4 transition-colors",
            dragging ? "border-brand bg-brand-soft" : "border-line-strong bg-surface/60",
          )}
        >
          <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-panel shadow-card ring-1", dragging ? "text-brand ring-brand/40" : "text-muted ring-line")}>
            <Icon name="upload" size={18} />
          </span>
          {/* Wraps under the icon when the column is narrow, instead of squeezing the text. */}
          <span className="min-w-[11rem] flex-1">
            <span className="block text-sm font-medium text-fg">{dragging ? "ปล่อยไฟล์เพื่ออัปโหลด" : `ลากไฟล์มาวางที่นี่ หรือกดปุ่มเพื่อเลือก${current.label}`}</span>
            <span className="block text-xs text-muted">{current.imagesOnly ? "JPG, PNG, WEBP" : "JPG, PNG, WEBP, PDF"} ไม่เกิน 10 MB</span>
          </span>
          <span className="flex flex-wrap items-center gap-2">
            {kinds.length > 1 && (
              <select value={kind} onChange={(e) => setKind(e.target.value)} className="input h-9 w-auto py-1" aria-label="ประเภทไฟล์">
                {kinds.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            )}
            <input
              ref={input}
              type="file"
              multiple
              hidden
              accept={current.imagesOnly ? "image/jpeg,image/png,image/webp" : "image/jpeg,image/png,image/webp,application/pdf"}
              onChange={(e) => upload(e.target.files)}
            />
            <Button variant="secondary" size="sm" className="h-9" loading={busy} onClick={() => input.current?.click()}>
              <Icon name="plus" size={14} /> อัปโหลด{current.label}
            </Button>
          </span>
        </div>
      )}
      <input
        ref={replaceInput}
        type="file"
        hidden
        accept={kinds.find((k) => k.value === replacing?.kind)?.imagesOnly ? "image/jpeg,image/png,image/webp" : "image/jpeg,image/png,image/webp,application/pdf"}
        onChange={(e) => (replace(e.target.files), (e.target.value = ""))}
      />
      <ConfirmDialog open={!!toDelete} title="ลบไฟล์แนบ" danger confirmLabel="ลบไฟล์" loading={busy} onConfirm={remove} onCancel={() => setToDelete(null)}>
        ต้องการลบ “{toDelete?.fileName}” ใช่หรือไม่? การลบไม่สามารถย้อนกลับได้
      </ConfirmDialog>
    </div>
  );
}
