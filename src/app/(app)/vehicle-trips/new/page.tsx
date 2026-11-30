import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { dateTimeInput } from "@/lib/format";
import { param, type SearchParams } from "@/lib/search-params";
import { openJobOptions } from "@/services/job";
import { currentMileages } from "@/services/vehicle";
import { TripForm } from "./trip-form";

export const metadata: Metadata = { title: "เบิกรถ" };

export default async function NewTripPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("vehicle:use");
  const sp = await searchParams;
  const [vehicles, jobs] = await Promise.all([
    prisma.vehicle.findMany({
      where: { isActive: true },
      orderBy: { plateNo: "asc" },
      include: { trips: { where: { status: "OUT" }, select: { docNo: true } } },
    }),
    openJobOptions(),
  ]);
  const jobId = param(sp, "jobId");
  const copyId = param(sp, "copy");
  const [miles, lastTrips, src] = await Promise.all([
    currentMileages(vehicles.map((v) => v.id)),
    prisma.vehicleTrip.findMany({
      where: {
        vehicleId: { in: vehicles.map((v) => v.id) },
        status: { not: "CANCELLED" },
      },
      orderBy: { departAt: "desc" },
      distinct: ["vehicleId"],
      select: { vehicleId: true, driverName: true },
    }),
    copyId ? prisma.vehicleTrip.findUnique({ where: { id: copyId } }) : null,
  ]);
  const lastDriver = new Map(lastTrips.map((t) => [t.vehicleId, t.driverName]));
  const copyFrom =
    src && (src.requesterId === actor.id || can(actor, "vehicle:manage"))
      ? {
          docNo: src.docNo,
          vehicleId: vehicles.some((v) => v.id === src.vehicleId)
            ? src.vehicleId
            : "",
          driverName: src.driverName,
          purpose: src.purpose,
          destination: src.destination ?? "",
          advanceAmount: src.advanceAmount.toString(),
          note: src.note ?? "",
          jobId: jobs.some((j) => j.id === src.jobId) ? (src.jobId ?? "") : "",
        }
      : undefined;
  return (
    <>
      <PageHeader
        title={copyFrom ? `เบิกรถ (ทำซ้ำจาก ${copyFrom.docNo})` : "เบิกรถ"}
        description="บันทึกการใช้รถ คนขับ และเงินสำรองจ่าย หลังบันทึกแล้วจะเพิ่มรูปและบิลน้ำมันได้ในหน้าใบเบิก"
      />
      <TripForm
        vehicles={vehicles.map((v) => ({
          id: v.id,
          label: [v.plateNo, v.brand, v.model].filter(Boolean).join(" "),
          busy: v.trips[0]?.docNo ?? null,
          mileage: miles.get(v.id) ?? null,
          lastDriver: lastDriver.get(v.id) ?? null,
        }))}
        defaultVehicleId={param(sp, "vehicleId")}
        defaultDriver={actor.fullName}
        now={dateTimeInput(new Date())}
        jobs={jobs}
        defaultJobId={jobs.some((j) => j.id === jobId) ? jobId : undefined}
        copyFrom={copyFrom}
      />
    </>
  );
}
