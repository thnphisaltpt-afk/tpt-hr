"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

/** Download the count sheet, fill it in Excel, upload it back (v1.33). */
export function CountExcel({ id, editable }: { id: string; editable: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(f: File) {
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", f);
      const res = await fetch(`/api/stocktakes/${id}/count-sheet`, { method: "POST", body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error?.message ?? "นำเข้าไม่สำเร็จ");
      toast({
        tone: "success",
        title: `บันทึกผลนับจาก Excel ${body.saved} รายการ`,
        message: body.unknown?.length ? `ไม่พบรหัสในใบนี้: ${body.unknown.slice(0, 8).join(", ")}` : "ยอดสต็อกยังไม่เปลี่ยนจนกว่าจะอนุมัติ",
      });
      router.refresh();
    } catch (e) {
      toast({ tone: "error", title: "นำเข้าผลนับไม่สำเร็จ", message: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5 text-sm">
      <a href={`/api/stocktakes/${id}/count-sheet`} className={buttonClass("secondary", "sm")}>
        ดาวน์โหลดแบบฟอร์มนับ (Excel)
      </a>
      {editable && (
        <>
          <input
            ref={input}
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          />
          <button type="button" className={buttonClass("secondary", "sm")} disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "กำลังนำเข้า…" : "นำเข้าผลนับจาก Excel"}
          </button>
          <span className="text-xs text-muted">กรอกคอลัมน์ “นับได้จริง” แล้วอัปโหลด · ช่องว่าง = ไม่เปลี่ยน</span>
        </>
      )}
    </div>
  );
}
