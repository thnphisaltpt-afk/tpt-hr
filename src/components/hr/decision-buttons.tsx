"use client";

import { ActionButton } from "@/components/ui/action-dialog";

/**
 * Approve / reject / withdraw for one leave or OT request. Shown only where the server would allow it
 * (the page works out canDecide: approver and not their own request; canCancel: approver, or the requester while waiting).
 */
export function DecisionButtons({ kind, id, label, canDecide, canCancel, size = "sm" }: { kind: "ot" | "leave"; id: string; label: string; canDecide: boolean; canCancel: boolean; size?: "sm" | "md" }) {
  const base = `/api/${kind}/${id}`;
  const what = kind === "ot" ? "OT" : "การลา";
  void size;
  return (
    <span className="inline-flex flex-wrap justify-end gap-1.5">
      {canDecide && (
        <>
          <ActionButton
            variant="primary"
            spec={{ label: "อนุมัติ", endpoint: `${base}/decide`, title: `อนุมัติ${what}?`, description: label, text: "note", body: () => ({ approve: true }), successTitle: `อนุมัติ${what}แล้ว` }}
          />
          <ActionButton
            variant="secondary"
            spec={{ label: "ไม่อนุมัติ", endpoint: `${base}/decide`, title: `ไม่อนุมัติ${what}?`, description: label, text: "note", danger: true, body: () => ({ approve: false }), successTitle: "บันทึกไม่อนุมัติแล้ว" }}
          />
        </>
      )}
      {canCancel && (
        <ActionButton
          variant="ghost"
          spec={{ label: "ยกเลิก", endpoint: `${base}/cancel`, title: `ยกเลิก${what}นี้?`, description: label, danger: true, successTitle: "ยกเลิกแล้ว" }}
        />
      )}
    </span>
  );
}
