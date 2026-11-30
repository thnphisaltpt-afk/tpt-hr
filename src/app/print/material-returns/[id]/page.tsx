import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import { PrintHistory, PrintInfo, PrintSection, PrintTable } from "@/components/print-parts";
import { requireActor } from "@/lib/auth/current";
import { AppError } from "@/lib/errors";
import { fmtDateTime, fmtNumber } from "@/lib/format";
import { MATERIAL_CONDITION, MATERIAL_RETURN_STATUS } from "@/lib/status-labels";
import { getMaterialReturnDetail } from "@/services/material-return";

export const metadata: Metadata = { title: "พิมพ์ใบคืนวัสดุ" };

/** Leftover material return: returned vs accepted quantity, condition, and what actually went back into stock. */
export default async function PrintMaterialReturnPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("return:create");
  const { id } = await params;
  const r = await getMaterialReturnDetail(actor, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    if (e instanceof AppError && e.status === 403) redirect("/forbidden");
    throw e;
  });
  const n = (uid: string | null) => (uid ? (r.name.get(uid) ?? "-") : "-");
  const stocked = new Map(r.ledger.map((t) => [t.refItemId, t.qtyChange]));

  return (
    <PrintDocument
      title="ใบคืนวัสดุเหลือใช้"
      subtitle={
        <>
          เลขที่ <b className="font-mono">{r.docNo}</b> · {r.requisition ? <>อ้างอิงใบเบิก <span className="font-mono">{r.requisition.docNo}</span></> : "ไม่อ้างอิงใบเบิก"} · สถานะ{" "}
          {MATERIAL_RETURN_STATUS[r.status]?.label ?? r.status}
        </>
      }
      preparedBy={actor.fullName}
      backHref={`/material-returns/${r.id}`}
      signatures={["ผู้คืน", "ผู้ตรวจรับ"]}
    >
      <PrintInfo
        rows={[
          ["ผู้คืน", n(r.returnerId)],
          ["วันที่คืน", fmtDateTime(r.returnedAt)],
          ["ผู้ตรวจรับ", n(r.inspectorId)],
          ["วันที่ตรวจรับ", fmtDateTime(r.inspectedAt)],
          ["หมายเหตุ", r.note ?? "-"],
        ]}
      />
      <PrintSection title="รายการวัสดุ">
        <PrintTable
          columns={[
            { label: "ที่", align: "center", className: "w-8" },
            { label: "รหัส", className: "w-28" },
            { label: "รายการ" },
            { label: "หน่วย", align: "center", className: "w-14" },
            { label: "เบิกเดิม", align: "right", className: "w-16" },
            { label: "ใช้ไป", align: "right", className: "w-16" },
            { label: "นำมาคืน", align: "right", className: "w-16" },
            { label: "รับจริง", align: "right", className: "w-16" },
            { label: "สภาพ", className: "w-20" },
            { label: "เข้าสต็อก", align: "right", className: "w-16" },
          ]}
          rows={r.items.map((i, k) => [
            k + 1,
            <span key="c" className="font-mono">
              {i.material.code}
            </span>,
            i.material.name,
            i.material.unit.name,
            fmtNumber(i.issuedQty),
            fmtNumber(i.usedQty),
            fmtNumber(i.returnQty),
            fmtNumber(i.acceptedQty),
            i.condition ? (MATERIAL_CONDITION[i.condition]?.label ?? i.condition) : "",
            stocked.has(i.id) ? fmtNumber(stocked.get(i.id)!) : "-",
          ])}
        />
      </PrintSection>
      <PrintSection title="ประวัติสถานะ">
        <PrintHistory items={r.history} map={MATERIAL_RETURN_STATUS} name={n} />
      </PrintSection>
    </PrintDocument>
  );
}
