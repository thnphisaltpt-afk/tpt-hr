"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey } from "@/lib/client-api";

export function NewJobButton() {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await apiFetch<{ id: string }>("/api/job-wages", { body: {}, idempotencyKey: newKey() });
          router.push(`/job-wages/${r.id}`);
        } catch (e) {
          toast({ title: "สร้างไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
          setBusy(false);
        }
      }}
    >
      <Icon name="plus" size={15} /> สร้างตารางงานใหม่
    </Button>
  );
}

/** Open · print · copy · delete for one sheet. */
export function JobActions({ id, name, writer, afterDelete }: { id: string; name: string; writer: boolean; afterDelete?: string }) {
  const router = useRouter();
  const toast = useToast();
  const run = async (fn: () => Promise<void>, fail: string) => {
    try { await fn(); } catch (e) { toast({ title: fail, message: e instanceof ApiError ? e.message : undefined, tone: "error" }); }
  };
  const btn = "rounded p-1.5 text-muted hover:bg-surface-2 hover:text-fg";
  return (
    <span className="inline-flex items-center gap-0.5">
      <Link href={`/print/job-wages?id=${id}`} className={btn} aria-label={`พิมพ์ ${name}`} title="พิมพ์"><Icon name="printer" size={15} /></Link>
      {writer && (
        <>
          <button
            className={btn}
            title="คัดลอกเป็นงานใหม่"
            aria-label={`คัดลอก ${name}`}
            onClick={() =>
              run(async () => {
                const r = await apiFetch<{ id: string }>(`/api/job-wages/${id}/copy`, { body: {}, idempotencyKey: newKey() });
                toast({ title: "คัดลอกแล้ว", message: "รายชื่อ ค่าแรง และรายการค่าใช้จ่ายคัดลอกไป ช่องแรงงานรายวันว่างให้กรอกใหม่", tone: "success" });
                router.push(`/job-wages/${r.id}`);
              }, "คัดลอกไม่สำเร็จ")
            }
          >
            <Icon name="layers" size={15} />
          </button>
          <button
            className="rounded p-1.5 text-muted hover:bg-danger/10 hover:text-danger"
            title="ลบ"
            aria-label={`ลบ ${name}`}
            onClick={() =>
              run(async () => {
                if (!window.confirm(`ลบตารางงาน “${name}” ทั้งตาราง? ย้อนกลับไม่ได้`)) return;
                await apiFetch(`/api/job-wages/${id}`, { method: "DELETE" });
                toast({ title: "ลบแล้ว", tone: "success" });
                if (afterDelete) router.push(afterDelete);
                else router.refresh();
              }, "ลบไม่สำเร็จ")
            }
          >
            <Icon name="trash" size={15} />
          </button>
        </>
      )}
    </span>
  );
}
