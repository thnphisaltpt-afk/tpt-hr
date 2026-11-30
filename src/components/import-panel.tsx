"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { newKey } from "@/lib/client-api";

interface PlanRow {
  row: number;
  action: "create" | "update" | "same" | "error";
  label: string;
  errors: string[];
  changes: string[];
}
interface Preview {
  rows: PlanRow[];
  summary: { create: number; update: number; same: number; error: number };
}

const ACTION = {
  create: ["เพิ่มใหม่", "success"],
  update: ["อัปเดต", "info"],
  same: ["ไม่เปลี่ยน", "neutral"],
  error: ["ผิดพลาด", "danger"],
} as const;

/** Step 1 download the template · step 2 upload and check · step 3 confirm. Nothing is saved before step 3. */
export function ImportPanel({
  kind,
  title,
  match,
  columns,
  backHref,
}: {
  kind: string;
  title: string;
  match: string;
  columns: { header: string; required?: boolean; hint: string }[];
  backHref: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const [error, setError] = useState<string>();
  const [filter, setFilter] = useState<"all" | "error" | "change">("all");

  async function send(mode: "preview" | "apply", f: File) {
    const form = new FormData();
    form.set("file", f);
    form.set("mode", mode);
    const res = await fetch(`/api/import/${kind}`, {
      method: "POST",
      body: form,
      headers: mode === "apply" ? { "idempotency-key": newKey() } : {},
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const lines = Array.isArray(body?.error?.details)
        ? (body.error.details as unknown[]).filter(
            (d): d is string => typeof d === "string",
          )
        : [];
      throw new Error(
        [body?.error?.message ?? "ทำรายการไม่สำเร็จ", ...lines].join("\n"),
      );
    }
    return body;
  }

  async function check(f: File) {
    setFile(f);
    setPreview(null);
    setError(undefined);
    setBusy("preview");
    try {
      setPreview(await send("preview", f));
      setFilter("all");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function apply() {
    if (!file) return;
    setBusy("apply");
    setError(undefined);
    try {
      const s = (await send("apply", file)) as Preview["summary"];
      toast({
        tone: "success",
        title: "นำเข้าเรียบร้อย",
        message: `เพิ่มใหม่ ${s.create} · อัปเดต ${s.update} · ไม่เปลี่ยน ${s.same}`,
      });
      router.push(backHref);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const s = preview?.summary;
  const rows =
    preview?.rows.filter((r) =>
      filter === "error"
        ? r.action === "error"
        : filter === "change"
          ? r.action === "create" || r.action === "update"
          : true,
    ) ?? [];

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <h2 className="mb-1 text-sm font-semibold">1. ดาวน์โหลดแบบฟอร์ม</h2>
        <p className="mb-3 text-sm text-muted">
          แบบฟอร์มมีข้อมูล{title}ที่มีอยู่แล้วให้ด้วย แก้ในแถวเดิม หรือเพิ่มแถวใหม่ด้านล่าง ·{" "}
          {match}
        </p>
        <a
          href={`/api/import/${kind}/template`}
          className={buttonClass("secondary")}
        >
          ดาวน์โหลดแบบฟอร์ม Excel
        </a>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-brand">
            ดูคอลัมน์ในแบบฟอร์ม
          </summary>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {columns.map((c) => (
              <li key={c.header}>
                <b>{c.header}</b>
                {c.required && <span className="text-danger"> *</span>}
                {c.hint && <span className="text-muted"> — {c.hint}</span>}
              </li>
            ))}
          </ul>
        </details>
      </section>

      <section className="card p-4">
        <h2 className="mb-1 text-sm font-semibold">2. อัปโหลดไฟล์ที่กรอกแล้ว</h2>
        <p className="mb-3 text-sm text-muted">
          ระบบจะตรวจทุกแถวและแสดงผลก่อน ยังไม่บันทึกจนกว่าจะกดยืนยันในขั้นที่ 3
        </p>
        <input
          ref={input}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          hidden
          onChange={(e) => (
            e.target.files?.[0] && check(e.target.files[0]),
            (e.target.value = "")
          )}
        />
        <Button
          onClick={() => input.current?.click()}
          loading={busy === "preview"}
        >
          เลือกไฟล์ .xlsx
        </Button>
        {file && <span className="ml-3 text-sm text-muted">{file.name}</span>}
        {error && (
          <p
            role="alert"
            className="mt-3 whitespace-pre-line rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger"
          >
            {error}
          </p>
        )}
      </section>

      {preview && s && (
        <section className="card p-4">
          <h2 className="mb-2 text-sm font-semibold">3. ตรวจผลและยืนยัน</h2>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="success">เพิ่มใหม่ {s.create}</Badge>
            <Badge tone="info">อัปเดต {s.update}</Badge>
            <Badge>ไม่เปลี่ยน {s.same}</Badge>
            <Badge tone={s.error ? "danger" : "success"}>
              ผิดพลาด {s.error}
            </Badge>
            <select
              aria-label="กรองแถว"
              className="input ml-auto h-8 w-auto py-0 text-sm"
              value={filter}
              onChange={(e) => setFilter(e.target.value as typeof filter)}
            >
              <option value="all">ทุกแถว</option>
              <option value="error">เฉพาะที่ผิดพลาด</option>
              <option value="change">เฉพาะที่เพิ่ม/อัปเดต</option>
            </select>
          </div>
          <div className="max-h-[28rem] overflow-auto rounded-lg border border-line">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface text-left text-xs text-muted">
                <tr className="[&>th]:px-2 [&>th]:py-2">
                  <th className="w-14">แถว</th>
                  <th className="w-24">ผล</th>
                  <th>รายการ</th>
                  <th>รายละเอียด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr
                    key={r.row}
                    className={r.action === "error" ? "bg-danger/5" : ""}
                  >
                    <td className="px-2 py-1.5 tabular-nums text-muted">
                      {r.row}
                    </td>
                    <td className="px-2 py-1.5">
                      <Badge tone={ACTION[r.action][1]}>
                        {ACTION[r.action][0]}
                      </Badge>
                    </td>
                    <td className="px-2 py-1.5">{r.label}</td>
                    <td className="px-2 py-1.5 text-xs">
                      {r.action === "error" ? (
                        <span className="text-danger">
                          {r.errors.join(" · ")}
                        </span>
                      ) : (
                        <span className="text-muted">
                          {r.changes.join(" · ")}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
            {s.error > 0 ? (
              <p className="mr-auto text-sm text-danger">
                แก้แถวที่ผิดพลาดในไฟล์ แล้วอัปโหลดใหม่ (ระบบจะไม่บันทึกจนกว่าทุกแถวถูกต้อง)
              </p>
            ) : (
              <p className="mr-auto text-sm text-muted">
                บันทึกทั้งหมดพร้อมกัน ถ้ามีปัญหาระหว่างบันทึก จะไม่มีรายการใดถูกบันทึก
              </p>
            )}
            <Button
              onClick={apply}
              loading={busy === "apply"}
              disabled={s.error > 0 || s.create + s.update === 0}
            >
              ยืนยันนำเข้า ({s.create + s.update} รายการ)
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
