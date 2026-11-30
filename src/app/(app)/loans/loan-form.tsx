"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

export interface EquipmentChoice {
  id: string;
  code: string;
  name: string;
  category: string;
}

/** Request form for a loan; also used to edit a draft/pending request. */
export function LoanForm({
  available,
  initial,
  minDue,
}: {
  available: EquipmentChoice[];
  initial?: {
    id: string;
    purpose: string;
    dueAt: string;
    note: string;
    equipmentIds: string[];
    status: string;
  };
  minDue: string;
}) {
  const editing = !!initial;
  const router = useRouter();
  const toast = useToast();
  const [selected, setSelected] = useState<string[]>(
    initial?.equipmentIds ?? [],
  );
  const [filter, setFilter] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<string[]>([]);
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f
      ? available.filter((e) =>
          `${e.code} ${e.name} ${e.category}`.toLowerCase().includes(f),
        )
      : available;
  }, [available, filter]);
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch<{ id: string; docNo?: string }>(
      editing ? `/api/loans/${initial!.id}` : "/api/loans",
      { method: editing ? "PUT" : "POST", body, idempotencyKey: key },
    ),
  );

  const toggle = (id: string) =>
    setSelected((s) =>
      s.includes(id) ? s.filter((x) => x !== id) : [...s, id],
    );

  async function submit(form: HTMLFormElement, submitForApproval: boolean) {
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const client: Record<string, string> = {};
    if (!f.purpose?.trim()) client.purpose = "กรุณาระบุวัตถุประสงค์";
    if (!f.dueAt) client.dueAt = "กรุณาระบุกำหนดคืน";
    else if (new Date(f.dueAt) <= new Date())
      client.dueAt = "กำหนดคืนต้องเป็นเวลาในอนาคต";
    if (selected.length === 0)
      client.equipmentIds = "กรุณาเลือกอุปกรณ์อย่างน้อย 1 รายการ";
    setErrors(client);
    setProblems([]);
    if (Object.keys(client).length) return;
    try {
      // datetime-local has no zone; the browser's local time is the user's (company) time.
      const r = await save.run({
        purpose: f.purpose,
        note: f.note,
        dueAt: new Date(f.dueAt).toISOString(),
        equipmentIds: selected,
        submit: submitForApproval,
      });
      if (!r) return;
      toast({
        tone: "success",
        title: submitForApproval ? "ส่งขออนุมัติเรียบร้อย" : "บันทึกร่างเรียบร้อย",
        message: r.docNo,
      });
      router.replace(`/loans/${r.id}`); // the submitted form leaves history, so "back" goes to the list
      router.refresh();
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setErrors(err.fieldErrors);
      if (Array.isArray(err.details) && typeof err.details[0] === "string")
        setProblems(err.details as string[]);
      toast({ tone: "error", title: "บันทึกไม่สำเร็จ", message: err.message });
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(e.currentTarget, true);
      }}
      className="card space-y-6 p-4 sm:p-6"
    >
      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-3 text-base font-semibold">1. ข้อมูลการยืม</legend>
        <FormField
          label="วัตถุประสงค์"
          htmlFor="purpose"
          required
          error={errors.purpose}
        >
          <input
            id="purpose"
            name="purpose"
            className="input"
            defaultValue={initial?.purpose}
            maxLength={500}
            placeholder="เช่น งานติดตั้งที่หน้างานลูกค้า"
          />
        </FormField>
        <FormField
          label="กำหนดคืน"
          htmlFor="dueAt"
          required
          error={errors.dueAt}
        >
          <input
            id="dueAt"
            name="dueAt"
            type="datetime-local"
            className="input"
            min={minDue}
            defaultValue={initial?.dueAt}
          />
        </FormField>
        <FormField label="หมายเหตุ" htmlFor="note" className="md:col-span-2">
          <input
            id="note"
            name="note"
            className="input"
            defaultValue={initial?.note}
            maxLength={1000}
          />
        </FormField>
      </fieldset>

      <fieldset>
        <legend className="mb-3 text-base font-semibold">
          2. เลือกอุปกรณ์<span className="ml-0.5 text-danger">*</span>{" "}
          <span className="text-sm font-normal text-muted">
            (เลือกแล้ว {selected.length} รายการ)
          </span>
        </legend>
        {errors.equipmentIds && (
          <p role="alert" className="mb-2 text-sm text-danger">
            {errors.equipmentIds}
          </p>
        )}
        {problems.length > 0 && (
          <ul
            role="alert"
            className="mb-3 list-inside list-disc rounded-md border border-danger/50 bg-danger/10 p-3 text-sm text-danger"
          >
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <input
          className="input mb-2 max-w-sm"
          placeholder="ค้นหารหัส ชื่อ หรือประเภท…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="ค้นหาอุปกรณ์"
        />
        {available.length === 0 ? (
          <p className="text-sm text-muted">ไม่มีอุปกรณ์ที่พร้อมให้ยืมในขณะนี้</p>
        ) : (
          <ul className="max-h-80 divide-y divide-line/60 overflow-y-auto rounded-md border border-line">
            {shown.map((e) => (
              <li key={e.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface">
                  <input
                    type="checkbox"
                    checked={selected.includes(e.id)}
                    onChange={() => toggle(e.id)}
                    aria-label={`${e.code} ${e.name}`}
                    className="h-4 w-4 accent-[rgb(var(--brand))]"
                  />
                  <span className="font-mono text-sm text-brand">{e.code}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {e.name}
                  </span>
                  <span className="hidden text-xs text-muted sm:inline">
                    {e.category}
                  </span>
                </label>
              </li>
            ))}
            {shown.length === 0 && (
              <li className="px-3 py-4 text-center text-sm text-muted">
                ไม่พบอุปกรณ์ที่ค้นหา
              </li>
            )}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted">
          แสดงเฉพาะอุปกรณ์ที่ “พร้อมใช้งาน” และยังไม่ถูกจองในใบยืมอื่น
        </p>
      </fieldset>

      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <ButtonLink
          href={editing ? `/loans/${initial!.id}` : "/loans"}
          variant="secondary"
        >
          ยกเลิก
        </ButtonLink>
        {(!editing || initial!.status === "DRAFT") && (
          <Button
            variant="secondary"
            loading={save.loading}
            onClick={(e) => submit(e.currentTarget.form!, false)}
          >
            บันทึกร่าง
          </Button>
        )}
        <Button type="submit" loading={save.loading}>
          {editing && initial!.status === "PENDING_APPROVAL"
            ? "บันทึกการแก้ไข"
            : "ส่งขออนุมัติ"}
        </Button>
      </div>
    </form>
  );
}
