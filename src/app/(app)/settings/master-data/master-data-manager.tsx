"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

interface Row {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  taxId: string;
  contactName: string;
  phone: string;
  email: string;
  address: string;
}
const blank: Row = {
  id: "",
  code: "",
  name: "",
  isActive: true,
  taxId: "",
  contactName: "",
  phone: "",
  email: "",
  address: "",
};

export function MasterDataManager({
  type,
  label,
  hasActive,
  rows,
}: {
  type: string;
  label: string;
  hasActive: boolean;
  rows: Row[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState<Row | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const supplier = type === "suppliers";
  const save = useMutation((key: string, r: Row) =>
    apiFetch(
      r.id
        ? `/api/settings/master/${type}/${r.id}`
        : `/api/settings/master/${type}`,
      { method: r.id ? "PUT" : "POST", body: r, idempotencyKey: key },
    ),
  );

  async function submit() {
    if (!editing) return;
    const errs: Record<string, string> = {};
    if (!editing.code.trim()) errs.code = "กรุณาระบุรหัส";
    if (!editing.name.trim()) errs.name = "กรุณาระบุชื่อ";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    try {
      await save.run(editing);
      toast({
        tone: "success",
        title: editing.id ? "บันทึกการแก้ไขแล้ว" : `เพิ่ม${label}แล้ว`,
        message: `${editing.code} · ${editing.name}`,
      });
      setEditing(null);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError)
        setErrors(
          err.code === "DUPLICATE"
            ? { code: "รหัสนี้มีอยู่แล้ว" }
            : { ...err.fieldErrors, _: err.message },
        );
    }
  }

  const input = (
    k: keyof Row,
    lbl: string,
    required = false,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <FormField
      label={lbl}
      htmlFor={`md-${k}`}
      required={required}
      error={errors[k]}
    >
      <input
        id={`md-${k}`}
        className="input"
        value={String(editing?.[k] ?? "")}
        onChange={(e) => setEditing((r) => r && { ...r, [k]: e.target.value })}
        {...props}
      />
    </FormField>
  );

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button
          size="sm"
          onClick={() => {
            setErrors({});
            setEditing({ ...blank });
          }}
        >
          <Icon name="plus" size={14} /> เพิ่ม{label}
        </Button>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-surface text-xs text-muted">
            <tr>
              <th className="px-3 py-2 text-left font-medium">รหัส</th>
              <th className="px-3 py-2 text-left font-medium">ชื่อ</th>
              {supplier && (
                <th className="hidden px-3 py-2 text-left font-medium md:table-cell">
                  ติดต่อ
                </th>
              )}
              {hasActive && (
                <th className="px-3 py-2 text-left font-medium">สถานะ</th>
              )}
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
                className={`border-b border-line/60 last:border-0 ${r.isActive ? "" : "opacity-60"}`}
              >
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                  {r.code}
                </td>
                <td className="px-3 py-2">{r.name}</td>
                {supplier && (
                  <td className="hidden px-3 py-2 text-xs text-muted md:table-cell">
                    {[r.contactName, r.phone, r.email]
                      .filter(Boolean)
                      .join(" · ") || "-"}
                  </td>
                )}
                {hasActive && (
                  <td className="px-3 py-2">
                    {r.isActive ? (
                      <Badge tone="success">ใช้งาน</Badge>
                    ) : (
                      <Badge>ปิดใช้งาน</Badge>
                    )}
                  </td>
                )}
                <td className="px-3 py-2 text-right">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setErrors({});
                      setEditing({ ...r });
                    }}
                  >
                    แก้ไข
                  </Button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-muted">
                  ยังไม่มีข้อมูล
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={!!editing}
        title={editing?.id ? `แก้ไข${label}` : `เพิ่ม${label}`}
        confirmLabel="บันทึก"
        loading={save.loading}
        onConfirm={submit}
        onCancel={() => setEditing(null)}
      >
        <div className="grid gap-3 text-fg sm:grid-cols-2">
          {input("code", "รหัส", true, {
            maxLength: 30,
            className: "input font-mono",
          })}
          {input("name", "ชื่อ", true, { maxLength: 200 })}
          {supplier && (
            <>
              {input("taxId", "เลขประจำตัวผู้เสียภาษี", false, { maxLength: 30 })}
              {input("contactName", "ผู้ติดต่อ", false, { maxLength: 200 })}
              {input("phone", "โทรศัพท์", false, { maxLength: 50 })}
              {input("email", "อีเมล", false, { maxLength: 200, type: "email" })}
              <div className="sm:col-span-2">
                {input("address", "ที่อยู่", false, { maxLength: 500 })}
              </div>
            </>
          )}
          {hasActive && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={!!editing?.isActive}
                onChange={(e) =>
                  setEditing((r) => r && { ...r, isActive: e.target.checked })
                }
                className="accent-[rgb(var(--brand))]"
              />
              ใช้งาน (ยกเลิกเครื่องหมายเพื่อซ่อนจากการเลือกในแบบฟอร์มใหม่)
            </label>
          )}
          {errors._ && (
            <p role="alert" className="text-sm text-danger sm:col-span-2">
              {errors._}
            </p>
          )}
        </div>
      </ConfirmDialog>
    </>
  );
}
