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
import { fmtDateTime } from "@/lib/format";
import type { Option } from "@/lib/options";

interface User {
  id: string;
  username: string;
  fullName: string;
  email: string;
  departmentId: string;
  departmentName: string;
  roleCodes: string[];
  roleNames: string[];
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}
type Draft = Pick<
  User,
  | "id"
  | "username"
  | "fullName"
  | "email"
  | "departmentId"
  | "roleCodes"
  | "isActive"
>;

export function UserManager({
  users,
  roles,
  departments,
  selfId,
}: {
  users: User[];
  roles: Option[];
  departments: Option[];
  selfId: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [resetFor, setResetFor] = useState<User | null>(null);
  const [issued, setIssued] = useState<{
    username: string;
    password: string;
  } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation((key: string, d: Draft) =>
    apiFetch<{ tempPassword?: string; username?: string }>(
      d.id ? `/api/users/${d.id}` : "/api/users",
      { method: d.id ? "PUT" : "POST", body: d, idempotencyKey: key },
    ),
  );
  const reset = useMutation((key: string, id: string) =>
    apiFetch<{ tempPassword: string }>(`/api/users/${id}`, {
      body: {},
      idempotencyKey: key,
    }),
  );

  async function submit() {
    if (!draft) return;
    const errs: Record<string, string> = {};
    if (!draft.id && !draft.username.trim()) errs.username = "กรุณาระบุชื่อผู้ใช้";
    if (!draft.fullName.trim()) errs.fullName = "กรุณาระบุชื่อ-นามสกุล";
    if (draft.roleCodes.length === 0) errs.roleCodes = "เลือกอย่างน้อย 1 บทบาท";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    try {
      const r = await save.run({
        ...draft,
        departmentId: draft.departmentId || "",
      });
      if (!draft.id && r?.tempPassword)
        setIssued({ username: draft.username, password: r.tempPassword });
      else toast({ tone: "success", title: "บันทึกข้อมูลผู้ใช้แล้ว" });
      setDraft(null);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError)
        setErrors(
          err.code === "DUPLICATE"
            ? { username: "ชื่อผู้ใช้นี้มีอยู่แล้ว" }
            : { ...err.fieldErrors, _: err.message },
        );
    }
  }

  async function doReset() {
    if (!resetFor) return;
    try {
      const r = await reset.run(resetFor.id);
      if (r)
        setIssued({ username: resetFor.username, password: r.tempPassword });
      setResetFor(null);
      router.refresh();
    } catch (err) {
      toast({
        tone: "error",
        title: "ออกรหัสผ่านไม่สำเร็จ",
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  const toggleRole = (code: string) =>
    setDraft(
      (d) =>
        d && {
          ...d,
          roleCodes: d.roleCodes.includes(code)
            ? d.roleCodes.filter((c) => c !== code)
            : [...d.roleCodes, code],
        },
    );

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button
          size="sm"
          onClick={() => {
            setErrors({});
            setDraft({
              id: "",
              username: "",
              fullName: "",
              email: "",
              departmentId: "",
              roleCodes: ["EMPLOYEE"],
              isActive: true,
            });
          }}
        >
          <Icon name="plus" size={14} /> เพิ่มผู้ใช้
        </Button>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-surface text-xs text-muted">
            <tr>
              <th className="px-3 py-2 text-left font-medium">ชื่อผู้ใช้</th>
              <th className="px-3 py-2 text-left font-medium">ชื่อ-นามสกุล</th>
              <th className="hidden px-3 py-2 text-left font-medium md:table-cell">
                แผนก
              </th>
              <th className="px-3 py-2 text-left font-medium">บทบาท</th>
              <th className="hidden px-3 py-2 text-left font-medium lg:table-cell">
                เข้าสู่ระบบล่าสุด
              </th>
              <th className="px-3 py-2 text-left font-medium">สถานะ</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr
                key={u.id}
                className={`border-b border-line/60 last:border-0 ${u.isActive ? "" : "opacity-60"}`}
              >
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                  {u.username}
                </td>
                <td className="px-3 py-2">
                  {u.fullName}
                  {u.id === selfId && (
                    <span className="ml-1 text-xs text-muted">(คุณ)</span>
                  )}
                </td>
                <td className="hidden px-3 py-2 md:table-cell">
                  {u.departmentName || "-"}
                </td>
                <td className="px-3 py-2 text-xs">{u.roleNames.join(", ")}</td>
                <td className="hidden whitespace-nowrap px-3 py-2 text-xs text-muted lg:table-cell">
                  {u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "ยังไม่เคย"}
                </td>
                <td className="px-3 py-2">
                  <span className="flex flex-wrap gap-1">
                    {u.isActive ? (
                      <Badge tone="success">ใช้งาน</Badge>
                    ) : (
                      <Badge>ปิดใช้งาน</Badge>
                    )}
                    {u.mustChangePassword && (
                      <Badge tone="warning">รหัสชั่วคราว</Badge>
                    )}
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setErrors({});
                      setDraft({
                        id: u.id,
                        username: u.username,
                        fullName: u.fullName,
                        email: u.email,
                        departmentId: u.departmentId,
                        roleCodes: u.roleCodes,
                        isActive: u.isActive,
                      });
                    }}
                  >
                    แก้ไข
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setResetFor(u)}
                  >
                    รีเซ็ตรหัสผ่าน
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={!!draft}
        title={draft?.id ? `แก้ไขผู้ใช้ ${draft.username}` : "เพิ่มผู้ใช้"}
        confirmLabel="บันทึก"
        loading={save.loading}
        onConfirm={submit}
        onCancel={() => setDraft(null)}
      >
        {draft && (
          <div className="grid gap-3 text-fg sm:grid-cols-2">
            {!draft.id && (
              <FormField
                label="ชื่อผู้ใช้"
                htmlFor="u-username"
                required
                error={errors.username}
                hint="a-z, 0-9, . _ - · เปลี่ยนภายหลังไม่ได้"
              >
                <input
                  id="u-username"
                  className="input font-mono"
                  value={draft.username}
                  maxLength={50}
                  onChange={(e) =>
                    setDraft({ ...draft, username: e.target.value.trim() })
                  }
                />
              </FormField>
            )}
            <FormField
              label="ชื่อ-นามสกุล"
              htmlFor="u-name"
              required
              error={errors.fullName}
            >
              <input
                id="u-name"
                className="input"
                value={draft.fullName}
                maxLength={200}
                onChange={(e) =>
                  setDraft({ ...draft, fullName: e.target.value })
                }
              />
            </FormField>
            <FormField label="อีเมล" htmlFor="u-email" error={errors.email}>
              <input
                id="u-email"
                type="email"
                className="input"
                value={draft.email}
                maxLength={200}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
              />
            </FormField>
            <FormField label="แผนก" htmlFor="u-dept">
              <select
                id="u-dept"
                className="input"
                value={draft.departmentId}
                onChange={(e) =>
                  setDraft({ ...draft, departmentId: e.target.value })
                }
              >
                <option value="">ไม่ระบุ</option>
                {departments.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </FormField>
            <fieldset className="sm:col-span-2">
              <legend className="mb-1 text-sm font-medium">
                บทบาท<span className="ml-0.5 text-danger">*</span>
              </legend>
              <div className="grid grid-cols-2 gap-1">
                {roles.map((r) => (
                  <label
                    key={r.value}
                    className="flex items-center gap-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={draft.roleCodes.includes(r.value)}
                      onChange={() => toggleRole(r.value)}
                      className="accent-[rgb(var(--brand))]"
                    />
                    {r.label}
                  </label>
                ))}
              </div>
              {errors.roleCodes && (
                <p className="mt-1 text-xs text-danger">{errors.roleCodes}</p>
              )}
            </fieldset>
            {draft.id && (
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  checked={draft.isActive}
                  disabled={draft.id === selfId}
                  onChange={(e) =>
                    setDraft({ ...draft, isActive: e.target.checked })
                  }
                  className="accent-[rgb(var(--brand))]"
                />
                ใช้งาน{" "}
                {draft.id === selfId
                  ? "(ปิดบัญชีตนเองไม่ได้)"
                  : "(ปิดแล้วผู้ใช้จะถูกออกจากระบบทันที)"}
              </label>
            )}
            {!draft.id && (
              <p className="text-xs text-muted sm:col-span-2">
                ระบบจะสร้างรหัสผ่านชั่วคราวให้ ผู้ใช้ต้องเปลี่ยนเมื่อเข้าสู่ระบบครั้งแรก
              </p>
            )}
            {errors._ && (
              <p role="alert" className="text-sm text-danger sm:col-span-2">
                {errors._}
              </p>
            )}
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={!!resetFor}
        title={`รีเซ็ตรหัสผ่านของ ${resetFor?.fullName ?? ""}`}
        confirmLabel="ออกรหัสผ่านชั่วคราว"
        danger
        loading={reset.loading}
        onConfirm={doReset}
        onCancel={() => setResetFor(null)}
      >
        ระบบจะสร้างรหัสผ่านชั่วคราวใหม่ ผู้ใช้จะถูกออกจากระบบทุกเครื่อง
        และต้องตั้งรหัสผ่านใหม่เมื่อเข้าสู่ระบบ
      </ConfirmDialog>

      <ConfirmDialog
        open={!!issued}
        title="รหัสผ่านชั่วคราว"
        confirmLabel="ปิด"
        cancelLabel="คัดลอก"
        onConfirm={() => setIssued(null)}
        onCancel={() =>
          issued && navigator.clipboard?.writeText(issued.password)
        }
      >
        {issued && (
          <div className="space-y-2 text-fg">
            <p>
              ชื่อผู้ใช้: <span className="font-mono">{issued.username}</span>
            </p>
            <p className="rounded-md border border-brand/50 bg-brand/10 px-3 py-2 text-center font-mono text-lg tracking-wider text-brand">
              {issued.password}
            </p>
            <p className="text-xs text-muted">
              แสดงครั้งเดียวเท่านั้น ระบบไม่ได้เก็บรหัสนี้ไว้ กรุณาส่งให้ผู้ใช้ทางช่องทางที่ปลอดภัย
            </p>
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
