"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ActionMenu, type MenuItem } from "@/components/ui/action-dialog";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";
import { fmtMoney } from "@/lib/format";
import type { Option } from "@/lib/options";
import { COST_TYPE, MAINTENANCE_STATUS } from "@/lib/status-labels";

/** Button wording per target status. */
const ACTION_LABEL: Record<string, string> = {
  INSPECTING: "รับเรื่อง / ตรวจสอบ",
  PENDING_APPROVAL: "ส่งขออนุมัติ",
  IN_PROGRESS: "เริ่มซ่อม",
  WAITING_PARTS: "รออะไหล่",
  COMPLETED: "ปิดงาน: ซ่อมเสร็จ",
  UNREPAIRABLE: "ปิดงาน: ซ่อมไม่ได้",
  CANCELLED: "ยกเลิกงานซ่อม",
};

/** The forward step offered as the primary button, in order of preference. */
const PRIMARY_ORDER = [
  "COMPLETED",
  "IN_PROGRESS",
  "INSPECTING",
  "PENDING_APPROVAL",
];

export function StatusActions({
  id,
  status,
  transitions,
  hasDetail,
}: {
  id: string;
  status: string;
  transitions: string[];
  hasDetail: boolean;
}) {
  const [note, setNote] = useState("");
  const [after, setAfter] = useState("AVAILABLE");

  if (transitions.length === 0) return null;
  const primary = PRIMARY_ORDER.find((t) => transitions.includes(t));

  const items: MenuItem[] = transitions.map((to) => {
    const closing = to === "COMPLETED" || to === "UNREPAIRABLE";
    const needsNote =
      to === "CANCELLED" ||
      to === "UNREPAIRABLE" ||
      (to === "COMPLETED" && !hasDetail);
    return {
      kind: "action",
      primary: to === primary,
      spec: {
        label: ACTION_LABEL[to] ?? to,
        endpoint: `/api/maintenance/${id}/transition`,
        danger: to === "CANCELLED",
        description: `เปลี่ยนจาก “${MAINTENANCE_STATUS[status]?.label}” เป็น “${MAINTENANCE_STATUS[to]?.label}”`,
        onOpen: () => {
          setNote("");
          setAfter(to === "UNREPAIRABLE" ? "UNAVAILABLE" : "AVAILABLE");
        },
        body: () => {
          if (needsNote && !note.trim())
            return to === "COMPLETED"
              ? "กรุณาสรุปรายละเอียดการซ่อม"
              : "กรุณาระบุเหตุผล";
          return {
            to,
            note: note || undefined,
            ...(closing ? { equipmentStatusAfter: after } : {}),
          };
        },
        onSuccess: (r) => ({
          title: `เปลี่ยนสถานะเป็น “${MAINTENANCE_STATUS[to].label}” แล้ว`,
          message:
            (r as { equipmentNote?: string | null } | null)?.equipmentNote ??
            undefined,
        }),
        children: (
          <>
            {closing && (
              <FormField
                label="สถานะอุปกรณ์หลังปิดงาน"
                htmlFor={`after-${to}`}
                required
                hint="ถ้ายังมีงานซ่อมอื่นของอุปกรณ์นี้เปิดอยู่ อุปกรณ์จะคงสถานะ “อยู่ระหว่างซ่อม”"
              >
                <select
                  id={`after-${to}`}
                  className="input"
                  value={after}
                  onChange={(e) => setAfter(e.target.value)}
                >
                  {to === "COMPLETED" ? (
                    <>
                      <option value="AVAILABLE">พร้อมใช้งาน</option>
                      <option value="IN_USE">ใช้งานประจำ</option>
                      <option value="UNAVAILABLE">
                        ไม่พร้อมใช้งาน (ต้องตรวจเพิ่ม)
                      </option>
                    </>
                  ) : (
                    <>
                      <option value="UNAVAILABLE">ไม่พร้อมใช้งาน</option>
                      <option value="RETIRED">เลิกใช้งาน</option>
                    </>
                  )}
                </select>
              </FormField>
            )}
            <FormField
              label={
                to === "COMPLETED"
                  ? "สรุปการซ่อม / หมายเหตุ"
                  : needsNote
                    ? "เหตุผล"
                    : "หมายเหตุ (ถ้ามี)"
              }
              htmlFor={`note-${to}`}
              required={needsNote}
            >
              <textarea
                id={`note-${to}`}
                rows={2}
                className="input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1000}
              />
            </FormField>
          </>
        ),
      },
    };
  });

  return <ActionMenu items={items} />;
}

export function WorkForm({
  id,
  editable,
  technicians,
  jobs,
  job,
  values,
}: {
  id: string;
  editable: boolean;
  technicians: Option[];
  jobs: Option[];
  job: { id: string; label: string } | null;
  values: {
    technicianId: string;
    repairDetail: string;
    partsUsed: string;
    vendorName: string;
    note: string;
    jobId: string;
  };
}) {
  const router = useRouter();
  const toast = useToast();
  const save = useMutation((key: string, body: Record<string, string>) =>
    apiFetch(`/api/maintenance/${id}`, {
      method: "PATCH",
      body,
      idempotencyKey: key,
    }),
  );

  if (!editable) {
    return (
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">รายละเอียดการซ่อม</dt>
          <dd className="whitespace-pre-line">{values.repairDetail || "-"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">อะไหล่ที่ใช้</dt>
          <dd className="whitespace-pre-line">{values.partsUsed || "-"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">ผู้ให้บริการภายนอก</dt>
          <dd>{values.vendorName || "-"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">งาน</dt>
          <dd>{job?.label ?? "-"}</dd>
        </div>
      </dl>
    );
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await save.run(
        Object.fromEntries(new FormData(e.currentTarget)) as Record<
          string,
          string
        >,
      );
      toast({ tone: "success", title: "บันทึกการดำเนินการซ่อมแล้ว" });
      router.refresh();
    } catch (err) {
      toast({
        tone: "error",
        title: "บันทึกไม่สำเร็จ",
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4 md:grid-cols-2">
      <FormField label="ผู้รับผิดชอบงานซ่อม" htmlFor="technicianId">
        <select
          id="technicianId"
          name="technicianId"
          className="input"
          defaultValue={values.technicianId}
        >
          <option value="">ยังไม่ระบุ</option>
          {technicians.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </FormField>
      <FormField
        label="งาน (ถ้าซ่อมเพื่องานใดงานหนึ่ง)"
        htmlFor="jobId"
        hint="ค่าซ่อมของใบนี้จะนับรวมในสรุปงานนั้น"
        className="md:col-span-2"
      >
        <select
          id="jobId"
          name="jobId"
          className="input"
          defaultValue={values.jobId}
        >
          <option value="">- ไม่ระบุงาน -</option>
          {job && !jobs.some((j) => j.value === job.id) && (
            <option value={job.id}>{job.label}</option>
          )}
          {jobs.map((j) => (
            <option key={j.value} value={j.value}>
              {j.label}
            </option>
          ))}
        </select>
      </FormField>
      <FormField label="ผู้ให้บริการภายนอก (ถ้ามี)" htmlFor="vendorName">
        <input
          id="vendorName"
          name="vendorName"
          className="input"
          defaultValue={values.vendorName}
          maxLength={200}
        />
      </FormField>
      <FormField
        label="รายละเอียดการซ่อม"
        htmlFor="repairDetail"
        hint="จำเป็นก่อนปิดงานซ่อมเสร็จ"
      >
        <textarea
          id="repairDetail"
          name="repairDetail"
          rows={3}
          className="input"
          defaultValue={values.repairDetail}
          maxLength={4000}
        />
      </FormField>
      <FormField label="อะไหล่ที่ใช้" htmlFor="partsUsed">
        <textarea
          id="partsUsed"
          name="partsUsed"
          rows={3}
          className="input"
          defaultValue={values.partsUsed}
          maxLength={2000}
        />
      </FormField>
      <input type="hidden" name="note" value={values.note} />
      <div className="md:col-span-2">
        <Button type="submit" variant="secondary" loading={save.loading}>
          บันทึกการดำเนินการ
        </Button>
      </div>
    </form>
  );
}

interface CostLine {
  id: string;
  type: string;
  description: string;
  quantity: string;
  unitCost: string;
  amount: string;
  /** Set when the part was taken from stock. */
  material: { id: string; code: string } | null;
}
interface StockOption {
  id: string;
  label: string;
  unit: string;
  onHand: string;
  price: string;
}

export function CostEditor({
  id,
  lines,
  editable,
  closed,
  canUseStock,
  materials,
}: {
  id: string;
  lines: CostLine[];
  editable: boolean;
  closed: boolean;
  canUseStock: boolean;
  materials: StockOption[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [toDelete, setToDelete] = useState<CostLine | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [type, setType] = useState("LABOR");
  const [fromStock, setFromStock] = useState(false);
  const [materialId, setMaterialId] = useState("");
  const picked = materials.find((x) => x.id === materialId);
  const stockMode = canUseStock && type === "PARTS" && fromStock;
  const add = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch(`/api/maintenance/${id}/costs`, { body, idempotencyKey: key }),
  );
  const del = useMutation((key: string, costId: string) =>
    apiFetch(`/api/maintenance/${id}/costs/${costId}`, {
      method: "DELETE",
      idempotencyKey: key,
    }),
  );

  async function onAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    if (stockMode) {
      if (!materialId) {
        toast({ tone: "error", title: "กรุณาเลือกวัสดุจากคลัง" });
        return;
      }
      f.materialId = materialId;
      f.unitCost = picked?.price ?? "0";
    } else if (!f.description?.trim() || f.unitCost === "") {
      toast({ tone: "error", title: "กรุณากรอกรายการและราคา" });
      return;
    }
    try {
      await add.run(f);
      toast({
        tone: "success",
        title: stockMode ? "เบิกอะไหล่จากคลังแล้ว (ตัดสต็อกแล้ว)" : "เพิ่มค่าใช้จ่ายแล้ว",
      });
      setFormKey((k) => k + 1);
      setMaterialId("");
      router.refresh();
    } catch (err) {
      toast({
        tone: "error",
        title: "เพิ่มค่าใช้จ่ายไม่สำเร็จ",
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function onDelete() {
    if (!toDelete) return;
    try {
      await del.run(toDelete.id);
      setToDelete(null);
      toast({ tone: "success", title: "ลบรายการค่าใช้จ่ายแล้ว" });
      router.refresh();
    } catch (err) {
      toast({
        tone: "error",
        title: "ลบไม่สำเร็จ",
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  return (
    <div className="space-y-3">
      {lines.length === 0 ? (
        <p className="text-sm text-muted">ยังไม่มีรายการค่าใช้จ่าย</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-line">
          <table className="w-full text-sm">
            <thead className="bg-surface text-xs text-muted">
              <tr>
                <th className="px-3 py-2 text-left font-medium">ประเภท</th>
                <th className="px-3 py-2 text-left font-medium">รายการ</th>
                <th className="px-3 py-2 text-right font-medium">จำนวน</th>
                <th className="px-3 py-2 text-right font-medium">ราคา/หน่วย</th>
                <th className="px-3 py-2 text-right font-medium">รวม</th>
                {editable && <th className="w-10" />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id} className="border-t border-line/60">
                  <td className="whitespace-nowrap px-3 py-2">
                    {COST_TYPE[l.type]}
                  </td>
                  <td className="px-3 py-2">
                    {l.description}
                    {l.material && (
                      <a
                        href={`/materials/${l.material.id}`}
                        className="ml-2 inline-block rounded bg-brand-soft px-1.5 text-[11px] font-medium text-brand-ink hover:underline"
                      >
                        เบิกจากคลัง
                      </a>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {Number(l.quantity).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {fmtMoney(l.unitCost)}
                  </td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums">
                    {fmtMoney(l.amount)}
                  </td>
                  {editable && (
                    <td className="px-2 text-right">
                      <button
                        onClick={() => setToDelete(l)}
                        className="rounded p-1 text-muted hover:text-danger"
                        aria-label={`ลบ ${l.description}`}
                      >
                        <Icon name="close" size={14} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editable && (
        <form
          key={formKey}
          onSubmit={onAdd}
          className="grid gap-2 rounded-md border border-dashed border-line p-3 sm:grid-cols-[9rem_1fr_6rem_8rem_auto]"
        >
          {closed && (
            <p className="text-xs text-warning sm:col-span-5">
              งานนี้ปิดแล้ว —
              การแก้ไขค่าใช้จ่ายจะปรับยอดในรายงานประจำเดือนและถูกบันทึกในประวัติ
            </p>
          )}
          {canUseStock && type === "PARTS" && (
            <div className="flex flex-wrap gap-4 text-sm sm:col-span-5">
              <label className="flex items-center gap-1.5">
                <input
                  type="radio"
                  name="partSource"
                  checked={!fromStock}
                  onChange={() => setFromStock(false)}
                />{" "}
                ซื้อจากภายนอก (พิมพ์รายการและราคาเอง)
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="radio"
                  name="partSource"
                  checked={fromStock}
                  onChange={() => setFromStock(true)}
                />{" "}
                เบิกจากคลัง (ตัดสต็อกทันที)
              </label>
            </div>
          )}
          <select
            name="type"
            className="input"
            aria-label="ประเภทค่าใช้จ่าย"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            {Object.entries(COST_TYPE).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          {stockMode ? (
            <select
              className="input"
              aria-label="วัสดุจากคลัง"
              value={materialId}
              onChange={(e) => setMaterialId(e.target.value)}
            >
              <option value="">- เลือกวัสดุจากคลัง -</option>
              {materials.map((x) => (
                <option
                  key={x.id}
                  value={x.id}
                  disabled={Number(x.onHand) <= 0}
                >
                  {x.label} · คงเหลือ {Number(x.onHand).toLocaleString()}{" "}
                  {x.unit}
                </option>
              ))}
            </select>
          ) : (
            <input
              name="description"
              className="input"
              placeholder="รายการ เช่น ค่าแรงช่าง, ลูกปืน 6204"
              aria-label="รายการ"
              maxLength={300}
            />
          )}
          <input
            name="quantity"
            type="number"
            min="0.001"
            step="any"
            defaultValue="1"
            className="input"
            aria-label="จำนวน"
          />
          {stockMode ? (
            <input
              className="input bg-surface"
              readOnly
              value={
                picked
                  ? `${fmtMoney(picked.price)} / ${picked.unit}`
                  : "ราคาคลัง"
              }
              aria-label="ราคาจากคลัง"
              title="ใช้ราคาวัสดุในคลัง"
            />
          ) : (
            <input
              name="unitCost"
              type="number"
              min="0"
              step="0.01"
              className="input"
              placeholder="ราคา/หน่วย"
              aria-label="ราคาต่อหน่วย"
            />
          )}
          <Button
            type="submit"
            size="md"
            variant="secondary"
            loading={add.loading}
          >
            <Icon name="plus" size={14} /> เพิ่ม
          </Button>
        </form>
      )}
      <ConfirmDialog
        open={!!toDelete}
        title="ลบรายการค่าใช้จ่าย"
        danger
        confirmLabel="ลบรายการ"
        loading={del.loading}
        onConfirm={onDelete}
        onCancel={() => setToDelete(null)}
      >
        ต้องการลบ “{toDelete?.description}” ({fmtMoney(toDelete?.amount)} บาท)
        ใช่หรือไม่?
        {toDelete?.material && (
          <span className="mt-2 block text-sm text-muted">
            อะไหล่นี้เบิกจากคลัง เมื่อลบ ระบบจะคืนจำนวนเข้าคลังให้อัตโนมัติ
          </span>
        )}
      </ConfirmDialog>
    </div>
  );
}
