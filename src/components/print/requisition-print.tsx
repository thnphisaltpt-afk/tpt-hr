import type { Actor } from "@/lib/authz";
import { notFound, redirect } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import { PrintAttachments, PrintHistory, PrintInfo, PrintSection, PrintTable } from "@/components/print-parts";
import { AppError } from "@/lib/errors";
import { fmtDateTime, fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { CONDITION, LOAN_STATUS, REQUISITION_STATUS, STOCK_TX_TYPE } from "@/lib/status-labels";
import { jobCost } from "@/services/job-cost";
import { getRequisitionDetail } from "@/services/requisition";
import { EXPENSE_KIND_LABEL } from "@/services/requisition-expense";

/** Requisition + evidence: materials (requested/approved/issued), equipment lent and returned, bills of the job and its cost. */
export async function RequisitionPrint({ actor, id, batch }: { actor: Actor; id: string; batch?: boolean }) {
  const r = await getRequisitionDetail(actor, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    if (e instanceof AppError && e.status === 403) redirect("/forbidden");
    throw e;
  });
  const cost = await jobCost(r.id);
  const n = (uid: string | null) => (uid ? (r.name.get(uid) ?? "-") : "-");
  const loan = r.loan;
  const loanMap = Object.fromEntries(Object.entries(LOAN_STATUS).map(([k, v]) => [`loan:${k}`, { label: `อุปกรณ์: ${v.label}` }]));
  const loanSteps = r.history.length > 1 ? r.loanHistory.filter((h) => ["ON_LOAN", "PARTIALLY_RETURNED", "RETURNED"].includes(h.toStatus)) : r.loanHistory;
  const history = [...r.history, ...loanSteps.map((h) => ({ ...h, toStatus: `loan:${h.toStatus}` }))].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  return (
    <PrintDocument
      batch={batch}
      title={loan && r.items.length === 0 ? "ใบเบิก (ยืมอุปกรณ์)" : loan ? "ใบเบิกวัสดุและอุปกรณ์" : "ใบเบิกวัสดุ"}
      subtitle={
        <>
          เลขที่ <b className="font-mono">{r.docNo}</b> · สถานะ {REQUISITION_STATUS[r.status]?.label ?? r.status}
          {loan && <> · อุปกรณ์ {LOAN_STATUS[loan.displayStatus]?.label}</>}
        </>
      }
      preparedBy={actor.fullName}
      backHref={`/requisitions/${r.id}`}
      signatures={loan ? ["ผู้ขอเบิก", "ผู้อนุมัติ", "ผู้จ่ายของ", "ผู้รับของ/ผู้ยืม"] : ["ผู้ขอเบิก", "ผู้อนุมัติ", "ผู้จ่ายวัสดุ", "ผู้รับวัสดุ"]}
    >
      <PrintInfo
        rows={[
          ["ผู้ขอเบิก", n(r.requesterId)],
          ["วันที่ขอเบิก", fmtDateTime(r.requestedAt)],
          ["วัตถุประสงค์ / งาน", r.purpose],
          ["อยู่ในงาน", r.job ? `${r.job.docNo} ${r.job.name}` : "-"],
          ["ผู้อนุมัติ", n(r.approverId)],
          ["วันที่อนุมัติ", fmtDateTime(r.approvedAt)],
          ...(loan ? ([["กำหนดคืนอุปกรณ์", fmtDateTime(loan.dueAt)]] as [string, string][]) : []),
          ["หมายเหตุ", r.note ?? "-"],
        ]}
      />
      {r.items.length > 0 && (
        <PrintSection title="รายการวัสดุ">
          <PrintTable
            columns={[
              { label: "ที่", align: "center", className: "w-8" },
              { label: "รหัส", className: "w-28" },
              { label: "รายการ" },
              { label: "หน่วย", align: "center", className: "w-14" },
              { label: "ขอเบิก", align: "right", className: "w-16" },
              { label: "อนุมัติ", align: "right", className: "w-16" },
              { label: "จ่ายแล้ว", align: "right", className: "w-16" },
              { label: "รับคืน", align: "right", className: "w-16" },
            ]}
            rows={r.items.map((i, k) => [
              k + 1,
              <span key="c" className="font-mono">
                {i.material.code}
              </span>,
              i.material.name,
              i.material.unit.name,
              fmtNumber(i.requestedQty),
              fmtNumber(i.approvedQty),
              fmtNumber(i.issuedQty),
              fmtNumber(i.returnedQty),
            ])}
          />
        </PrintSection>
      )}
      {loan && (
        <PrintSection title="อุปกรณ์ที่ยืม">
          <PrintTable
            columns={[
              { label: "ที่", align: "center", className: "w-8" },
              { label: "รหัส", className: "w-28" },
              { label: "อุปกรณ์" },
              { label: "สภาพก่อนยืม", className: "w-20" },
              { label: "คืนเมื่อ", className: "w-32" },
              { label: "สภาพหลังคืน", className: "w-20" },
            ]}
            rows={loan.items.map((i, k) => [
              k + 1,
              <span key="c" className="font-mono">
                {i.equipment.code}
              </span>,
              i.equipment.name,
              CONDITION[i.conditionBefore]?.label ?? "-",
              i.returnedAt ? fmtDateTime(i.returnedAt) : i.isOut ? "ยังไม่คืน" : "-",
              i.conditionAfter ? (CONDITION[i.conditionAfter]?.label ?? "-") : "-",
            ])}
          />
        </PrintSection>
      )}
      {r.items.length > 0 && (
        <PrintSection title="การจ่ายวัสดุ (ธุรกรรมสต็อก)">
          <PrintTable
            empty="ยังไม่มีการจ่ายวัสดุ"
            columns={[
              { label: "วันเวลา", className: "w-36" },
              { label: "เลขที่ธุรกรรม", className: "w-32" },
              { label: "วัสดุ" },
              { label: "ประเภท", className: "w-20" },
              { label: "จำนวน", align: "right", className: "w-16" },
              { label: "ผู้จ่าย", className: "w-36" },
            ]}
            rows={r.ledger.map((t) => [
              fmtDateTime(t.occurredAt),
              <span key="t" className="font-mono">
                {t.txNo}
              </span>,
              t.material.code,
              STOCK_TX_TYPE[t.type]?.label ?? t.type,
              fmtNumber(t.qtyChange),
              n(t.performedById),
            ])}
          />
        </PrintSection>
      )}
      <PrintSection title="บิลค่าใช้จ่ายของงาน (สำรองจ่าย / ซื้อฉุกเฉิน)">
        <PrintTable
          empty="ไม่มีบิลค่าใช้จ่าย"
          columns={[
            { label: "วันที่จ่าย", className: "w-24" },
            { label: "ประเภท", className: "w-20" },
            { label: "รายละเอียด" },
            { label: "ร้านค้า / ผู้รับเงิน", className: "w-32" },
            { label: "เลขที่บิล", className: "w-24" },
            { label: "จำนวนเงิน", align: "right", className: "w-24" },
          ]}
          rows={r.expenses.map((e) => [fmtDay(e.paidAt), EXPENSE_KIND_LABEL[e.kind], e.description, e.vendor ?? "-", e.billNo ?? "-", fmtMoney(e.amount)])}
          footer={r.expenses.length ? ["", "", "รวมบิล", "", "", fmtMoney(cost.advance.plus(cost.emergency))] : undefined}
        />
      </PrintSection>
      <PrintSection title="สรุปค่าใช้จ่ายของงาน (บาท)">
        <PrintTable
          columns={[{ label: "รายการ" }, { label: "จำนวนเงิน", align: "right", className: "w-32" }]}
          rows={[
            ["วัสดุที่จ่าย (ราคาต่อหน่วย ณ วันที่จ่าย)", fmtMoney(cost.materials)],
            ["หัก วัสดุที่คืนเข้าคลัง", `− ${fmtMoney(cost.returned)}`],
            ["สำรองจ่าย", fmtMoney(cost.advance)],
            ["ซื้อฉุกเฉิน", fmtMoney(cost.emergency)],
          ]}
          footer={["รวมค่าใช้จ่ายของใบเบิกนี้", fmtMoney(cost.total)]}
        />
      </PrintSection>
      <PrintAttachments files={r.billFiles} title="รูปบิลค่าใช้จ่าย" />
      <PrintSection title="ประวัติสถานะ">
        <PrintHistory items={history} map={{ ...REQUISITION_STATUS, ...loanMap }} name={n} />
      </PrintSection>
    </PrintDocument>
  );
}
