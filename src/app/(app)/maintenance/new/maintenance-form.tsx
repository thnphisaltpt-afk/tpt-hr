"use client";

import { useRouter } from "next/navigation";
import { BackdateField, backdateIso } from "@/components/ui/backdate-field";
import { useMemo, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";
import type { Option } from "@/lib/options";
import { PM_REPAIR_TYPE } from "@/lib/equipment-pm";

const REPAIR_TYPES = [
  "ซ่อมแก้ไข (ชำรุด/เสีย)",
  PM_REPAIR_TYPE,
  "สอบเทียบ",
  "ตรวจเช็ก",
  "อื่น ๆ",
];

export function MaintenanceForm({
  equipment,
  vehicles,
  jobs,
  presetEquipmentId,
  presetVehicleId,
  presetJobId,
  presetPm,
}: {
  equipment: Option[];
  vehicles: Option[];
  jobs: Option[];
  presetEquipmentId?: string;
  presetVehicleId?: string;
  presetJobId?: string;
  /** Opened from "เปิดใบงานบำรุงรักษา": scheduled maintenance with the equipment's checklist. */
  presetPm?: { symptom: string };
}) {
  const router = useRouter();
  const toast = useToast();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  const [equipmentId, setEquipmentId] = useState(presetEquipmentId ?? "");
  const [target, setTarget] = useState<"equipment" | "vehicle">(
    presetVehicleId ? "vehicle" : "equipment",
  );
  const [vehicleId, setVehicleId] = useState(presetVehicleId ?? "");
  const [reportedAt, setReportedAt] = useState("");
  const [repairType, setRepairType] = useState(presetPm ? PM_REPAIR_TYPE : "");
  const preventive = target === "equipment" && repairType === PM_REPAIR_TYPE;
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = f
      ? equipment.filter((e) => e.label.toLowerCase().includes(f))
      : equipment;
    return list.slice(0, 200);
  }, [equipment, filter]);
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch<{ id: string; docNo: string }>("/api/maintenance", {
      body,
      idempotencyKey: key,
    }),
  );

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    const client: Record<string, string> = {};
    if (target === "equipment" && !equipmentId)
      client.equipmentId = "กรุณาเลือกอุปกรณ์";
    if (target === "vehicle" && !vehicleId) client.vehicleId = "กรุณาเลือกรถ";
    if (!f.repairType) client.repairType = "กรุณาเลือกประเภทการซ่อม";
    if (!f.symptom?.trim())
      client.symptom = preventive ? "กรุณาระบุสิ่งที่ต้องทำ" : "กรุณาระบุอาการเสีย";
    setErrors(client);
    if (Object.keys(client).length) return;
    try {
      const order = await save.run({
        ...(target === "vehicle" ? { vehicleId } : { equipmentId }),
        jobId: f.jobId || undefined,
        repairType: f.repairType,
        urgency: f.urgency,
        symptom: f.symptom,
        blocksUsage: f.blocksUsage === "yes",
        note: f.note,
        reportedAt: backdateIso(reportedAt),
        isPreventive: preventive,
      });
      if (!order) return;
      toast({
        tone: "success",
        title: "แจ้งซ่อมเรียบร้อย",
        message: `${order.docNo} — แนบรูปภาพก่อนซ่อมได้ในหน้าถัดไป`,
      });
      router.replace(`/maintenance/${order.id}`); // the submitted form leaves history, so "back" goes to the list
      router.refresh();
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setErrors(err.fieldErrors);
      toast({ tone: "error", title: "แจ้งซ่อมไม่สำเร็จ", message: err.message });
    }
  }

  const selected = equipment.find((e) => e.value === equipmentId);
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="card grid grid-cols-1 gap-4 p-4 sm:p-6 md:grid-cols-2"
    >
      {!presetEquipmentId && !presetVehicleId && (
        <fieldset className="md:col-span-2">
          <legend className="mb-1 text-sm font-medium">
            แจ้งซ่อมอะไร<span className="ml-0.5 text-danger">*</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["equipment", "อุปกรณ์ / เครื่องมือ"],
                ["vehicle", "รถยนต์"],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                type="button"
                onClick={() => setTarget(v)}
                aria-pressed={target === v}
                className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${target === v ? "border-brand bg-brand text-white" : "border-line bg-panel hover:border-brand/50"}`}
              >
                {l}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {target === "vehicle" ? (
        <FormField
          label="รถ"
          htmlFor="vehicleId"
          required
          error={errors.vehicleId}
          className="md:col-span-2"
          hint="ค่าซ่อมจะแสดงในประวัติของรถคันนี้ และนับในค่าใช้จ่ายประจำเดือน (หมวดซ่อมบำรุง)"
        >
          <select
            id="vehicleId"
            className="input"
            value={vehicleId}
            onChange={(e) => setVehicleId(e.target.value)}
            aria-invalid={!!errors.vehicleId}
          >
            <option value="">เลือกรถ ({vehicles.length} คัน)</option>
            {vehicles.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </FormField>
      ) : (
        <FormField
          label="อุปกรณ์"
          htmlFor="equipmentId"
          required
          error={errors.equipmentId}
          className="md:col-span-2"
        >
          {presetEquipmentId && selected ? (
            <p className="rounded-md border border-line bg-surface px-3 py-2 text-sm">
              {selected.label}
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-[14rem_1fr]">
              <input
                className="input"
                placeholder="พิมพ์เพื่อค้นหา…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                aria-label="ค้นหาอุปกรณ์"
              />
              <select
                id="equipmentId"
                className="input"
                value={equipmentId}
                onChange={(e) => setEquipmentId(e.target.value)}
                aria-invalid={!!errors.equipmentId}
              >
                <option value="">
                  เลือกอุปกรณ์ ({shown.length}
                  {shown.length === 200 ? "+" : ""} รายการ)
                </option>
                {shown.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </FormField>
      )}
      <FormField
        label="งาน (ถ้าซ่อมเพื่องานใดงานหนึ่ง)"
        htmlFor="jobId"
        error={errors.jobId}
        className="md:col-span-2"
        hint="ค่าซ่อมของใบนี้จะนับรวมในสรุปงานที่เลือก"
      >
        <select
          id="jobId"
          name="jobId"
          className="input"
          defaultValue={presetJobId ?? ""}
        >
          <option value="">- ไม่ระบุงาน -</option>
          {jobs.map((j) => (
            <option key={j.value} value={j.value}>
              {j.label}
            </option>
          ))}
        </select>
      </FormField>
      <FormField
        label="ประเภทการซ่อม"
        htmlFor="repairType"
        required
        error={errors.repairType}
      >
        <select
          id="repairType"
          name="repairType"
          className="input"
          value={repairType}
          onChange={(e) => setRepairType(e.target.value)}
        >
          <option value="">เลือกประเภท</option>
          {REPAIR_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </FormField>
      {preventive && (
        <p className="rounded-md border border-info/30 bg-info/5 px-3 py-2 text-sm md:col-span-2">
          งานบำรุงรักษาตามรอบ: เมื่อปิดงานเป็น “ซ่อมเสร็จ” ระบบจะบันทึกวันบำรุงรักษาล่าสุด
          และเลื่อนรอบถัดไปของอุปกรณ์ให้อัตโนมัติ
        </p>
      )}
      <FormField label="ระดับความเร่งด่วน" htmlFor="urgency" required>
        <select
          id="urgency"
          name="urgency"
          className="input"
          defaultValue="NORMAL"
        >
          <option value="LOW">ต่ำ</option>
          <option value="NORMAL">ปกติ</option>
          <option value="HIGH">สูง</option>
          <option value="CRITICAL">เร่งด่วนมาก</option>
        </select>
      </FormField>
      <FormField
        label={preventive ? "สิ่งที่ต้องทำ" : "อาการเสีย"}
        htmlFor="symptom"
        required
        error={errors.symptom}
        className="md:col-span-2"
      >
        <textarea
          id="symptom"
          name="symptom"
          rows={3}
          className="input"
          maxLength={2000}
          aria-invalid={!!errors.symptom}
          defaultValue={presetPm?.symptom}
        />
      </FormField>
      <fieldset className="md:col-span-2">
        <legend className="mb-1 text-sm font-medium">
          ขณะนี้{target === "vehicle" ? "รถ" : "อุปกรณ์"}ใช้งานได้หรือไม่
          <span className="ml-0.5 text-danger">*</span>
        </legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="blocksUsage"
              value="yes"
              defaultChecked={!presetPm}
              className="accent-[rgb(var(--brand))]"
            />{" "}
            ใช้งานไม่ได้ — นำออกจากการใช้งานระหว่างซ่อม
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="blocksUsage"
              value="no"
              defaultChecked={!!presetPm}
              className="accent-[rgb(var(--brand))]"
            />{" "}
            ยังใช้งานได้ (เช่น บำรุงรักษาตามแผน)
          </label>
        </div>
      </fieldset>
      <div className="md:col-span-2">
        <BackdateField
          id="reportedAt"
          label="วันเวลาที่แจ้งซ่อม"
          value={reportedAt}
          onChange={setReportedAt}
          hint="เว้นว่าง = ตอนนี้ · ลงย้อนหลังได้เมื่อกรอกจากใบแจ้งซ่อมกระดาษ (ห้ามเป็นวันในอนาคต)"
        />
        {errors.reportedAt && (
          <p className="mt-1 text-xs text-danger">{errors.reportedAt}</p>
        )}
      </div>
      <FormField label="หมายเหตุ" htmlFor="note" className="md:col-span-2">
        <input id="note" name="note" className="input" maxLength={1000} />
      </FormField>
      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end md:col-span-2">
        <ButtonLink
          href={
            presetEquipmentId
              ? `/equipment/${presetEquipmentId}`
              : presetVehicleId
                ? `/vehicles/${presetVehicleId}`
                : "/maintenance"
          }
          variant="secondary"
        >
          ยกเลิก
        </ButtonLink>
        <Button type="submit" loading={save.loading}>
          ส่งแจ้งซ่อม
        </Button>
      </div>
    </form>
  );
}
