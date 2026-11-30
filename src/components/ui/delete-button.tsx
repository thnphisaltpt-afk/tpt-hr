"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";
import { Button } from "./button";
import { ConfirmDialog } from "./confirm-dialog";
import { FormField } from "./form-field";
import { Icon } from "./icon";
import { useToast } from "./toast";

/**
 * DELETE <endpoint> after confirmation. Records with history are usually retired/deactivated by the
 * server instead; the response `{ deleted: boolean }` decides which toast is shown.
 */
export function DeleteButton({
  endpoint,
  name,
  description,
  reason,
  redirectTo,
  label = "ลบ",
  size = "sm",
  variant = "ghost",
}: {
  endpoint: string;
  name: string;
  description?: string;
  /** Ask for a reason (sent as { reason }). */
  reason?: boolean;
  redirectTo?: string;
  label?: string;
  size?: "sm" | "md";
  variant?: "ghost" | "danger" | "secondary";
}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const del = useMutation((key: string) => apiFetch<{ deleted?: boolean }>(endpoint, { method: "DELETE", body: reason ? { reason: text } : {}, idempotencyKey: key }));

  async function confirm() {
    if (reason && !text.trim()) return setError("กรุณาระบุเหตุผล");
    try {
      const r = await del.run();
      toast(r?.deleted === false ? { tone: "info", title: "เปลี่ยนเป็นเลิกใช้งานแทนการลบ", message: `${name} มีประวัติอ้างอิง จึงเก็บไว้แต่ซ่อนจากการเลือกใหม่` } : { tone: "success", title: "ลบแล้ว", message: name });
      setOpen(false);
      if (redirectTo) router.replace(redirectTo);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "ลบไม่สำเร็จ");
    }
  }

  return (
    <>
      <Button size={size} variant={variant} className={variant === "ghost" ? "text-danger hover:bg-danger/5 hover:text-danger" : undefined} onClick={() => (setText(""), setError(null), setOpen(true))}>
        <Icon name="trash" size={14} />
        {label}
      </Button>
      <ConfirmDialog
        open={open}
        danger
        title={`ลบ ${name}`}
        description={description ?? "ถ้ารายการนี้เคยถูกใช้ในเอกสาร ระบบจะเปลี่ยนเป็นเลิกใช้งานแทน เพื่อไม่ให้ประวัติหาย"}
        confirmLabel="ยืนยันการลบ"
        loading={del.loading}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      >
        {reason && (
          <FormField label="เหตุผล" htmlFor="del-reason" required>
            <input id="del-reason" className="input" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
          </FormField>
        )}
        {error && (
          <p role="alert" className="mt-2 flex items-start gap-1.5 rounded-md border border-danger/30 bg-danger/[0.05] px-3 py-2 text-sm text-danger">
            <Icon name="alert" size={15} className="mt-0.5 shrink-0" />
            {error}
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
