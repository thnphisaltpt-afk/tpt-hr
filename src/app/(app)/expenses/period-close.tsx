"use client";

import { ActionButton } from "@/components/ui/action-dialog";

/** Period close bar on the monthly expense page (v1.35): which months are locked, and close / re-open for admins. */
export function PeriodClose({
  closedLabel,
  nextLabel,
  nextEnded,
  manage,
  viewedClosed,
}: {
  closedLabel: string | null;
  nextLabel: string;
  nextEnded: boolean;
  manage: boolean;
  viewedClosed: boolean;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-panel px-4 py-3 text-sm">
      <span className="font-semibold">ปิดงวด</span>
      <span className="text-muted">
        {closedLabel ? (
          <>
            ปิดงวดถึง <b className="text-fg">{closedLabel}</b> — เดือนที่ปิดแล้วเพิ่ม แก้ไข หรือลบรายการไม่ได้
          </>
        ) : (
          "ยังไม่เคยปิดงวด — ทุกเดือนยังแก้ไขและลงย้อนหลังได้"
        )}
      </span>
      {viewedClosed && <span className="rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">เดือนนี้ปิดงวดแล้ว</span>}
      {manage && (
        <span className="ml-auto flex flex-wrap gap-2">
          {closedLabel && (
            <ActionButton
              spec={{
                label: `เปิดงวด ${closedLabel} กลับ`,
                endpoint: "/api/period",
                body: () => ({ action: "reopen" }),
                title: `เปิดงวด ${closedLabel} กลับ?`,
                description: "เดือนนี้จะกลับมาเพิ่ม แก้ไข และลงย้อนหลังได้ ตัวเลขที่ส่งฝ่ายบัญชีไปแล้วอาจเปลี่ยน — ปิดงวดอีกครั้งเมื่อแก้เสร็จ",
                successTitle: `เปิดงวด ${closedLabel} กลับแล้ว`,
              }}
            />
          )}
          {nextEnded && (
            <ActionButton
              variant="primary"
              spec={{
                label: `ปิดงวด ${nextLabel}`,
                endpoint: "/api/period",
                body: () => ({ action: "close" }),
                title: `ปิดงวด ${nextLabel}?`,
                description: `หลังปิดงวด รายการที่ลงวันที่ใน ${nextLabel} หรือก่อนหน้า (รับ-จ่ายสต็อก รับสินค้า บิลน้ำมัน บิลค่าใช้จ่ายงาน ค่าซ่อม) จะเพิ่ม แก้ไข หรือลบไม่ได้ ตรวจยอดเดือนนี้ให้เรียบร้อยก่อน`,
                successTitle: `ปิดงวด ${nextLabel} แล้ว`,
              }}
            />
          )}
        </span>
      )}
    </div>
  );
}
