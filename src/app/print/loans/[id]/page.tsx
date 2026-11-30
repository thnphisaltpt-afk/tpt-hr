import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import { PrintAttachments, PrintHistory, PrintInfo, PrintSection, PrintTable } from "@/components/print-parts";
import { requireActor } from "@/lib/auth/current";
import { AppError } from "@/lib/errors";
import { fmtDateTime } from "@/lib/format";
import { CONDITION, LOAN_STATUS } from "@/lib/status-labels";
import { getLoanDetail } from "@/services/loan";

export const metadata: Metadata = { title: "พิมพ์ใบยืม–คืนอุปกรณ์" };

/** Loan agreement and return record: condition before/after per item, who handed over and who received it back. */
export default async function PrintLoanPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("loan:create");
  const { id } = await params;
  const loan = await getLoanDetail(actor, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    if (e instanceof AppError && e.status === 403) redirect("/forbidden");
    throw e;
  });
  const n = (uid: string | null) => (uid ? (loan.name.get(uid) ?? "-") : "-");
  const repairFor = new Map(loan.repairs.map((r) => [r.sourceLoanItemId, r.docNo]));

  return (
    <PrintDocument
      title="ใบยืม–คืนอุปกรณ์"
      subtitle={
        <>
          เลขที่ <b className="font-mono">{loan.docNo}</b> · สถานะ {LOAN_STATUS[loan.displayStatus]?.label ?? loan.displayStatus}
        </>
      }
      preparedBy={actor.fullName}
      backHref={`/loans/${loan.id}`}
      signatures={["ผู้ยืม", "ผู้อนุมัติ", "ผู้จ่ายอุปกรณ์", "ผู้รับคืน"]}
    >
      <PrintInfo
        rows={[
          ["ผู้ยืม", n(loan.borrowerId)],
          ["วัตถุประสงค์", loan.purpose],
          ["วันที่ขอยืม", fmtDateTime(loan.createdAt)],
          ["วันที่ยืม (จ่าย)", fmtDateTime(loan.loanedAt)],
          ["กำหนดคืน", fmtDateTime(loan.dueAt)],
          ["คืนครบเมื่อ", fmtDateTime(loan.returnedAt)],
          ["ผู้อนุมัติ", n(loan.approverId)],
          ["ผู้จ่ายอุปกรณ์", n(loan.issuerId)],
          ["หมายเหตุ", loan.note ?? "-"],
        ]}
      />
      <PrintSection title="รายการอุปกรณ์">
        <PrintTable
          columns={[
            { label: "ที่", align: "center", className: "w-8" },
            { label: "รหัส", className: "w-28" },
            { label: "อุปกรณ์" },
            { label: "สภาพก่อนยืม", className: "w-24" },
            { label: "วันเวลาคืน", className: "w-32" },
            { label: "สภาพหลังคืน", className: "w-24" },
            { label: "ผู้รับคืน / หมายเหตุ", className: "w-44" },
          ]}
          rows={loan.items.map((i, k) => [
            k + 1,
            <span key="c" className="font-mono">
              {i.equipment.code}
            </span>,
            i.equipment.name,
            CONDITION[i.conditionBefore]?.label ?? i.conditionBefore,
            i.returnedAt ? fmtDateTime(i.returnedAt) : i.isOut ? "ยังไม่คืน" : "-",
            i.conditionAfter ? (CONDITION[i.conditionAfter]?.label ?? i.conditionAfter) : "",
            [i.receiverId ? n(i.receiverId) : "", i.returnNote ?? "", repairFor.get(i.id) ? `ใบแจ้งซ่อม ${repairFor.get(i.id)}` : ""].filter(Boolean).join(" · "),
          ])}
        />
      </PrintSection>
      <PrintSection title="ประวัติสถานะ">
        <PrintHistory items={loan.history} map={LOAN_STATUS} name={n} />
      </PrintSection>
      <PrintAttachments files={loan.attachments} title="รูปสภาพอุปกรณ์และเอกสาร" />
    </PrintDocument>
  );
}
