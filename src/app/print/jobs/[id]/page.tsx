import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import { PrintInfo, PrintSection, PrintTable } from "@/components/print-parts";
import { requireActor } from "@/lib/auth/current";
import { AppError } from "@/lib/errors";
import { fmtDate, fmtDateTime, fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { JOB_STATUS, MAINTENANCE_STATUS, REQUISITION_STATUS, VEHICLE_TRIP_STATUS } from "@/lib/status-labels";
import { getJobSummary } from "@/services/job";
import { EXPENSE_KIND_LABEL } from "@/services/requisition-expense";

export const metadata: Metadata = { title: "พิมพ์สรุปงาน" };

const dash = (v: { isZero(): boolean; toString(): string }) => (v.isZero() ? "-" : fmtMoney(v.toString()));

/** Job summary on A4: every requisition and vehicle trip of the job with its cost, the totals, materials used and bills. */
export default async function PrintJobPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("requisition:read_all");
  const { id } = await params;
  const s = await getJobSummary(actor, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const { job, total } = s;

  return (
    <PrintDocument
      title="สรุปค่าใช้จ่ายงาน"
      subtitle={
        <>
          เลขที่งาน <b className="font-mono">{job.docNo}</b> · {JOB_STATUS[job.status]?.label}
        </>
      }
      preparedBy={actor.fullName}
      backHref={`/jobs/${job.id}`}
      signatures={["ผู้จัดทำ", "ผู้ตรวจสอบ", "ผู้อนุมัติ"]}
    >
      <PrintInfo
        rows={[
          ["ชื่องาน", job.name],
          ["สถานที่", job.location ?? "-"],
          ["ลูกค้า / หน่วยงาน", job.customer ?? "-"],
          ["ช่วงเวลา", `${fmtDay(job.startDate)} – ${job.endDate ? fmtDay(job.endDate) : "ปัจจุบัน"}`],
          ["จำนวนเอกสาร", `ใบเบิก ${s.requisitions.length} ใบ · ใบเบิกรถ ${s.trips.length} ใบ (${s.workDays} วัน)`],
          ["ปิดงานเมื่อ", job.closedAt ? fmtDateTime(job.closedAt) : "-"],
          ["รายละเอียด", job.description ?? "-"],
        ]}
      />
      <PrintSection title="ใบเบิกในงาน และค่าใช้จ่ายแต่ละครั้ง">
        <PrintTable
          empty="ยังไม่มีใบเบิกในงานนี้"
          columns={[
            { label: "ที่", align: "center", className: "w-8" },
            { label: "วันที่", className: "w-24" },
            { label: "ใบเบิก / วัตถุประสงค์" },
            { label: "วัสดุ", align: "right", className: "w-20" },
            { label: "คืน", align: "right", className: "w-20" },
            { label: "สำรองจ่าย", align: "right", className: "w-20" },
            { label: "ซื้อฉุกเฉิน", align: "right", className: "w-20" },
            { label: "รวม", align: "right", className: "w-24" },
          ]}
          rows={s.requisitions.map((r, k) => [
            k + 1,
            fmtDate(r.requestedAt),
            <span key="d">
              <span className="font-mono">{r.docNo}</span> ({REQUISITION_STATUS[r.status]?.label ?? r.status}) {r.purpose}
            </span>,
            dash(r.cost.materials),
            r.cost.returned.isZero() ? "-" : `−${fmtMoney(r.cost.returned)}`,
            dash(r.cost.advance),
            dash(r.cost.emergency),
            fmtMoney(r.cost.total),
          ])}
          footer={["", "", "รวมใบเบิก", dash(total.materials), total.returned.isZero() ? "-" : `−${fmtMoney(total.returned)}`, dash(total.advance), dash(total.emergency), <b key="t">{fmtMoney(total.total.minus(total.fuel).minus(total.repair))}</b>]}
        />
      </PrintSection>
      {s.trips.length > 0 && (
        <PrintSection title="ใบเบิกรถในงาน และค่าใช้จ่ายรถ">
          <PrintTable
            columns={[
              { label: "ที่", align: "center", className: "w-8" },
              { label: "วันที่ออก", className: "w-24" },
              { label: "ใบเบิกรถ / รถ / คนขับ" },
              { label: "ระยะทาง", align: "right", className: "w-20" },
              { label: "เงินสำรอง / ใช้จริง", align: "right", className: "w-28" },
              { label: "ลิตร", align: "right", className: "w-16" },
              { label: "ค่าใช้จ่าย", align: "right", className: "w-24" },
            ]}
            rows={s.trips.map((t, k) => [
              k + 1,
              fmtDate(t.departAt),
              <span key="d">
                <span className="font-mono">{t.docNo}</span> ({VEHICLE_TRIP_STATUS[t.status]?.label ?? t.status}) {t.plateNo} · {t.driverName}
              </span>,
              t.distance != null ? `${fmtNumber(t.distance)} กม.` : "-",
              t.advanceAmount.isZero() ? "-" : `${fmtMoney(t.advanceAmount)}${t.advanceUsed != null ? ` / ${fmtMoney(t.advanceUsed)}` : ""}`,
              t.fuelCount ? fmtNumber(t.fuelLiters) : "-",
              dash(t.cost),
            ])}
            footer={["", "", "รวมใบเบิกรถ (ยอดใช้จริง หรือบิลน้ำมัน ถ้ามากกว่า)", "", dash(s.advanceTotal), "", <b key="f">{fmtMoney(total.fuel)}</b>]}
          />
        </PrintSection>
      )}
      <PrintSection title="วัสดุที่ใช้ในงาน (รวมทุกใบเบิก)">
        <PrintTable
          empty="ยังไม่มีการจ่ายวัสดุ"
          columns={[
            { label: "รหัส", className: "w-28" },
            { label: "วัสดุ" },
            { label: "หน่วย", align: "center", className: "w-14" },
            { label: "จ่าย", align: "right", className: "w-16" },
            { label: "คืน", align: "right", className: "w-16" },
            { label: "ใช้จริง", align: "right", className: "w-16" },
            { label: "มูลค่า (บาท)", align: "right", className: "w-24" },
          ]}
          rows={s.materials.map((m) => [<span key="c" className="font-mono">{m.code}</span>, m.name, m.unit, fmtNumber(m.issued), fmtNumber(m.returned), fmtNumber(m.net), fmtMoney(m.value)])}
        />
      </PrintSection>
      <PrintSection title="บิลค่าใช้จ่ายของงาน (สำรองจ่าย / ซื้อฉุกเฉิน)">
        <PrintTable
          empty="ไม่มีบิลค่าใช้จ่าย"
          columns={[
            { label: "วันที่จ่าย", className: "w-24" },
            { label: "ประเภท", className: "w-20" },
            { label: "รายละเอียด" },
            { label: "ใบเบิก", className: "w-28" },
            { label: "จำนวนเงิน", align: "right", className: "w-24" },
          ]}
          rows={s.bills.map((b) => [fmtDay(b.paidAt), EXPENSE_KIND_LABEL[b.kind], [b.description, b.vendor, b.billNo && `บิล ${b.billNo}`].filter(Boolean).join(" · "), <span key="r" className="font-mono">{b.requisitionDocNo}</span>, fmtMoney(b.amount)])}
          footer={s.bills.length ? ["", "", "รวมบิล", "", fmtMoney(s.billTotal)] : undefined}
        />
      </PrintSection>
      {s.repairs.length > 0 && (
        <PrintSection title="งานซ่อมในงาน และค่าซ่อม">
          <PrintTable
            columns={[
              { label: "ที่", align: "center", className: "w-8" },
              { label: "วันที่แจ้ง", className: "w-24" },
              { label: "ใบแจ้งซ่อม / อุปกรณ์หรือรถ / อาการ" },
              { label: "ค่าแรง", align: "right", className: "w-20" },
              { label: "อะไหล่", align: "right", className: "w-20" },
              { label: "อื่น ๆ", align: "right", className: "w-20" },
              { label: "รวม", align: "right", className: "w-24" },
            ]}
            rows={s.repairs.map((m, k) => [
              k + 1,
              fmtDate(m.reportedAt),
              <span key="d">
                <span className="font-mono">{m.docNo}</span> ({MAINTENANCE_STATUS[m.status]?.label ?? m.status}) {m.target} · {m.symptom}
              </span>,
              dash(m.labor),
              dash(m.parts),
              dash(m.other),
              dash(m.cost),
            ])}
            footer={["", "", "รวมค่าซ่อม (รวมอะไหล่ที่เบิกจากคลัง)", "", "", "", <b key="r">{fmtMoney(total.repair)}</b>]}
          />
        </PrintSection>
      )}
      <PrintSection title="สรุปค่าใช้จ่ายทั้งงาน">
        <PrintTable
          columns={[{ label: "รายการ" }, { label: "จำนวนเงิน (บาท)", align: "right", className: "w-36" }]}
          rows={[
            ["วัสดุที่จ่าย", fmtMoney(total.materials)],
            ["หัก วัสดุที่คืนเข้าคลัง", total.returned.isZero() ? "-" : `−${fmtMoney(total.returned)}`],
            ["สำรองจ่าย", fmtMoney(total.advance)],
            ["ซื้อฉุกเฉิน", fmtMoney(total.emergency)],
            ["ค่าน้ำมัน / ค่าใช้จ่ายรถ (ใบเบิกรถ)", fmtMoney(total.fuel)],
            ["ค่าซ่อม (ใบแจ้งซ่อมของงาน)", fmtMoney(total.repair)],
          ]}
          footer={[<b key="l">รวมค่าใช้จ่ายทั้งงาน</b>, <b key="v">{fmtMoney(total.total)}</b>]}
        />
      </PrintSection>
    </PrintDocument>
  );
}
