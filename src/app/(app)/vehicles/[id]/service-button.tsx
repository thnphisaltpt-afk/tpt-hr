"use client";

import { useState } from "react";
import { ActionButton } from "@/components/ui/action-dialog";
import { FormField } from "@/components/ui/form-field";

/** "บันทึกเช็กระยะ": date + mileage of the service just done; next mileage defaults to mileage + the vehicle's interval. */
export function ServiceButton({
  vehicleId,
  mileage,
  everyKm,
  today,
}: {
  vehicleId: string;
  mileage: number | null;
  everyKm: number | null;
  today: string;
}) {
  const [at, setAt] = useState(today);
  const [km, setKm] = useState(mileage != null ? String(mileage) : "");
  const [nextKm, setNextKm] = useState("");
  const [nextAt, setNextAt] = useState("");
  const auto = everyKm && km ? Number(km) + everyKm : null;
  return (
    <ActionButton
      spec={{
        label: "บันทึกเช็กระยะ",
        endpoint: `/api/vehicles/${vehicleId}/service`,
        title: "บันทึกการเช็กระยะ",
        description:
          "บันทึกเมื่อรถเข้าศูนย์หรือเปลี่ยนถ่ายตามรอบแล้ว ระบบจะตั้งรอบถัดไปและหยุดแจ้งเตือนรอบนี้",
        successTitle: "บันทึกเช็กระยะแล้ว",
        onOpen: () => {
          setAt(today);
          setKm(mileage != null ? String(mileage) : "");
          setNextKm("");
          setNextAt("");
        },
        body: () => {
          if (!km) return "กรุณาระบุเลขไมล์ตอนเช็กระยะ";
          return {
            servicedAt: at,
            mileage: km,
            nextServiceKm: nextKm,
            nextServiceAt: nextAt,
          };
        },
        children: (
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="วันที่เช็กระยะ" htmlFor="svc-at" required>
              <input
                id="svc-at"
                type="date"
                className="input"
                value={at}
                max={today}
                onChange={(e) => setAt(e.target.value)}
              />
            </FormField>
            <FormField
              label="เลขไมล์ตอนเช็กระยะ"
              htmlFor="svc-km"
              required
              hint={
                mileage != null
                  ? `เลขไมล์ล่าสุดในระบบ ${mileage.toLocaleString("en-US")}`
                  : undefined
              }
            >
              <input
                id="svc-km"
                type="number"
                min={0}
                inputMode="numeric"
                className="input"
                value={km}
                onChange={(e) => setKm(e.target.value)}
              />
            </FormField>
            <FormField
              label="รอบถัดไปที่เลขไมล์"
              htmlFor="svc-next-km"
              hint={
                auto
                  ? `เว้นว่าง = ${auto.toLocaleString("en-US")} (ทุก ${everyKm!.toLocaleString("en-US")} กม.)`
                  : "ตั้ง “เช็กระยะทุก (กม.)” ในข้อมูลรถ เพื่อให้ระบบคำนวณให้"
              }
            >
              <input
                id="svc-next-km"
                type="number"
                min={0}
                inputMode="numeric"
                className="input"
                value={nextKm}
                placeholder={auto ? String(auto) : ""}
                onChange={(e) => setNextKm(e.target.value)}
              />
            </FormField>
            <FormField
              label="หรือรอบถัดไปวันที่"
              htmlFor="svc-next-at"
              hint="ถ้าศูนย์นัดตามเวลา เช่น ทุก 6 เดือน"
            >
              <input
                id="svc-next-at"
                type="date"
                className="input"
                value={nextAt}
                min={today}
                onChange={(e) => setNextAt(e.target.value)}
              />
            </FormField>
          </div>
        ),
      }}
    />
  );
}
