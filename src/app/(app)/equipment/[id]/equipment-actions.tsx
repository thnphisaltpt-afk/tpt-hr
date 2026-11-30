"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ActionMenu } from "@/components/ui/action-dialog";
import { FormField } from "@/components/ui/form-field";
import { Notice } from "@/components/ui/page-header";
import { EQUIPMENT_STATUS } from "@/lib/status-labels";

/** Manual statuses (ON_LOAN / UNDER_REPAIR come only from the loan and repair workflows). */
const MANUAL = [
  "AVAILABLE",
  "IN_USE",
  "UNAVAILABLE",
  "LOST",
  "RETIRED",
] as const;

export function EquipmentActions({
  id,
  code,
  status,
  openRepairs,
  canWrite,
  canRetire,
  canReport,
  canOpenPm,
}: {
  id: string;
  code: string;
  status: string;
  openRepairs: number;
  canWrite: boolean;
  canRetire: boolean;
  canReport: boolean;
  /** Show "เปิดใบงานบำรุงรักษา" (a PM schedule is set and no PM work order is open). */
  canOpenPm?: boolean;
}) {
  const router = useRouter();
  const [newStatus, setNewStatus] = useState("");
  const [note, setNote] = useState("");

  return (
    <ActionMenu
      items={[
        {
          kind: "link",
          show: canWrite,
          primary: true,
          label: "แก้ไขข้อมูล",
          href: `/equipment/${id}/edit`,
        },
        {
          kind: "link",
          show: canReport,
          primary: true,
          label: "แจ้งซ่อม",
          href: `/maintenance/new?equipmentId=${id}`,
          icon: "maintenance",
        },
        {
          kind: "link",
          show: !!canOpenPm,
          label: "เปิดใบงานบำรุงรักษา",
          href: `/maintenance/new?equipmentId=${id}&pm=1`,
          icon: "maintenance",
        },
        {
          kind: "action",
          show: canWrite && status !== "ON_LOAN",
          spec: {
            label: "เปลี่ยนสถานะ",
            title: `เปลี่ยนสถานะ ${code}`,
            endpoint: `/api/equipment/${id}/status`,
            onOpen: () => {
              setNewStatus("");
              setNote("");
            },
            body: () => {
              if (!newStatus) return "กรุณาเลือกสถานะใหม่";
              if (!note.trim()) return "กรุณาระบุเหตุผล";
              return { status: newStatus, note };
            },
            onSuccess: () => ({
              title: "เปลี่ยนสถานะเรียบร้อย",
              message: `${code} → ${EQUIPMENT_STATUS[newStatus]?.label}`,
            }),
            children: (
              <>
                {openRepairs > 0 && (
                  <Notice>
                    มีงานซ่อมค้าง {openRepairs} รายการ — เปลี่ยนได้เฉพาะ “สูญหาย”
                    จนกว่าจะปิดงานซ่อม
                  </Notice>
                )}
                <FormField label="สถานะใหม่" htmlFor="newStatus" required>
                  <select
                    id="newStatus"
                    className="input"
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value)}
                  >
                    <option value="">เลือกสถานะ</option>
                    {MANUAL.filter((s) => s !== status).map((s) => (
                      <option key={s} value={s}>
                        {EQUIPMENT_STATUS[s].label}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="เหตุผล" htmlFor="status-reason" required>
                  <textarea
                    id="status-reason"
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
        },
        { kind: "link", label: "พิมพ์ข้อมูลอุปกรณ์", href: `/equipment/${id}/print` },
        {
          kind: "action",
          show: canRetire && status !== "RETIRED",
          spec: {
            label: "ลบอุปกรณ์",
            title: `ลบอุปกรณ์ ${code}`,
            endpoint: `/api/equipment/${id}`,
            method: "DELETE",
            text: "reason",
            danger: true,
            description:
              "หากอุปกรณ์มีประวัติการซ่อม การยืม หรือการตรวจนับ ระบบจะเปลี่ยนเป็น “เลิกใช้งาน” แทนการลบ เพื่อเก็บประวัติไว้",
            onSuccess: (r) => {
              if ((r as { deleted?: boolean } | null)?.deleted) {
                router.push("/equipment");
                return { title: "ลบอุปกรณ์เรียบร้อย", message: code };
              }
              return {
                title: "เปลี่ยนเป็น “เลิกใช้งาน” แทนการลบ",
                message: "อุปกรณ์นี้มีประวัติ ระบบจึงเก็บข้อมูลไว้เพื่อการตรวจสอบย้อนหลัง",
              };
            },
          },
        },
      ]}
    />
  );
}
