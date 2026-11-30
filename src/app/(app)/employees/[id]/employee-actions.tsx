"use client";

import { ActionMenu, type MenuItem } from "@/components/ui/action-dialog";
import { todayInput } from "@/lib/format";

/** Detail page actions: edit as the main button; badge, new QR and resignation under ⋯. */
export function EmployeeActions({ id, code, canWrite, canResign, active }: { id: string; code: string; canWrite: boolean; canResign: boolean; active: boolean }) {
  const items: MenuItem[] = [
    { kind: "link", label: "แก้ไขข้อมูล", href: `/employees/${id}/edit`, primary: true, show: canWrite, icon: "edit" },
    { kind: "link", label: "พิมพ์บัตรพนักงาน", href: `/print/badges?ids=${id}`, newTab: true, show: canWrite, icon: "printer" },
    {
      kind: "action",
      show: canWrite && active,
      spec: {
        label: "ออก QR ใหม่",
        endpoint: `/api/employees/${id}/reissue-qr`,
        title: `ออก QR ใหม่ให้ ${code}?`,
        description: "QR บนบัตรเดิมจะใช้สแกนไม่ได้ทันทีทุกเครื่อง ต้องพิมพ์บัตรใหม่ให้พนักงาน ใช้เมื่อบัตรหายหรือถูกนำไปใช้แทนกัน",
        danger: true,
        successTitle: "ออก QR ใหม่แล้ว",
      },
    },
    {
      kind: "action",
      show: canResign && active,
      spec: {
        label: "บันทึกลาออก",
        endpoint: `/api/employees/${id}/resign`,
        title: `บันทึกพนักงาน ${code} ลาออก`,
        description: "ประวัติทั้งหมดยังอยู่ แต่จะไม่แสดงในรายชื่อพนักงานปัจจุบัน สแกนบัตรไม่ได้ และบัญชีผู้ใช้ของคนนี้จะถูกปิด",
        danger: true,
        text: "note",
        body: () => {
          const v = (document.getElementById("resign-date") as HTMLInputElement | null)?.value;
          return v ? { endDate: v } : "กรุณาระบุวันที่ลาออก";
        },
        children: (
          <label className="mb-3 block text-sm">
            <span className="mb-1 block font-medium">วันที่ลาออก (วันสุดท้ายที่ทำงาน)</span>
            <input id="resign-date" type="date" className="input" defaultValue={todayInput()} />
          </label>
        ),
        successTitle: "บันทึกลาออกแล้ว",
      },
    },
  ];
  return <ActionMenu items={items} />;
}
