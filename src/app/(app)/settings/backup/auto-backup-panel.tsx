"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Notice, Section } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { apiFetch, ApiError, useMutation } from "@/lib/client-api";
import { fmtDateTime } from "@/lib/format";

export interface Health {
  lastOk: {
    at: string;
    fileName: string | null;
    copiedTo: string | null;
    copyError: string | null;
  } | null;
  lastAuto: { at: string; status: string } | null;
  copyDir: string | null;
  hoursSince: number | null;
  overdue: boolean;
  overdueHours: number;
}

const ago = (h: number) =>
  h < 1
    ? "ไม่ถึง 1 ชั่วโมงที่แล้ว"
    : h < 48
      ? `${Math.floor(h)} ชั่วโมงที่แล้ว`
      : `${Math.floor(h / 24)} วันที่แล้ว`;

/** Automatic backup status (schedule, last good backup, copy off this disk) and the copy-folder setting. */
export function AutoBackupPanel({ health }: { health: Health }) {
  const router = useRouter();
  const toast = useToast();
  const [dir, setDir] = useState(health.copyDir ?? "");
  const [error, setError] = useState<string>();
  const save = useMutation((key: string, backupCopyDir: string) =>
    apiFetch<{ backupCopyDir: string | null }>("/api/backups/settings", {
      method: "PUT",
      body: { backupCopyDir },
      idempotencyKey: key,
    }),
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    try {
      const r = await save.run(dir);
      if (!r) return;
      toast(
        r.backupCopyDir
          ? {
              tone: "success",
              title: "บันทึกแล้ว",
              message: "ทดสอบเขียนไฟล์ในโฟลเดอร์ผ่าน การสำรองครั้งถัดไปจะคัดลอกไปที่นี่ด้วย",
            }
          : { tone: "info", title: "ปิดการคัดลอกไปเก็บนอกเครื่องแล้ว" },
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  }

  const ok = health.lastOk;
  return (
    <Section title="สำรองอัตโนมัติ">
      <p className="mb-3 text-sm text-muted">
        ระบบสำรองข้อมูลเองทุกวัน เวลา 12:00 และ 17:30 · ถ้าเครื่องปิดอยู่ตอนถึงเวลา
        จะสำรองทันทีเมื่อเปิดเครื่องครั้งถัดไป · เก็บไฟล์ล่าสุด 30 ไฟล์
      </p>
      <div className="mb-4 grid gap-3 md:grid-cols-3">
        <div className="rounded-lg border border-line bg-surface p-3">
          <p className="text-xs text-muted">สำรองสำเร็จครั้งล่าสุด</p>
          <p className="mt-1 text-sm font-semibold">
            {ok ? fmtDateTime(ok.at) : "ยังไม่เคยสำรอง"}
          </p>
          <p className="mt-1">
            {health.overdue ? (
              <Badge tone="danger">
                {ok ? `เกิน ${health.overdueHours / 24} วันแล้ว` : "ควรสำรองทันที"}
              </Badge>
            ) : (
              <Badge tone="success">{ago(health.hoursSince ?? 0)}</Badge>
            )}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-3">
          <p className="text-xs text-muted">สำรองอัตโนมัติครั้งล่าสุด</p>
          <p className="mt-1 text-sm font-semibold">
            {health.lastAuto ? fmtDateTime(health.lastAuto.at) : "ยังไม่มี"}
          </p>
          <p className="mt-1">
            {health.lastAuto ? (
              <Badge
                tone={
                  health.lastAuto.status === "SUCCEEDED"
                    ? "success"
                    : health.lastAuto.status === "FAILED"
                      ? "danger"
                      : "info"
                }
              >
                {health.lastAuto.status === "SUCCEEDED"
                  ? "สำเร็จ"
                  : health.lastAuto.status === "FAILED"
                    ? "ไม่สำเร็จ"
                    : "กำลังทำงาน"}
              </Badge>
            ) : (
              <Badge>รอรอบแรก</Badge>
            )}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-3">
          <p className="text-xs text-muted">สำเนานอกเครื่อง (ครั้งล่าสุด)</p>
          <p className="mt-1 break-all text-sm font-semibold">
            {ok?.copiedTo ??
              (health.copyDir ? "ยังไม่ได้คัดลอก" : "ยังไม่ได้ตั้งโฟลเดอร์")}
          </p>
          <p className="mt-1">
            {ok?.copyError ? (
              <Badge tone="danger">คัดลอกไม่สำเร็จ</Badge>
            ) : ok?.copiedTo ? (
              <Badge tone="success">คัดลอกแล้ว</Badge>
            ) : (
              <Badge tone="warning">ไฟล์อยู่ในเครื่องนี้เท่านั้น</Badge>
            )}
          </p>
        </div>
      </div>
      {ok?.copyError && <Notice tone="danger">{ok.copyError}</Notice>}
      {!health.copyDir && (
        <Notice tone="warning">
          ตอนนี้ไฟล์สำรองอยู่ในฮาร์ดดิสก์เดียวกับระบบ ถ้าเครื่องเสียหรือหาย ไฟล์สำรองจะหายไปด้วย
          · ควรตั้งโฟลเดอร์สำเนาที่อยู่คนละที่ เช่น แฟลชไดรฟ์/ฮาร์ดดิสก์ภายนอก หรือโฟลเดอร์
          OneDrive ของบริษัท
        </Notice>
      )}
      <form
        onSubmit={submit}
        className="mt-3 flex flex-col gap-3 md:flex-row md:items-end"
      >
        <FormField
          label="โฟลเดอร์เก็บสำเนา (นอกเครื่อง)"
          htmlFor="backupCopyDir"
          className="min-w-0 flex-1"
          error={error}
          hint="ตำแหน่งเต็มบนเครื่องแม่ข่าย เช่น E:\EquipManage-Backup หรือ C:\Users\ชื่อ\OneDrive - บริษัท\EquipManage-Backup · เว้นว่าง = ไม่คัดลอก · กดบันทึกแล้วระบบจะทดสอบเขียนไฟล์ให้ก่อน"
        >
          <input
            id="backupCopyDir"
            className="input font-mono"
            value={dir}
            onChange={(e) => setDir(e.target.value)}
            maxLength={400}
            placeholder="E:\EquipManage-Backup"
          />
        </FormField>
        <Button type="submit" loading={save.loading} className="md:mb-6">
          บันทึกและทดสอบ
        </Button>
      </form>
    </Section>
  );
}
