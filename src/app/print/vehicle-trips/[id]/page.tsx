import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import { PrintAttachments, PrintInfo, PrintSection, PrintTable } from "@/components/print-parts";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtMoney, fmtNumber } from "@/lib/format";
import { VEHICLE_TRIP_STATUS } from "@/lib/status-labels";
import { getTripDetail } from "@/services/vehicle";

export const metadata: Metadata = { title: "พิมพ์ใบเบิกรถ" };

/** One vehicle trip as evidence: driver, mileage, cash advance settlement, fuel bills and their photos. */
export default async function PrintTripPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("vehicle:read");
  const { id } = await params;
  const t = await getTripDetail(id);
  if (!t) notFound();
  const files = await prisma.attachment.findMany({ where: { module: { in: ["vehicle_trip", "fuel"] }, refId: { in: [t.id, ...t.fuels.map((f) => f.id)] } }, orderBy: { createdAt: "asc" } });
  const { used, balance } = t.settlement;

  return (
    <PrintDocument
      title="ใบเบิกรถ"
      subtitle={
        <>
          เลขที่ <b className="font-mono">{t.docNo}</b> · สถานะ {VEHICLE_TRIP_STATUS[t.status]?.label}
        </>
      }
      preparedBy={actor.fullName}
      backHref={`/vehicle-trips/${t.id}`}
      signatures={["ผู้เบิก", "ผู้อนุมัติ", "ผู้รับคืนรถ"]}
    >
      <PrintInfo
        rows={[
          ["รถ", [t.vehicle.plateNo, t.vehicle.province, t.vehicle.brand, t.vehicle.model].filter(Boolean).join(" ")],
          ["คนขับ", t.driverName],
          ["วัตถุประสงค์", t.purpose],
          ["ปลายทาง", t.destination ?? "-"],
          ["วันเวลาออก", fmtDateTime(t.departAt)],
          ["วันเวลาคืน", fmtDateTime(t.returnedAt)],
          ["เลขไมล์ออก / คืน", `${t.startMileage != null ? fmtNumber(t.startMileage) : "-"} / ${t.endMileage != null ? fmtNumber(t.endMileage) : "-"}`],
          ["หมายเหตุ", t.cancelReason ? `ยกเลิก: ${t.cancelReason}` : (t.note ?? "-")],
        ]}
      />
      <PrintSection title="บิลน้ำมัน">
        <PrintTable
          columns={[
            { label: "ที่", align: "center", className: "w-8" },
            { label: "วันเวลาที่เติม", className: "w-32" },
            { label: "เลขที่บิล" },
            { label: "ปั๊ม" },
            { label: "ลิตร", align: "right", className: "w-20" },
            { label: "บาท/ลิตร", align: "right", className: "w-20" },
            { label: "ราคา", align: "right", className: "w-24" },
          ]}
          rows={t.fuels.map((f, k) => [
            k + 1,
            fmtDateTime(f.filledAt),
            f.billNo ?? "-",
            f.station ?? "-",
            fmtNumber(f.liters, 3),
            Number(f.liters) > 0 ? fmtMoney(Number(f.amount) / Number(f.liters)) : "-",
            fmtMoney(f.amount),
          ])}
          footer={["", "รวม", "", "", fmtNumber(t.fuelLiters, 3), "", fmtMoney(t.fuelAmount)]}
          empty="ไม่มีบิลน้ำมัน"
        />
      </PrintSection>
      <PrintSection title="เงินสำรองจ่าย">
        <table className="w-80 border-collapse text-[12px]">
          <tbody>
            {[
              ["เบิกสำรองจ่าย", fmtMoney(t.advanceAmount)],
              ["ใช้จริง", used != null ? fmtMoney(used) : "รอคืนรถ"],
              ...(balance != null ? [[balance.isNegative() ? "บริษัทจ่ายเพิ่ม" : "คืนเงินบริษัท", fmtMoney(balance.abs())]] : []),
            ].map(([k, v], i, all) => (
              <tr key={k} className={i === all.length - 1 ? "border-t-2 border-black font-bold" : "border-b border-gray-300"}>
                <td className="py-0.5">{k}</td>
                <td className="py-0.5 text-right">{v} บาท</td>
              </tr>
            ))}
          </tbody>
        </table>
      </PrintSection>
      <PrintAttachments files={files} title="รูปบิลน้ำมันและหลักฐานแนบ" />
    </PrintDocument>
  );
}
