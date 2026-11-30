"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Icon } from "@/components/ui/icon";
import { ApiError, apiFetch } from "@/lib/client-api";
import { markLaunch } from "@/lib/launch-gate";

export function LoginForm({ next }: { next: string; brand?: { name: string; logoUrl: string | null } }) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    const form = new FormData(e.currentTarget);
    setLoading(true);
    setError(null);
    try {
      await apiFetch<{ fullName?: string }>("/api/auth/login", { body: { username: form.get("username"), password: form.get("password") } });
      // Full navigation so every server component re-reads the new session cookie — after the short intro,
      // unless the user asked the system for less motion.
      // v1.47: the first page plays the launch intro (once a day / after an update), see LaunchIntro.
      markLaunch();
      window.location.assign(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "เข้าสู่ระบบไม่สำเร็จ");
      setLoading(false);
    }
  }

  return (
    <>
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {error && (
        <div role="alert" className="animate-pop flex gap-2 rounded-md border border-danger/40 bg-danger/[0.06] p-3 text-sm text-danger">
          <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}
      <FormField label="ชื่อผู้ใช้" htmlFor="username" required>
        <div className="relative">
          <Icon name="user" size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input id="username" name="username" className="input h-11 pl-10" autoComplete="username" required autoFocus />
        </div>
      </FormField>
      <FormField label="รหัสผ่าน" htmlFor="password" required>
        <div className="relative">
          <Icon name="lock" size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            className="input h-11 pl-10 pr-20"
            autoComplete="current-password"
            required
            onKeyUp={(e) => setCapsLock(e.getModifierState("CapsLock"))}
            onBlur={() => setCapsLock(false)}
          />
          <button
            type="button"
            // Keep focus in the password field so Enter still submits the form after toggling.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setShowPassword((v) => !v)}
            className="absolute inset-y-1 right-1 flex items-center gap-1 rounded px-2.5 text-xs font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg"
            aria-pressed={showPassword}
          >
            <Icon name={showPassword ? "eyeOff" : "eye"} size={15} />
            {showPassword ? "ซ่อน" : "แสดง"}
          </button>
        </div>
        {capsLock && (
          <p role="status" className="mt-1.5 flex items-center gap-1 text-xs text-warning">
            <Icon name="alert" size={13} />
            Caps Lock เปิดอยู่ — รหัสผ่านแยกตัวพิมพ์เล็ก/ใหญ่
          </p>
        )}
      </FormField>
      <Button type="submit" className="btn-shine h-11 w-full text-[15px]" loading={loading}>
        เข้าสู่ระบบ
        {!loading && <Icon name="arrowRight" size={17} />}
      </Button>
      <p className="flex items-center justify-center gap-1.5 border-t border-line pt-4 text-center text-xs text-muted">
        <Icon name="info" size={13} />
        ลืมรหัสผ่าน? ติดต่อผู้ดูแลระบบเพื่อตั้งรหัสผ่านใหม่
      </p>
    </form>
    </>
  );
}
