"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

interface Row {
  docType: string;
  label: string;
  prefix: string;
  pattern: string;
  lastNumber: number;
  next: string;
}

/** Same token rules as the server's formatDocNo, for the live preview only. */
function preview(
  pattern: string,
  prefix: string,
  year: number,
  month: number,
  seq: number,
) {
  return pattern
    .replaceAll("{PREFIX}", prefix)
    .replaceAll("{YYYY}", String(year))
    .replaceAll("{YY}", String(year).slice(-2))
    .replaceAll("{MM}", String(month).padStart(2, "0"))
    .replace(/\{SEQ(?::(\d+))?\}/g, (_, w) =>
      String(seq).padStart(Number(w ?? 4), "0"),
    );
}

export function DocCodeEditor({
  rows,
  year,
  month,
}: {
  rows: Row[];
  year: number;
  month: number;
}) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation((key: string, r: Row) =>
    apiFetch<{ next: string }>(`/api/settings/document-codes/${r.docType}`, {
      method: "PUT",
      body: { prefix: r.prefix, pattern: r.pattern },
      idempotencyKey: key,
    }),
  );

  async function submit() {
    if (!editing) return;
    setError(null);
    try {
      const r = await save.run(editing);
      toast({
        tone: "success",
        title: `บันทึกรูปแบบ${editing.label}แล้ว`,
        message: `เลขถัดไป: ${r?.next}`,
      });
      setEditing(null);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? [err.message, ...Object.values(err.fieldErrors)].join("\n")
          : "บันทึกไม่สำเร็จ",
      );
    }
  }

  return (
    <>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-surface text-xs text-muted">
            <tr>
              <th className="px-3 py-2 text-left font-medium">เอกสาร</th>
              <th className="px-3 py-2 text-left font-medium">คำนำหน้า</th>
              <th className="px-3 py-2 text-left font-medium">รูปแบบ</th>
              <th className="px-3 py-2 text-right font-medium">ใช้ไปแล้วปีนี้</th>
              <th className="px-3 py-2 text-left font-medium">เลขถัดไป</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.docType}
                className="border-b border-line/60 last:border-0"
              >
                <td className="px-3 py-2">{r.label}</td>
                <td className="px-3 py-2 font-mono text-xs">{r.prefix}</td>
                <td className="px-3 py-2 font-mono text-xs text-muted">
                  {r.pattern}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {r.lastNumber.toLocaleString()}
                </td>
                <td className="px-3 py-2 font-mono text-xs text-brand">
                  {r.next}
                </td>
                <td className="px-3 py-2 text-right">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setError(null);
                      setEditing({ ...r });
                    }}
                  >
                    แก้ไข
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted">
        ตัวแปรที่ใช้ได้: <code>{"{PREFIX}"}</code> คำนำหน้า, <code>{"{YYYY}"}</code>/
        <code>{"{YY}"}</code> ปี ค.ศ., <code>{"{MM}"}</code> เดือน,{" "}
        <code>{"{SEQ:4}"}</code> ลำดับ 4 หลัก (เริ่มนับใหม่ทุกปี)
      </p>

      <ConfirmDialog
        open={!!editing}
        title={`รูปแบบ${editing?.label ?? ""}`}
        confirmLabel="บันทึก"
        loading={save.loading}
        onConfirm={submit}
        onCancel={() => setEditing(null)}
      >
        {editing && (
          <div className="space-y-3 text-fg">
            <FormField
              label="คำนำหน้า"
              htmlFor="dc-prefix"
              required
              hint="A-Z, 0-9 และ - ไม่เกิน 10 ตัว"
            >
              <input
                id="dc-prefix"
                className="input font-mono"
                value={editing.prefix}
                maxLength={10}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    prefix: e.target.value.toUpperCase(),
                  })
                }
              />
            </FormField>
            <FormField label="รูปแบบ" htmlFor="dc-pattern" required>
              <input
                id="dc-pattern"
                className="input font-mono"
                value={editing.pattern}
                maxLength={60}
                onChange={(e) =>
                  setEditing({ ...editing, pattern: e.target.value })
                }
              />
            </FormField>
            <p className="text-sm">
              ตัวอย่างเลขถัดไป:{" "}
              <span className="font-mono text-brand">
                {preview(
                  editing.pattern,
                  editing.prefix,
                  year,
                  month,
                  editing.lastNumber + 1,
                )}
              </span>
            </p>
            {error && (
              <p
                role="alert"
                className="whitespace-pre-line text-sm text-danger"
              >
                {error}
              </p>
            )}
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
