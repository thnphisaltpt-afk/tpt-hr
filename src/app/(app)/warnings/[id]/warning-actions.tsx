"use client";

import { useState } from "react";
import { ActionButton } from "@/components/ui/action-dialog";

/** Sign for / refused with a witness / cancel / delete for one letter (client: the dialogs build their bodies here). */
export function WarningActions({ id, docNo, name, status, self, writer }: { id: string; docNo: string; name: string; status: string; self: boolean; writer: boolean }) {
  const [witness, setWitness] = useState("");
  const base = `/api/warnings/${id}`;
  return (
    <>
      {status === "ISSUED" && (self || writer) && (
        <ActionButton
          variant="primary"
          spec={{ label: self ? "ลงชื่อรับทราบ" : "บันทึกว่าพนักงานรับทราบแล้ว", endpoint: `${base}/ack`, title: "ยืนยันการรับทราบหนังสือตักเตือน?", description: self ? "ข้าพเจ้าได้อ่านและรับทราบหนังสือตักเตือนฉบับนี้แล้ว" : `${name} ลงชื่อรับทราบแล้ว`, body: () => ({ refused: false }), successTitle: "บันทึกการรับทราบแล้ว" }}
        />
      )}
      {status === "ISSUED" && writer && (
        <ActionButton
          variant="secondary"
          spec={{
            label: "ปฏิเสธลงชื่อ",
            endpoint: `${base}/ack`,
            title: "พนักงานปฏิเสธลงชื่อรับทราบ",
            description: "บันทึกชื่อพยานที่อยู่ขณะแจ้งหนังสือ",
            danger: true,
            body: () => (witness.trim() ? { refused: true, witness: witness.trim() } : "กรุณาระบุชื่อพยาน"),
            successTitle: "บันทึกการปฏิเสธพร้อมพยานแล้ว",
            children: (
              <label className="text-sm"><span className="mb-1 block font-semibold">ชื่อพยาน</span>
                <input className="input" value={witness} onChange={(e) => setWitness(e.target.value)} maxLength={120} autoFocus /></label>
            ),
          }}
        />
      )}
      {writer && status !== "CANCELLED" && (
        <ActionButton variant="ghost" spec={{ label: "ยกเลิกหนังสือ", endpoint: `${base}/cancel`, title: "ยกเลิกหนังสือตักเตือนฉบับนี้?", description: "หนังสือยังเก็บไว้ในประวัติ แต่ไม่นับเป็นหนังสือที่มีผล", danger: true, text: "reason", successTitle: "ยกเลิกแล้ว" }} />
      )}
      {writer && (
        <ActionButton variant="ghost" spec={{ label: "ลบ", endpoint: base, method: "DELETE", title: `ลบหนังสือ ${docNo}?`, description: "ลบแล้วกู้คืนไม่ได้ (ระบบยังเก็บประวัติการลบไว้)", danger: true, successTitle: "ลบแล้ว", redirectTo: "/warnings" }} />
      )}
    </>
  );
}
