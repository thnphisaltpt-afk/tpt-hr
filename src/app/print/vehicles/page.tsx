import type { Metadata } from "next";
import { PrintDocument } from "@/components/print-document";
import { PrintTable } from "@/components/print-parts";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { listVehicles } from "@/services/vehicle";
import { fmtDay } from "@/lib/format";
import { REMINDER_LABEL } from "@/lib/vehicle-reminders";

export const metadata: Metadata = { title: "พิมพ์ทะเบียนรถยนต์" };

/** The whole vehicle register on A4 portrait, with a photo of each car (v1.52: details combined into fewer columns). */
export default async function PrintVehiclesPage() {
  const actor = await requireActor("vehicle:read");
  const [vehicles, photos] = await Promise.all([
    listVehicles(),
    prisma.attachment.findMany({
      where: { module: "vehicle", kind: "image" },
      orderBy: { createdAt: "asc" },
      select: { refId: true, id: true },
    }),
  ]);
  const photo = new Map<string, string>();
  for (const p of photos)
    if (p.refId && !photo.has(p.refId)) photo.set(p.refId, p.id);

  // no car has a photo yet: leave the photo column out
  const withPhoto = vehicles.some((v) => photo.has(v.id));
  const drop = <T,>(cells: T[]) => (withPhoto ? cells : cells.filter((_, k) => k !== 1));
  return (
    <PrintDocument
      title="ทะเบียนรถยนต์"
      subtitle={`จำนวน ${vehicles.length} คัน`}
      preparedBy={actor.fullName}
      backHref="/vehicles"
      signatures={["ผู้จัดทำ", "ผู้ตรวจสอบ"]}
    >
      <PrintTable
        columns={drop([
          { label: "ที่", align: "center", className: "w-7" },
          { label: "รูป", className: "w-[22mm]" },
          { label: "ทะเบียน", className: "w-[30mm]" },
          { label: "รถ" },
          { label: "หน่วยงานที่ดูแล", className: "w-[26mm]" },
          { label: "ภาษี / พ.ร.บ. / ประกัน / เช็กระยะ", className: "w-[44mm]" },
          { label: "สถานะ", className: "w-[22mm]" },
        ])}
        rows={vehicles.map((v, i) => drop([
          i + 1,
          photo.get(v.id) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/attachments/${photo.get(v.id)}`} alt="" className="h-[14mm] w-[20mm] object-cover" />
          ) : (
            <span className="text-gray-500">-</span>
          ),
          <span key="p" className="font-semibold">
            {v.plateNo}
            {v.province && <span className="block text-[10px] font-normal text-gray-600">{v.province}</span>}
          </span>,
          <span key="v">
            {[v.vehicleType, [v.brand, v.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ") || "-"}
            <span className="block text-[10px] text-gray-600">
              {[v.color && `สี${v.color}`, v.year && `ปี ${v.year}`, v.fuelType].filter(Boolean).join(" · ") || ""}
            </span>
          </span>,
          v.department?.name ?? "-",
          v.reminders.length ? (
            <span className="text-[10.5px] leading-snug">
              {v.reminders.map((r) => (
                <span key={r.kind} className={`block ${r.state !== "ok" ? "font-semibold" : ""}`}>
                  {r.state !== "ok" ? "⚠ " : ""}
                  {REMINDER_LABEL[r.kind]} {r.dueAt ? fmtDay(r.dueAt) : ""}{" "}
                  {r.kind === "SERVICE" || r.state !== "ok" ? `(${r.text})` : ""}
                </span>
              ))}
            </span>
          ) : (
            "-"
          ),
          !v.isActive ? "เลิกใช้งาน" : v.currentTrip ? (
            <span key="s">
              ใช้งาน<span className="block text-[10px] text-gray-600">{v.currentTrip.driverName}</span>
            </span>
          ) : (
            "ว่าง"
          ),
        ]))}
        empty="ยังไม่มีรถยนต์"
      />
    </PrintDocument>
  );
}
