"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

interface VehicleOption {
  id: string;
  label: string;
  busy: string | null;
  /** Latest odometer reading (trips and fuel bills); pre-fills "เลขไมล์ตอนออก". */
  mileage?: number | null;
  /** The driver of this vehicle's last trip; pre-fills the driver when the vehicle is picked. */
  lastDriver?: string | null;
}

export interface TripCopy {
  docNo: string;
  vehicleId: string;
  driverName: string;
  purpose: string;
  destination: string;
  advanceAmount: string;
  note: string;
  jobId: string;
}

/** New trip (ใบเบิกรถ). Photos and fuel bills are added on the trip page after saving. */
export function TripForm({
  vehicles,
  defaultVehicleId,
  defaultDriver,
  now,
  jobs,
  defaultJobId,
  copyFrom,
}: {
  vehicles: VehicleOption[];
  defaultVehicleId?: string;
  defaultDriver: string;
  now: string;
  /** Open jobs (งาน); a trip filed under a job adds its fuel bills to that job's cost summary. */
  jobs: { id: string; docNo: string; name: string }[];
  defaultJobId?: string;
  /** "ทำซ้ำใบนี้": a new trip with the same vehicle, driver, purpose, destination, advance and job. */
  copyFrom?: TripCopy;
}) {
  const router = useRouter();
  const [vehicleId, setVehicleId] = useState(
    copyFrom?.vehicleId ?? defaultVehicleId ?? "",
  );
  const picked = vehicles.find((v) => v.id === vehicleId);
  const [driver, setDriver] = useState(copyFrom?.driverName ?? defaultDriver);
  const [driverTouched, setDriverTouched] = useState(!!copyFrom);
  const [startMileage, setStartMileage] = useState(
    picked?.mileage != null ? String(picked.mileage) : "",
  );
  const toast = useToast();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch<{ id: string; docNo: string }>("/api/vehicle-trips", {
      method: "POST",
      body,
      idempotencyKey: key,
    }),
  );

  async function submit(form: HTMLFormElement) {
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const client: Record<string, string> = {};
    if (!f.vehicleId) client.vehicleId = "กรุณาเลือกรถ";
    if (!f.driverName?.trim()) client.driverName = "กรุณาระบุชื่อคนขับ";
    if (!f.purpose?.trim()) client.purpose = "กรุณาระบุวัตถุประสงค์";
    if (!f.departAt) client.departAt = "กรุณาระบุวันเวลาออก";
    if (
      f.expectedReturnAt &&
      f.departAt &&
      new Date(f.expectedReturnAt) < new Date(f.departAt)
    )
      client.expectedReturnAt = "ต้องไม่ก่อนวันเวลาออก";
    setErrors(client);
    if (Object.keys(client).length) return;
    try {
      // datetime-local has no zone; the browser's local time is the user's (company) time.
      const r = await save.run({
        ...f,
        departAt: new Date(f.departAt).toISOString(),
        expectedReturnAt: f.expectedReturnAt
          ? new Date(f.expectedReturnAt).toISOString()
          : null,
        advanceAmount: f.advanceAmount || 0,
      });
      if (!r) return;
      toast({ tone: "success", title: "บันทึกใบเบิกรถแล้ว", message: r.docNo });
      router.replace(`/vehicle-trips/${r.id}`);
      router.refresh();
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setErrors({
        ...err.fieldErrors,
        ...(err.code === "IN_USE" || err.code === "INACTIVE"
          ? { vehicleId: err.message }
          : {}),
      });
      toast({ tone: "error", title: "บันทึกไม่สำเร็จ", message: err.message });
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(e.currentTarget);
      }}
      className="card space-y-6 p-4 sm:p-6"
    >
      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-3 text-base font-semibold">1. รถและคนขับ</legend>
        <FormField
          label="รถ"
          htmlFor="vehicleId"
          required
          error={errors.vehicleId}
          hint={
            vehicles.length
              ? undefined
              : "ยังไม่มีรถในทะเบียน ให้เพิ่มที่หน้าทะเบียนรถยนต์ก่อน"
          }
        >
          <select
            id="vehicleId"
            name="vehicleId"
            className="input"
            value={vehicleId}
            onChange={(e) => {
              const v = vehicles.find((x) => x.id === e.target.value);
              setVehicleId(e.target.value);
              setStartMileage(v?.mileage != null ? String(v.mileage) : "");
              if (!driverTouched && v?.lastDriver) setDriver(v.lastDriver);
            }}
          >
            <option value="">- เลือกรถ -</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id} disabled={!!v.busy}>
                {v.label}
                {v.busy ? ` (กำลังใช้งาน · ${v.busy})` : ""}
              </option>
            ))}
          </select>
        </FormField>
        <FormField
          label="ชื่อคนขับ"
          htmlFor="driverName"
          required
          error={errors.driverName}
        >
          <input
            id="driverName"
            name="driverName"
            className="input"
            maxLength={200}
            value={driver}
            onChange={(e) => (
              setDriver(e.target.value),
              setDriverTouched(true)
            )}
          />
        </FormField>
        <FormField
          label="วัตถุประสงค์"
          htmlFor="purpose"
          required
          error={errors.purpose}
          className="md:col-span-2"
        >
          <input
            id="purpose"
            name="purpose"
            className="input"
            maxLength={1000}
            placeholder="เช่น ส่งสินค้าลูกค้า, ไปซื้ออะไหล่"
            defaultValue={copyFrom?.purpose}
          />
        </FormField>
        <FormField
          label="ปลายทาง"
          htmlFor="destination"
          error={errors.destination}
          className="md:col-span-2"
        >
          <input
            id="destination"
            name="destination"
            className="input"
            maxLength={500}
            defaultValue={copyFrom?.destination}
          />
        </FormField>
      </fieldset>

      <fieldset className="grid gap-4 md:grid-cols-3">
        <legend className="mb-3 text-base font-semibold">
          2. เวลาและเลขไมล์
        </legend>
        <FormField
          label="วันเวลาออก"
          htmlFor="departAt"
          required
          error={errors.departAt}
        >
          <input
            id="departAt"
            name="departAt"
            data-backdate
            type="datetime-local"
            className="input"
            defaultValue={now}
          />
        </FormField>
        <FormField
          label="คาดว่าจะคืน"
          htmlFor="expectedReturnAt"
          error={errors.expectedReturnAt}
        >
          <input
            id="expectedReturnAt"
            name="expectedReturnAt"
            type="datetime-local"
            className="input"
          />
        </FormField>
        <FormField
          label="เลขไมล์ตอนออก"
          htmlFor="startMileage"
          error={errors.startMileage}
          hint={
            picked?.mileage != null
              ? `เลขไมล์ล่าสุดในระบบ ${picked.mileage.toLocaleString("en-US")} · แก้ได้ถ้าไม่ตรง`
              : undefined
          }
        >
          <input
            id="startMileage"
            name="startMileage"
            type="number"
            min={0}
            inputMode="numeric"
            className="input"
            value={startMileage}
            onChange={(e) => setStartMileage(e.target.value)}
          />
        </FormField>
      </fieldset>

      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-3 text-base font-semibold">3. เงินสำรองจ่าย</legend>
        <FormField
          label="ยอดเงินสำรองจ่าย (บาท)"
          htmlFor="advanceAmount"
          error={errors.advanceAmount}
          hint="เงินที่เบิกล่วงหน้าไปใช้ระหว่างทาง เช่น ค่าน้ำมัน ค่าทางด่วน ใส่ 0 ถ้าไม่มี"
        >
          <input
            id="advanceAmount"
            name="advanceAmount"
            type="number"
            min={0}
            step="0.01"
            inputMode="decimal"
            className="input"
            defaultValue={copyFrom?.advanceAmount ?? "0"}
          />
        </FormField>
        <FormField label="หมายเหตุ" htmlFor="note" error={errors.note}>
          <input
            id="note"
            name="note"
            className="input"
            maxLength={1000}
            defaultValue={copyFrom?.note}
          />
        </FormField>
        <FormField
          label="งาน (ถ้าใช้รถไปทำงานนี้)"
          htmlFor="jobId"
          error={errors.jobId}
          hint="ค่าใช้จ่ายของเที่ยวนี้ (ยอดใช้จริงตอนคืนรถ หรือบิลน้ำมัน) จะรวมอยู่ในสรุปงานที่เลือก"
          className="md:col-span-2"
        >
          <select
            id="jobId"
            name="jobId"
            className="input"
            defaultValue={copyFrom?.jobId || defaultJobId || ""}
          >
            <option value="">- ไม่ระบุงาน -</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.docNo} · {j.name}
              </option>
            ))}
          </select>
        </FormField>
      </fieldset>

      <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
        <Button variant="secondary" onClick={() => router.back()}>
          ยกเลิก
        </Button>
        <Button type="submit" loading={save.loading}>
          บันทึกใบเบิกรถ
        </Button>
      </div>
    </form>
  );
}
