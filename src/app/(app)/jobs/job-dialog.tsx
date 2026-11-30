"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

export interface JobRow {
  id: string;
  name: string;
  location: string;
  customer: string;
  description: string;
  startDate: string;
  endDate: string;
}

/** Open a new job, or edit one (`job` given). */
export function JobDialog({ job, today }: { job?: JobRow; today: string }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState<JobRow | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation((key: string, r: JobRow) =>
    apiFetch<{ id: string; docNo: string }>(
      r.id ? `/api/jobs/${r.id}` : "/api/jobs",
      { method: r.id ? "PUT" : "POST", body: r, idempotencyKey: key },
    ),
  );
  const blank: JobRow = {
    id: "",
    name: "",
    location: "",
    customer: "",
    description: "",
    startDate: today,
    endDate: "",
  };

  async function submit() {
    if (!editing) return;
    const errs: Record<string, string> = {};
    if (!editing.name.trim()) errs.name = "กรุณาระบุชื่องาน";
    if (!editing.startDate) errs.startDate = "กรุณาระบุวันเริ่มงาน";
    if (editing.endDate && editing.endDate < editing.startDate)
      errs.endDate = "วันสิ้นสุดต้องไม่ก่อนวันเริ่มงาน";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    try {
      const r = await save.run(editing);
      toast({
        tone: "success",
        title: editing.id ? "บันทึกการแก้ไขแล้ว" : "เปิดงานใหม่แล้ว",
        message: r?.docNo ?? editing.name,
      });
      setEditing(null);
      if (!editing.id && r) router.push(`/jobs/${r.id}`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError)
        setErrors({ ...err.fieldErrors, _: err.message });
    }
  }

  const set =
    (k: keyof JobRow) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setEditing((r) => r && { ...r, [k]: e.target.value });

  return (
    <>
      {job ? (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => (setErrors({}), setEditing({ ...job }))}
        >
          <Icon name="edit" size={14} /> แก้ไขข้อมูลงาน
        </Button>
      ) : (
        <Button onClick={() => (setErrors({}), setEditing(blank))}>
          <Icon name="plus" size={16} /> เปิดงานใหม่
        </Button>
      )}
      <ConfirmDialog
        open={!!editing}
        size="lg"
        title={editing?.id ? "แก้ไขข้อมูลงาน" : "เปิดงานใหม่"}
        confirmLabel="บันทึก"
        loading={save.loading}
        onConfirm={submit}
        onCancel={() => setEditing(null)}
      >
        <div className="grid gap-3 text-fg sm:grid-cols-2">
          <div className="sm:col-span-2">
            <FormField
              label="ชื่องาน"
              htmlFor="j-name"
              required
              error={errors.name}
            >
              <input
                id="j-name"
                className="input"
                maxLength={300}
                value={editing?.name ?? ""}
                onChange={set("name")}
                placeholder="เช่น ติดตั้งระบบไฟฟ้า อาคาร B"
              />
            </FormField>
          </div>
          <FormField
            label="สถานที่ / หน้างาน"
            htmlFor="j-location"
            error={errors.location}
          >
            <input
              id="j-location"
              className="input"
              maxLength={300}
              value={editing?.location ?? ""}
              onChange={set("location")}
            />
          </FormField>
          <FormField
            label="ลูกค้า / หน่วยงานที่ขอ"
            htmlFor="j-customer"
            error={errors.customer}
          >
            <input
              id="j-customer"
              className="input"
              maxLength={300}
              value={editing?.customer ?? ""}
              onChange={set("customer")}
            />
          </FormField>
          <FormField
            label="วันเริ่มงาน"
            htmlFor="j-start"
            required
            error={errors.startDate}
          >
            <input
              id="j-start"
              type="date"
              className="input"
              value={editing?.startDate ?? ""}
              onChange={set("startDate")}
            />
          </FormField>
          <FormField
            label="วันสิ้นสุดงาน"
            htmlFor="j-end"
            error={errors.endDate}
            hint="เว้นว่างได้ ระบบใส่ให้ตอนปิดงาน"
          >
            <input
              id="j-end"
              type="date"
              className="input"
              min={editing?.startDate}
              value={editing?.endDate ?? ""}
              onChange={set("endDate")}
            />
          </FormField>
          <div className="sm:col-span-2">
            <FormField
              label="รายละเอียด"
              htmlFor="j-desc"
              error={errors.description}
            >
              <textarea
                id="j-desc"
                className="input min-h-[5rem]"
                maxLength={2000}
                value={editing?.description ?? ""}
                onChange={set("description")}
              />
            </FormField>
          </div>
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
