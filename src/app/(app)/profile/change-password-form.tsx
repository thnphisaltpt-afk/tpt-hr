"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

export function ChangePasswordForm() {
  const toast = useToast();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation(
    (key: string, body: { currentPassword: string; newPassword: string }) =>
      apiFetch("/api/auth/password", { body, idempotencyKey: key }),
  );

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const currentPassword = String(f.get("currentPassword") ?? "");
    const newPassword = String(f.get("newPassword") ?? "");
    const confirm = String(f.get("confirmPassword") ?? "");
    const errs: Record<string, string> = {};
    if (!currentPassword) errs.currentPassword = "กรุณากรอกรหัสผ่านปัจจุบัน";
    if (!newPassword) errs.newPassword = "กรุณากรอกรหัสผ่านใหม่";
    if (newPassword !== confirm)
      errs.confirmPassword = "รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    try {
      await save.run({ currentPassword, newPassword });
      form.reset();
      toast({
        tone: "success",
        title: "เปลี่ยนรหัสผ่านเรียบร้อย",
        message: "อุปกรณ์อื่นที่เคยเข้าสู่ระบบไว้จะถูกออกจากระบบ",
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors);
        toast({
          tone: "error",
          title: "เปลี่ยนรหัสผ่านไม่สำเร็จ",
          message: err.message,
        });
      }
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="grid max-w-md grid-cols-1 gap-4"
    >
      <FormField
        label="รหัสผ่านปัจจุบัน"
        htmlFor="currentPassword"
        required
        error={errors.currentPassword}
      >
        <input
          id="currentPassword"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          className="input"
        />
      </FormField>
      <FormField
        label="รหัสผ่านใหม่"
        htmlFor="newPassword"
        required
        error={errors.newPassword}
        hint="อย่างน้อย 8 ตัวอักษร มีทั้งตัวอักษรและตัวเลข"
      >
        <input
          id="newPassword"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          className="input"
        />
      </FormField>
      <FormField
        label="ยืนยันรหัสผ่านใหม่"
        htmlFor="confirmPassword"
        required
        error={errors.confirmPassword}
      >
        <input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          className="input"
        />
      </FormField>
      <div>
        <Button type="submit" loading={save.loading}>
          เปลี่ยนรหัสผ่าน
        </Button>
      </div>
    </form>
  );
}
