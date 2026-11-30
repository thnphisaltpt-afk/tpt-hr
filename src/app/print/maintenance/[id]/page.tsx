import { repairTarget } from "@/lib/repair-target";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import { PrintAttachments, PrintHistory, PrintInfo, PrintSection, PrintTable } from "@/components/print-parts";
import { requireActor } from "@/lib/auth/current";
import { AppError } from "@/lib/errors";
import { fmtDateTime, fmtMoney, fmtNumber } from "@/lib/format";
import { COST_TYPE, EQUIPMENT_STATUS, MAINTENANCE_STATUS, URGENCY } from "@/lib/status-labels";
import { getMaintenanceDetail } from "@/services/maintenance";

export const metadata: Metadata = { title: "พิมพ์ใบแจ้งซ่อม" };

/** Repair order: the problem, what was done, every cost line, before/after photos and the status trail. */
export default async function PrintMaintenancePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("maintenance:create");
  const { id } = await params;
  const m = await getMaintenanceDetail(actor, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    if (e instanceof AppError && e.status === 403) redirect("/forbidden");
    throw e;
  });
  const n = (uid: string | null) => (uid ? (m.name.get(uid) ?? "-") : "ระบบ");

  return (
    <PrintDocument
      title="ใบแจ้งซ่อม / บันทึกการซ่อม"
      subtitle={
        <>
          เลขที่ <b className="font-mono">{m.docNo}</b> · สถานะ {MAINTENANCE_STATUS[m.status]?.label ?? m.status}
        </>
      }
      preparedBy={actor.fullName}
      backHref={`/maintenance/${m.id}`}
      signatures={["ผู้แจ้งซ่อม", "ผู้ซ่อม", "ผู้อนุมัติ / ผู้ตรวจรับงาน"]}
    >
      <PrintInfo
        rows={[
          [m.vehicle ? "รถ" : "อุปกรณ์", `${repairTarget(m).code} · ${repairTarget(m).name}`],
          [m.vehicle ? "ประเภท" : "ประเภทอุปกรณ์", m.equipment?.category.name ?? "ยานพาหนะ"],
          ["งาน", m.job ? `${m.job.docNo} · ${m.job.name}` : "-"],
          ["ผู้แจ้ง", n(m.reporterId)],
          ["วันที่แจ้ง", fmtDateTime(m.reportedAt)],
          ["ประเภทการซ่อม", m.repairType],
          ["ความเร่งด่วน", URGENCY[m.urgency]?.label ?? m.urgency],
          ["อาการเสีย", m.symptom],
          ["ผลต่อการใช้งาน", m.blocksUsage ? "ใช้งานไม่ได้ระหว่างซ่อม" : "ยังใช้งานได้"],
        ]}
      />
      <PrintSection title="การดำเนินการซ่อม">
        <PrintInfo
          rows={[
            ["ผู้รับผิดชอบ", m.technicianId ? n(m.technicianId) : "-"],
            ["ร้าน/ผู้รับจ้าง", m.vendorName ?? "-"],
            ["เริ่มซ่อม", fmtDateTime(m.startedAt)],
            ["ปิดงาน", fmtDateTime(m.completedAt)],
            ["รายละเอียดการซ่อม", m.repairDetail ?? "-"],
            ["อะไหล่ที่ใช้", m.partsUsed ?? "-"],
            ["สถานะอุปกรณ์หลังปิดงาน", m.equipmentStatusAfter ? (EQUIPMENT_STATUS[m.equipmentStatusAfter]?.label ?? m.equipmentStatusAfter) : "-"],
            ["หมายเหตุ", m.note ?? "-"],
          ]}
        />
      </PrintSection>
      <PrintSection title="ค่าใช้จ่าย">
        <PrintTable
          empty="ไม่มีค่าใช้จ่าย"
          columns={[
            { label: "ที่", align: "center", className: "w-8" },
            { label: "ประเภท", className: "w-24" },
            { label: "รายการ" },
            { label: "จำนวน", align: "right", className: "w-16" },
            { label: "ราคา/หน่วย", align: "right", className: "w-24" },
            { label: "จำนวนเงิน", align: "right", className: "w-24" },
          ]}
          rows={m.costs.map((c, k) => [k + 1, COST_TYPE[c.type] ?? c.type, c.description, fmtNumber(c.quantity), fmtMoney(c.unitCost), fmtMoney(c.amount)])}
          footer={
            m.costs.length
              ? ["", "", "รวม (ค่าแรง " + fmtMoney(m.laborCost) + " · อะไหล่ " + fmtMoney(m.partsCost) + " · อื่น " + fmtMoney(m.otherCost) + ")", "", "", fmtMoney(m.totalCost)]
              : undefined
          }
        />
      </PrintSection>
      <PrintSection title="ประวัติสถานะ">
        <PrintHistory items={m.history} map={MAINTENANCE_STATUS} name={n} />
      </PrintSection>
      <PrintAttachments files={m.attachments} title="รูปก่อน/หลังซ่อม และเอกสาร" />
    </PrintDocument>
  );
}
