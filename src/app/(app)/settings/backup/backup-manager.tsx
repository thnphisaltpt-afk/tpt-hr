"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ActionButton } from "@/components/ui/action-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { Notice, Section } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { fmtDateTime } from "@/lib/format";

interface FileRow {
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
}
interface JobRow {
  id: string;
  kind: string;
  status: string;
  fileName: string | null;
  actorName: string;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
}
interface Report {
  ok: boolean;
  fileName: string;
  createdAt: string | null;
  createdBy: string | null;
  counts: Record<string, number>;
  files: number;
  errors: string[];
  warnings: string[];
}

const KIND = {
  BACKUP: "สำรองข้อมูล",
  RESTORE: "กู้คืนข้อมูล",
  IMPORT: "นำเข้าไฟล์",
} as Record<string, string>;
const STATUS = {
  SUCCEEDED: ["สำเร็จ", "success"],
  FAILED: ["ไม่สำเร็จ", "danger"],
  RUNNING: ["กำลังทำงาน", "info"],
} as Record<string, [string, "success" | "danger" | "info"]>;
/** Tables worth showing in the summary; the rest are counted in "อื่น ๆ". */
const MAIN_TABLES: Record<string, string> = {
  users: "ผู้ใช้",
  equipment: "อุปกรณ์",
  materials: "วัสดุ",
  stock_transactions: "ประวัติสต็อก",
  requisitions: "ใบเบิก",
  loans: "ใบยืม",
  maintenance_orders: "งานซ่อม",
  purchase_orders: "ใบสั่งซื้อ",
  stocktake_sessions: "ใบตรวจนับ",
  attachments: "ไฟล์แนบ",
};

const fileKind = (n: string) =>
  n.startsWith("pre-restore-")
    ? "ก่อนกู้คืน"
    : n.startsWith("uploaded-")
      ? "อัปโหลด"
      : "สำรองปกติ";
const fmtSize = (b: number) =>
  b >= 1024 * 1024
    ? `${(b / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(b / 1024))} KB`;

/** Plain fetch: upload is multipart and restore must not carry an idempotency key (see the restore route). */
async function post<T>(url: string, body: FormData | object): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    credentials: "same-origin",
    ...(body instanceof FormData
      ? { body }
      : {
          body: JSON.stringify(body),
          headers: { "content-type": "application/json" },
        }),
  }).catch(() => null);
  if (!res) throw new Error("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error ?? {};
    const details = Array.isArray(e.details)
      ? e.details.filter((d: unknown) => typeof d === "string")
      : [];
    throw new Error([e.message ?? "ทำรายการไม่สำเร็จ", ...details].join("\n"));
  }
  return data as T;
}

export function BackupManager({
  files,
  jobs,
}: {
  files: FileRow[];
  jobs: JobRow[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function validate(fileName: string) {
    setBusy(fileName);
    setError(null);
    try {
      setReport(
        await post<Report>(
          `/api/backups/${encodeURIComponent(fileName)}/validate`,
          {},
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function upload(file: File) {
    setBusy("upload");
    setError(null);
    const form = new FormData();
    form.append("file", file);
    try {
      setReport(await post<Report>("/api/backups/upload", form));
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function restore() {
    if (!report) return;
    if (confirmText !== "RESTORE")
      return setRestoreError("พิมพ์ RESTORE (ตัวพิมพ์ใหญ่) เพื่อยืนยัน");
    setBusy("restore");
    setRestoreError(null);
    try {
      await post(
        `/api/backups/${encodeURIComponent(report.fileName)}/restore`,
        { confirm: "RESTORE" },
      );
      toast({
        tone: "success",
        title: "กู้คืนข้อมูลเรียบร้อย",
        message: "กรุณาเข้าสู่ระบบใหม่ด้วยบัญชีในข้อมูลที่กู้คืน",
      });
      window.location.href = "/login"; // every session was cleared by the restore
    } catch (e) {
      setRestoreError((e as Error).message);
      setBusy(null);
    }
  }

  const otherCount = report
    ? Object.entries(report.counts)
        .filter(([t]) => !MAIN_TABLES[t])
        .reduce((s, [, n]) => s + n, 0)
    : 0;

  return (
    <div className="space-y-4">
      <Section index={1} title="สำรองข้อมูล">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            สร้างไฟล์สำรองของข้อมูลปัจจุบันทั้งหมดบนเซิร์ฟเวอร์ แล้วดาวน์โหลดเก็บไว้นอกเครื่องได้
          </p>
          <ActionButton
            variant="primary"
            spec={{
              label: "สำรองข้อมูลตอนนี้",
              endpoint: "/api/backups",
              description:
                "ระบบจะอ่านข้อมูลทุกตารางในจังหวะเดียวกัน (ไม่ต้องหยุดใช้งาน) พร้อมไฟล์แนบ แล้วบันทึกเป็นไฟล์บนเซิร์ฟเวอร์",
              onSuccess: (r) => ({
                title: "สำรองข้อมูลเรียบร้อย",
                message: (r as { fileName?: string })?.fileName,
              }),
            }}
          />
        </div>
      </Section>

      <Section index={2} title="กู้คืนข้อมูล">
        <div className="space-y-4">
          <p className="text-sm">
            เลือก <b>ตรวจสอบ</b> ที่ไฟล์ในตารางด้านล่าง หรืออัปโหลดไฟล์สำรอง (.json.gz)
            ระบบจะตรวจรูปแบบ ค่าตรวจสอบ ความสัมพันธ์ของข้อมูล และยอดสต็อกก่อน —
            ยังไม่มีการเปลี่ยนข้อมูลจนกว่าจะกดกู้คืน
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInput}
              type="file"
              accept=".gz,application/gzip"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
              aria-label="เลือกไฟล์สำรอง"
            />
            <Button
              variant="secondary"
              loading={busy === "upload"}
              onClick={() => fileInput.current?.click()}
            >
              อัปโหลดไฟล์สำรองเพื่อตรวจสอบ
            </Button>
          </div>
          {error && <Notice tone="danger">{error}</Notice>}

          {report && (
            <div className="rounded-lg border border-line">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-3">
                <div>
                  <p className="font-mono text-sm font-medium">
                    {report.fileName}
                  </p>
                  {report.createdAt && (
                    <p className="text-xs text-muted">
                      สร้างเมื่อ {fmtDateTime(report.createdAt)} โดย{" "}
                      {report.createdBy ?? "-"}
                    </p>
                  )}
                </div>
                {report.ok ? (
                  <Badge tone="success">ผ่านการตรวจสอบ</Badge>
                ) : (
                  <Badge tone="danger">ไม่ผ่านการตรวจสอบ</Badge>
                )}
              </div>
              <div className="space-y-3 px-4 py-3 text-sm">
                {report.errors.length > 0 && (
                  <div>
                    <p className="mb-1 font-medium text-danger">
                      ปัญหาที่ต้องแก้ ({report.errors.length})
                    </p>
                    <ul className="list-disc space-y-0.5 pl-5 text-danger">
                      {report.errors.map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {report.warnings.length > 0 && (
                  <div>
                    <p className="mb-1 font-medium text-warning">ข้อควรทราบ</p>
                    <ul className="list-disc space-y-0.5 pl-5 text-warning">
                      {report.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {Object.keys(report.counts).length > 0 && (
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3 lg:grid-cols-4">
                    {Object.entries(MAIN_TABLES).map(([t, label]) => (
                      <div
                        key={t}
                        className="flex justify-between gap-2 border-b border-line/60 py-1"
                      >
                        <dt className="text-muted">{label}</dt>
                        <dd className="tabular-nums">
                          {(report.counts[t] ?? 0).toLocaleString()}
                        </dd>
                      </div>
                    ))}
                    <div className="flex justify-between gap-2 border-b border-line/60 py-1">
                      <dt className="text-muted">ข้อมูลอื่น ๆ</dt>
                      <dd className="tabular-nums">
                        {otherCount.toLocaleString()}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
              {report.ok && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
                  <p className="text-xs text-muted">
                    ข้อมูลปัจจุบันทั้งหมดจะถูกแทนที่ ระบบสำรองข้อมูลปัจจุบันให้อัตโนมัติก่อนกู้คืน
                  </p>
                  <Button
                    variant="danger"
                    onClick={() => {
                      setConfirmText("");
                      setRestoreError(null);
                      setConfirmOpen(true);
                    }}
                  >
                    กู้คืนจากไฟล์นี้
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </Section>

      <Section index={3} title="ไฟล์สำรองบนเซิร์ฟเวอร์" count={files.length} flush>
        {files.length === 0 ? (
          <p className="px-5 py-6 text-center text-sm text-muted">
            ยังไม่มีไฟล์สำรอง
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface text-[13px] text-muted">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">ไฟล์</th>
                  <th className="px-4 py-2.5 text-left font-medium">ประเภท</th>
                  <th className="px-4 py-2.5 text-right font-medium">ขนาด</th>
                  <th className="px-4 py-2.5 text-left font-medium">วันที่</th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    การจัดการ
                  </th>
                </tr>
              </thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.fileName} className="border-t border-line">
                    <td className="px-4 py-2.5 font-mono text-xs">
                      {f.fileName}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      {fileKind(f.fileName)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">
                      {fmtSize(f.sizeBytes)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      {fmtDateTime(f.modifiedAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      <a
                        href={`/api/backups/${encodeURIComponent(f.fileName)}`}
                        className="text-brand hover:underline"
                      >
                        ดาวน์โหลด
                      </a>
                      <button
                        type="button"
                        className="ml-4 text-brand hover:underline disabled:opacity-50"
                        disabled={busy === f.fileName}
                        onClick={() => validate(f.fileName)}
                      >
                        {busy === f.fileName ? "กำลังตรวจ…" : "ตรวจสอบ / กู้คืน"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section
        index={4}
        title="ประวัติการสำรองและกู้คืน"
        count={jobs.length}
        flush
        collapsible
        defaultOpen={jobs.length > 0}
      >
        {jobs.length === 0 ? (
          <p className="px-5 py-6 text-center text-sm text-muted">ยังไม่มีประวัติ</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface text-[13px] text-muted">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">วันเวลา</th>
                  <th className="px-4 py-2.5 text-left font-medium">รายการ</th>
                  <th className="px-4 py-2.5 text-left font-medium">ไฟล์</th>
                  <th className="px-4 py-2.5 text-left font-medium">
                    ผู้ดำเนินการ
                  </th>
                  <th className="px-4 py-2.5 text-left font-medium">ผล</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.id} className="border-t border-line align-top">
                    <td className="whitespace-nowrap px-4 py-2.5">
                      {fmtDateTime(j.startedAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      {KIND[j.kind] ?? j.kind}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs">
                      {j.fileName ?? "-"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      {j.actorName}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone={STATUS[j.status]?.[1] ?? "neutral"}>
                        {STATUS[j.status]?.[0] ?? j.status}
                      </Badge>
                      {j.error && (
                        <p className="mt-1 max-w-xs text-xs text-danger">
                          {j.error}
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section index={5} title="ย้ายเครื่องหลัก (ไฟล์ติดตั้ง)">
        <div className="space-y-3 text-sm">
          <p className="text-muted">
            ดาวน์โหลดโปรแกรมทั้งชุดพร้อมข้อมูลล่าสุด ณ ตอนกด
            เพื่อนำไปติดตั้งเป็นเครื่องหลักเครื่องใหม่ (เช่น เครื่องของบริษัท) —
            ระบบสำรองข้อมูลให้ก่อนอัตโนมัติ
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-fg/80">
            <li>
              ที่เครื่องใหม่: ติดตั้ง Node.js รุ่น LTS แล้วแตกไฟล์ zip (ไม่ควรไว้ใน OneDrive)
            </li>
            <li>
              ดับเบิลคลิก “ติดตั้งครั้งแรก.bat” — ข้อมูลจะถูกนำเข้าและได้ไอคอน EquipManage
              บนหน้าจอ
            </li>
            <li>
              เปิด Firewall พอร์ต 3002 ที่เครื่องใหม่ แล้วให้ทุกเครื่องใช้ลิงก์ของเครื่องใหม่
            </li>
            <li>
              เครื่องนี้กด “ปิดระบบ EquipManage” และเลิกใช้เป็นเครื่องหลัก
              เพื่อไม่ให้ข้อมูลแยกเป็น 2 ชุด
            </li>
          </ol>
          <Notice tone="warning">
            ไฟล์นี้มีข้อมูลบริษัทและรหัสผ่าน (เข้ารหัสแล้ว) ทั้งหมด ย้ายด้วย USB หรือไดรฟ์ส่วนตัว
            อย่าแชร์เป็นลิงก์สาธารณะ
          </Notice>
          <a
            href="/api/install-package"
            download
            className={buttonClass("primary")}
          >
            ดาวน์โหลดไฟล์ติดตั้งพร้อมข้อมูล
          </a>
        </div>
      </Section>

      <ConfirmDialog
        open={confirmOpen}
        title="ยืนยันการกู้คืนข้อมูล"
        description="ข้อมูลปัจจุบันทั้งหมดจะถูกแทนที่ด้วยข้อมูลในไฟล์สำรอง ผู้ใช้ทุกคนจะต้องเข้าสู่ระบบใหม่"
        danger
        confirmLabel="กู้คืนข้อมูล"
        loading={busy === "restore"}
        onConfirm={restore}
        onCancel={() => busy !== "restore" && setConfirmOpen(false)}
      >
        <div className="space-y-3">
          <Notice>
            ระบบจะสำรองข้อมูลปัจจุบันเป็นไฟล์ “ก่อนกู้คืน” ให้อัตโนมัติ หากกู้คืนไม่สำเร็จ
            ข้อมูลเดิมจะไม่ถูกเปลี่ยน
          </Notice>
          <p className="font-mono text-xs">{report?.fileName}</p>
          <FormField
            label="พิมพ์ RESTORE เพื่อยืนยัน"
            htmlFor="restore-confirm"
            required
          >
            <input
              id="restore-confirm"
              className="input font-mono"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              autoComplete="off"
            />
          </FormField>
          {restoreError && (
            <p role="alert" className="whitespace-pre-line text-sm text-danger">
              {restoreError}
            </p>
          )}
        </div>
      </ConfirmDialog>
    </div>
  );
}
