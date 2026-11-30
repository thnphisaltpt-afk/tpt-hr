"use client";

import { useState } from "react";
import { ActionMenu } from "@/components/ui/action-dialog";
import { FormField } from "@/components/ui/form-field";

/** Return the vehicle (time, mileage, money actually spent from the advance) or cancel the trip. */
export function TripActions({
  id,
  now,
  startMileage,
  advance,
  fuelAmount,
  can,
}: {
  id: string;
  now: string;
  startMileage: number | null;
  advance: number;
  fuelAmount: number;
  can: { return: boolean; cancel: boolean };
}) {
  const [f, setF] = useState({
    returnedAt: now,
    endMileage: "",
    advanceUsed: "",
  });
  const base = `/api/vehicle-trips/${id}`;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  return (
    <ActionMenu
      items={[
        {
          kind: "action",
          show: can.return,
          primary: can.return,
          spec: {
            label: "คืนรถ",
            title: "บันทึกคืนรถ",
            endpoint: `${base}/return`,
            text: "note",
            successTitle: "บันทึกคืนรถแล้ว",
            onOpen: () =>
              setF({
                returnedAt: now,
                endMileage: "",
                advanceUsed: advance > 0 ? String(fuelAmount) : "",
              }),
            body: () => {
              if (!f.returnedAt) return "กรุณาระบุวันเวลาคืนรถ";
              if (
                f.endMileage &&
                startMileage != null &&
                Number(f.endMileage) < startMileage
              )
                return `เลขไมล์ตอนคืนต้องไม่น้อยกว่า ${startMileage.toLocaleString()}`;
              return {
                returnedAt: new Date(f.returnedAt).toISOString(),
                endMileage: f.endMileage || null,
                advanceUsed: f.advanceUsed === "" ? null : f.advanceUsed,
              };
            },
            children: (
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="วันเวลาคืนรถ" htmlFor="ret-at" required>
                  <input
                    id="ret-at"
                    type="datetime-local"
                    className="input"
                    value={f.returnedAt}
                    onChange={set("returnedAt")}
                  />
                </FormField>
                <FormField
                  label="เลขไมล์ตอนคืน"
                  htmlFor="ret-mile"
                  hint={
                    startMileage != null
                      ? `ตอนออก ${startMileage.toLocaleString()}`
                      : undefined
                  }
                >
                  <input
                    id="ret-mile"
                    type="number"
                    min={startMileage ?? 0}
                    inputMode="numeric"
                    className="input"
                    value={f.endMileage}
                    onChange={set("endMileage")}
                  />
                </FormField>
                {advance > 0 && (
                  <FormField
                    label="ใช้เงินสำรองจ่ายไปจริง (บาท)"
                    htmlFor="ret-used"
                    className="sm:col-span-2"
                    hint={`เบิกสำรองไป ${advance.toLocaleString("th-TH", { minimumFractionDigits: 2 })} บาท · ค่าเริ่มต้นคือยอดบิลน้ำมันของใบนี้ แก้ได้ถ้ามีค่าใช้จ่ายอื่น`}
                  >
                    <input
                      id="ret-used"
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      className="input"
                      value={f.advanceUsed}
                      onChange={set("advanceUsed")}
                    />
                  </FormField>
                )}
              </div>
            ),
          },
        },
        {
          kind: "action",
          show: can.cancel,
          spec: {
            label: "ยกเลิกใบเบิกรถ",
            endpoint: `${base}/cancel`,
            text: "reason",
            danger: true,
          },
        },
      ]}
    />
  );
}
