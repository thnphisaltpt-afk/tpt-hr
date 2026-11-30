"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";
import type { Option } from "@/lib/options";

export function StocktakeForm({
  locations,
  today,
}: {
  locations: Option[];
  today: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch<{ id: string; docNo: string; items: unknown[] }>(
      "/api/stocktakes",
      { body, idempotencyKey: key },
    ),
  );

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    try {
      const r = await save.run({
        kind: f.kind,
        countDate: f.countDate,
        locationId: f.locationId || null,
        all: !f.locationId,
        note: f.note,
      });
      if (!r) return;
      toast({
        tone: "success",
        title: "สร้างใบตรวจนับเรียบร้อย",
        message: `${r.docNo} · ${r.items.length} รายการ`,
      });
      router.replace(`/stocktakes/${r.id}`); // the submitted form leaves history, so "back" goes to the list
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "สร้างใบตรวจนับไม่สำเร็จ");
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="card grid gap-4 p-4 sm:p-6 md:grid-cols-2"
    >
      <FormField label="ประเภทการตรวจนับ" htmlFor="kind" required>
        <select id="kind" name="kind" className="input" defaultValue="MATERIAL">
          <option value="MATERIAL">วัสดุ (ปรับยอดสต็อกเมื่ออนุมัติ)</option>
          <option value="EQUIPMENT">อุปกรณ์ (ตรวจว่าพบหรือไม่พบ)</option>
        </select>
      </FormField>
      <FormField label="วันที่ตรวจนับ" htmlFor="countDate" required>
        <input
          id="countDate"
          name="countDate"
          data-backdate
          type="date"
          className="input"
          defaultValue={today}
        />
      </FormField>
      <FormField
        label="สถานที่"
        htmlFor="locationId"
        hint="ไม่เลือก = ตรวจนับทุกรายการ"
      >
        <select
          id="locationId"
          name="locationId"
          className="input"
          defaultValue=""
        >
          <option value="">ทุกสถานที่</option>
          {locations.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>
      </FormField>
      <FormField label="หมายเหตุ" htmlFor="note">
        <input id="note" name="note" className="input" maxLength={1000} />
      </FormField>
      {error && (
        <p
          role="alert"
          className="rounded-md border border-danger/50 bg-danger/10 px-3 py-2 text-sm text-danger md:col-span-2"
        >
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end md:col-span-2">
        <ButtonLink href="/stocktakes" variant="secondary">
          ยกเลิก
        </ButtonLink>
        <Button type="submit" loading={save.loading}>
          สร้างใบตรวจนับ
        </Button>
      </div>
    </form>
  );
}
