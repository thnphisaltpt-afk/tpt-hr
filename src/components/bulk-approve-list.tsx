"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

export interface ApproveRow {
  id: string;
  docNo: string;
  href: string;
  title: string;
  detail: string;
  by: string;
  when: string;
  amount?: string;
  /** Why this one cannot be ticked (e.g. your own document). */
  blocked?: string;
  /** Shown in red beside the title (e.g. "เกินกำหนด 3 วัน"). */
  flag?: string;
}

/**
 * Tick documents and act on them in one go (อนุมัติ / จ่ายของ / รับสินค้า / รับคืน / ตรวจรับ / ยกเลิก / พิมพ์ …).
 * Each one is done by the server exactly as on its own page; failures are listed with their reason.
 * With `printPath`, the button opens the printout of the ticked documents instead of calling the server.
 */
export function BulkApproveList({
  rows,
  endpoint,
  noun,
  verb = "อนุมัติ",
  emptyTitle,
  emptyText = "รายการที่ส่งขออนุมัติจะแสดงที่นี่",
  noteLabel = "หมายเหตุการอนุมัติ (ถ้ามี)",
  noteRequired,
  choice,
  footnote = "อนุมัติเต็มจำนวนที่ขอ · ถ้าต้องการลดจำนวนบางรายการ ให้เปิดใบนั้นแล้วอนุมัติจากหน้าใบ",
  printPath,
  confirmText,
}: {
  rows: ApproveRow[];
  endpoint?: string;
  noun: string;
  verb?: string;
  emptyTitle?: string;
  emptyText?: string;
  /** null = no note box. */
  noteLabel?: string | null;
  noteRequired?: boolean;
  /** A dropdown sent along as `choice` (e.g. the new equipment status). */
  choice?: { label: string; options: { value: string; label: string }[] };
  footnote?: string | null;
  printPath?: string;
  /** A statement the user must tick before acting (e.g. "ตรวจนับของจริงแล้ว") — for steps that move stock. */
  confirmText?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? rows.filter((r) => `${r.docNo} ${r.title} ${r.detail} ${r.by}`.toLowerCase().includes(s)) : rows;
  }, [rows, q]);
  const selectable = shown.filter((r) => !r.blocked);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [pick, setPick] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [failed, setFailed] = useState<{ docNo: string; reason: string }[]>([]);
  const [error, setError] = useState<string>();
  const act = useMutation((key: string, body: unknown) =>
    apiFetch<{ approved: string[]; failed: { docNo: string; reason: string }[] }>(endpoint ?? "", {
      method: "POST",
      body,
      idempotencyKey: key,
    }),
  );
  const toggle = (id: string) =>
    setPicked((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const allOn = selectable.length > 0 && selectable.every((r) => picked.has(r.id));

  async function submit() {
    setError(undefined);
    setFailed([]);
    if (printPath) {
      window.open(`${printPath}${printPath.includes("?") ? "&" : "?"}ids=${[...picked].join(",")}`, "_blank");
      return;
    }
    if (confirmText && !confirmed) return setError("กรุณาติ๊กยืนยันก่อน");
    if (noteRequired && !note.trim()) return setError(`กรุณากรอก${noteLabel ?? "หมายเหตุ"}`);
    if (choice && !pick) return setError(`กรุณาเลือก${choice.label}`);
    try {
      const r = await act.run({ ids: [...picked], note: note.trim() || undefined, choice: pick || undefined });
      if (!r) return;
      if (r.approved.length)
        toast({ tone: "success", title: `${verb}แล้ว ${r.approved.length} ${noun}`, message: r.approved.join(", ") });
      setFailed(r.failed);
      setPicked(new Set());
      setConfirmed(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : `${verb}ไม่สำเร็จ`);
    }
  }

  if (!rows.length) return <EmptyState title={emptyTitle ?? `ไม่มี${noun}รอ${verb}`} description={emptyText} />;

  return (
    <div className="space-y-3">
      {failed.length > 0 && (
        <div role="alert" className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {verb}ไม่ได้ {failed.length} {noun}:
          <ul className="mt-1 list-disc pl-5">
            {failed.map((f) => (
              <li key={f.docNo}>
                <b className="font-mono">{f.docNo}</b> — {f.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      {rows.length > 12 && (
        <input
          className="input h-9 max-w-sm py-0"
          placeholder="ค้นหาในรายการนี้ (เลขที่ ชื่อ ผู้ขอ)"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="ค้นหาในรายการ"
        />
      )}
      <div className="card divide-y divide-line">
        <label className="flex items-center gap-3 px-4 py-2.5 text-sm font-semibold">
          <input
            type="checkbox"
            className="accent-[rgb(var(--brand))]"
            checked={allOn}
            onChange={(e) =>
              setPicked((s) => {
                const next = new Set(s);
                for (const r of selectable) e.target.checked ? next.add(r.id) : next.delete(r.id);
                return next;
              })
            }
          />
          เลือกทั้งหมด ({selectable.length}){q && shown.length !== rows.length ? ` จาก ${rows.length}` : ""}
        </label>
        {shown.map((r) => (
          <div key={r.id} className={`flex items-start gap-3 px-4 py-3 ${r.blocked ? "opacity-60" : ""}`}>
            <input
              type="checkbox"
              aria-label={`เลือก ${r.docNo}`}
              className="mt-1 accent-[rgb(var(--brand))]"
              disabled={!!r.blocked}
              checked={picked.has(r.id)}
              onChange={() => toggle(r.id)}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <Link href={r.href} className="font-mono text-sm font-semibold text-brand hover:underline">
                  {r.docNo}
                </Link>
                <span className="font-medium">{r.title}</span>
                {r.flag && <span className="text-xs font-semibold text-danger">{r.flag}</span>}
                {r.amount && <span className="ml-auto font-semibold tabular-nums">{r.amount}</span>}
              </div>
              <p className="text-sm text-muted">{r.detail}</p>
              <p className="text-xs text-muted">
                {[r.by, r.when].filter(Boolean).join(" · ")}
                {r.blocked && <span className="ml-2 text-warning">{r.blocked}</span>}
              </p>
            </div>
          </div>
        ))}
      </div>
      <div className="sticky bottom-3 z-10 flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface/95 p-3 shadow-lg backdrop-blur">
        {choice && (
          <label className="min-w-[12rem] text-xs font-semibold">
            {choice.label}
            <select className="input mt-1 h-9 py-0" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">— เลือก —</option>
              {choice.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {noteLabel && !printPath && (
          <label className="min-w-[14rem] flex-1 text-xs font-semibold">
            {noteLabel}
            <input className="input mt-1 h-9 py-0" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          </label>
        )}
        {confirmText && (
          <label className="flex min-w-[14rem] flex-1 items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 accent-[rgb(var(--brand))]" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>{confirmText}</span>
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button onClick={submit} loading={act.loading} disabled={!picked.size} className="ml-auto">
          {verb}ที่เลือก ({picked.size} {noun})
        </Button>
      </div>
      {footnote && <p className="text-xs text-muted">{footnote}</p>}
    </div>
  );
}
