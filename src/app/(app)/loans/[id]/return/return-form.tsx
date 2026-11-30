"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { StatusBadge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey, useMutation } from "@/lib/client-api";
import type { Option } from "@/lib/options";
import { CONDITION } from "@/lib/status-labels";

interface Item {
  id: string;
  code: string;
  name: string;
  conditionBefore: string;
}
interface Line {
  checked: boolean;
  condition: string;
  note: string;
  createRepair: boolean;
}

/** SRS 9.5 return form: items being returned, actual return time, condition, receiver, note, optional photos. */
export function ReturnForm({
  loanId,
  items,
  receivers,
  defaultReceiver,
  now,
  minReturn,
}: {
  loanId: string;
  items: Item[];
  receivers: Option[];
  defaultReceiver: string;
  now: string;
  minReturn?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const files = useRef<HTMLInputElement>(null);
  const [lines, setLines] = useState<Record<string, Line>>(
    Object.fromEntries(
      items.map((i) => [
        i.id,
        { checked: true, condition: "GOOD", note: "", createRepair: true },
      ]),
    ),
  );
  const [error, setError] = useState<string | null>(null);
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch<{ status: string; stillOut: number; repairs: string[] }>(
      `/api/loans/${loanId}/return`,
      { body, idempotencyKey: key },
    ),
  );

  const set = (id: string, patch: Partial<Line>) =>
    setLines((l) => ({ ...l, [id]: { ...l[id], ...patch } }));
  const chosen = items.filter((i) => lines[i.id].checked);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const f = new FormData(e.currentTarget);
    if (chosen.length === 0)
      return setError("กรุณาเลือกอุปกรณ์ที่รับคืนอย่างน้อย 1 รายการ");
    const missing = chosen.find(
      (i) =>
        ["DAMAGED", "LOST"].includes(lines[i.id].condition) &&
        !lines[i.id].note.trim(),
    );
    if (missing)
      return setError(`กรุณาระบุรายละเอียดความเสียหายของ ${missing.code}`);
    try {
      const r = await save.run({
        returnedAt: new Date(String(f.get("returnedAt"))).toISOString(),
        receiverId: f.get("receiverId"),
        items: chosen.map((i) => ({
          loanItemId: i.id,
          conditionAfter: lines[i.id].condition,
          note: lines[i.id].note,
          createRepair:
            lines[i.id].condition === "DAMAGED" && lines[i.id].createRepair,
        })),
      });
      if (!r) return;
      // Photos are optional and uploaded after the return is recorded; a failed upload does not undo the return.
      const photos = Array.from(files.current?.files ?? []);
      let failed = 0;
      for (const file of photos) {
        const form = new FormData();
        form.set("file", file);
        form.set("module", "loan");
        form.set("refId", loanId);
        form.set("kind", "return");
        const res = await fetch("/api/attachments", {
          method: "POST",
          body: form,
          headers: { "idempotency-key": newKey() },
        });
        if (!res.ok) failed++;
      }
      toast({
        tone: failed ? "error" : "success",
        title:
          r.status === "RETURNED"
            ? "รับคืนครบทุกรายการแล้ว"
            : `รับคืนแล้ว · ยังไม่คืนอีก ${r.stillOut} รายการ`,
        message:
          [
            r.repairs.length ? `สร้างใบแจ้งซ่อม ${r.repairs.join(", ")}` : "",
            failed ? `อัปโหลดรูปไม่สำเร็จ ${failed} ไฟล์ แนบใหม่ได้ที่หน้ารายละเอียด` : "",
          ]
            .filter(Boolean)
            .join("\n") || undefined,
      });
      router.replace(`/loans/${loanId}`); // the submitted form leaves history, so "back" goes to the list
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "บันทึกการรับคืนไม่สำเร็จ");
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="card space-y-6 p-4 sm:p-6">
      <fieldset>
        <legend className="mb-3 text-base font-semibold">
          1. รายการอุปกรณ์ที่คืน{" "}
          <span className="text-sm font-normal text-muted">
            (จำนวนที่คืน {chosen.length} จาก {items.length})
          </span>
        </legend>
        <ul className="space-y-3">
          {items.map((i) => {
            const l = lines[i.id];
            return (
              <li
                key={i.id}
                className={`rounded-md border p-3 ${l.checked ? "border-line" : "border-line/40 opacity-60"}`}
              >
                <label className="flex cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    checked={l.checked}
                    onChange={(e) => set(i.id, { checked: e.target.checked })}
                    aria-label={`คืน ${i.code} ${i.name}`}
                    className="h-4 w-4 accent-[rgb(var(--brand))]"
                  />
                  <span className="font-mono text-sm text-brand">{i.code}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {i.name}
                  </span>
                  <span className="hidden text-xs text-muted sm:inline">
                    ก่อนยืม:{" "}
                    <StatusBadge map={CONDITION} value={i.conditionBefore} />
                  </span>
                </label>
                {l.checked && (
                  <div className="mt-3 grid gap-3 pl-7 sm:grid-cols-[10rem_1fr]">
                    <select
                      className="input"
                      value={l.condition}
                      onChange={(e) => set(i.id, { condition: e.target.value })}
                      aria-label={`สภาพหลังคืน ${i.code}`}
                    >
                      <option value="GOOD">ดี</option>
                      <option value="FAIR">พอใช้</option>
                      <option value="DAMAGED">ชำรุด</option>
                      <option value="LOST">สูญหาย</option>
                    </select>
                    <input
                      className="input"
                      placeholder={
                        ["DAMAGED", "LOST"].includes(l.condition)
                          ? "รายละเอียดความเสียหาย (จำเป็น)"
                          : "หมายเหตุ (ถ้ามี)"
                      }
                      value={l.note}
                      onChange={(e) => set(i.id, { note: e.target.value })}
                      maxLength={1000}
                      aria-label={`หมายเหตุ ${i.code}`}
                    />
                    {l.condition === "DAMAGED" && (
                      <label className="flex items-center gap-2 text-sm sm:col-span-2">
                        <input
                          type="checkbox"
                          checked={l.createRepair}
                          onChange={(e) =>
                            set(i.id, { createRepair: e.target.checked })
                          }
                          className="accent-[rgb(var(--brand))]"
                        />
                        สร้างใบแจ้งซ่อมทันที (อุปกรณ์จะเป็น “อยู่ระหว่างซ่อม” —
                        ถ้าไม่เลือกจะเป็น “ไม่พร้อมใช้งาน”)
                      </label>
                    )}
                    {l.condition === "LOST" && (
                      <p className="text-xs text-danger sm:col-span-2">
                        อุปกรณ์จะถูกตั้งสถานะ “สูญหาย”
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </fieldset>

      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-3 text-base font-semibold">2. ข้อมูลการรับคืน</legend>
        <FormField label="วันที่และเวลาคืนจริง" htmlFor="returnedAt" required>
          <input
            id="returnedAt"
            name="returnedAt"
            data-backdate
            type="datetime-local"
            className="input"
            defaultValue={now}
            max={now}
            min={minReturn}
          />
        </FormField>
        <FormField label="ผู้รับคืน" htmlFor="receiverId" required>
          <select
            id="receiverId"
            name="receiverId"
            className="input"
            defaultValue={defaultReceiver}
          >
            {receivers.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </FormField>
        <FormField
          label="รูปภาพประกอบ (ถ้าจำเป็น)"
          htmlFor="photos"
          hint="JPG, PNG, WEBP ไม่เกิน 10 MB ต่อไฟล์"
          className="md:col-span-2"
        >
          <input
            ref={files}
            id="photos"
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            className="input file:mr-3 file:rounded file:border-0 file:bg-surface file:px-3 file:py-1 file:text-fg"
          />
        </FormField>
      </fieldset>

      {error && (
        <p
          role="alert"
          className="rounded-md border border-danger/50 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <ButtonLink href={`/loans/${loanId}`} variant="secondary">
          ยกเลิก
        </ButtonLink>
        <Button type="submit" loading={save.loading}>
          บันทึกการรับคืน
        </Button>
      </div>
    </form>
  );
}
