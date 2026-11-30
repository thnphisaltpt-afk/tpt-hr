import type { Metadata } from "next";
import { Icon } from "@/components/ui/icon";
import { ButtonLink } from "@/components/ui/button";
import Link from "next/link";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FilterBar,
  FilterInput,
  FilterSelect,
} from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Thumb } from "@/components/ui/thumb";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { dateTimeInput, fmtDateTime, fmtMoney, fmtNumber } from "@/lib/format";
import { param, toQuery, type SearchParams } from "@/lib/search-params";
import { listFuel } from "@/services/vehicle";
import { FuelDialog } from "../fuel-dialog";
import { TripTabs } from "../trip-tabs";

export const metadata: Metadata = { title: "บิลน้ำมัน" };

export default async function FuelPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("vehicle:read");
  const sp = await searchParams;
  const [result, vehicles] = await Promise.all([
    listFuel(toQuery(sp)),
    prisma.vehicle.findMany({
      orderBy: { plateNo: "asc" },
      select: { id: true, plateNo: true, isActive: true },
    }),
  ]);
  const photos = await prisma.attachment.findMany({
    where: {
      module: "fuel",
      refId: { in: result.items.map((f) => f.id) },
      mimeType: { startsWith: "image/" },
    },
    select: { id: true, refId: true },
  });
  const photo = new Map(photos.map((p) => [p.refId, p.id]));
  const filtered = ["vehicleId", "from", "to"].some((k) => param(sp, k));

  return (
    <>
      <PageHeader
        title="เบิกรถและน้ำมัน"
        description="บิลน้ำมันทั้งหมด นับเป็นค่าสิ้นเปลืองในค่าใช้จ่ายประจำเดือน"
        actions={
          <>
            {can(actor, "report:read") && (
              <ButtonLink href="/reports/fuel-bills" variant="secondary">
                <Icon name="printer" size={16} /> พิมพ์รายงาน
              </ButtonLink>
            )}
            {can(actor, "vehicle:manage") && (
              <ButtonLink href="/vehicle-trips/fuel/import" variant="secondary">
                นำเข้าจาก Excel
              </ButtonLink>
            )}
            {can(actor, "vehicle:manage") && (
              <FuelDialog
                label="บิลน้ำมัน (ไม่ผูกใบเบิก)"
                vehicles={vehicles.filter((v) => v.isActive)}
                initial={{
                  vehicleId: param(sp, "vehicleId") ?? "",
                  filledAt: dateTimeInput(new Date()),
                  billNo: "",
                  liters: "",
                  amount: "",
                  station: "",
                  mileage: "",
                  note: "",
                }}
              />
            )}
          </>
        }
      />
      <TripTabs active="fuel" />
      <FilterBar basePath="/vehicle-trips/fuel">
        <FilterSelect
          label="รถ"
          name="vehicleId"
          defaultValue={param(sp, "vehicleId")}
          options={vehicles.map((v) => ({ value: v.id, label: v.plateNo }))}
        />
        <FilterInput
          label="เติมตั้งแต่"
          name="from"
          type="date"
          defaultValue={param(sp, "from")}
        />
        <FilterInput
          label="ถึง"
          name="to"
          type="date"
          defaultValue={param(sp, "to")}
        />
      </FilterBar>
      <div className="mb-3 grid gap-3 sm:grid-cols-3">
        <div className="card p-4">
          <p className="text-sm text-muted">จำนวนบิล</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {fmtNumber(result.total)}
          </p>
        </div>
        <div className="card p-4">
          <p className="text-sm text-muted">รวมลิตร</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {fmtNumber(result.totals.liters ?? 0, 2)}{" "}
            <span className="text-sm font-normal text-muted">ลิตร</span>
          </p>
        </div>
        <div className="card border-brand/50 p-4">
          <p className="text-sm text-muted">รวมค่าน้ำมัน</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-brand">
            {fmtMoney(result.totals.amount ?? 0)}{" "}
            <span className="text-sm font-normal text-muted">บาท</span>
          </p>
        </div>
      </div>
      <DataTable
        rows={result.items}
        rowKey={(f) => f.id}
        rowHref={(f) =>
          f.trip ? `/vehicle-trips/${f.trip.id}` : `/vehicles/${f.vehicleId}`
        }
        columns={[
          {
            header: "",
            cell: (f) => (
              <Thumb attachmentId={photo.get(f.id)} alt="รูปบิล" size={36} />
            ),
            hideBelow: "sm",
          },
          {
            header: "วันที่เติม",
            className: "whitespace-nowrap",
            cell: (f) => fmtDateTime(f.filledAt),
          },
          {
            header: "รถ",
            className: "whitespace-nowrap",
            cell: (f) => (
              <span className="font-medium">{f.vehicle.plateNo}</span>
            ),
          },
          {
            header: "เลขที่บิล",
            cell: (f) => (
              <span className="font-mono text-xs">{f.billNo || "-"}</span>
            ),
          },
          {
            header: "ลิตร",
            align: "right",
            cell: (f) => fmtNumber(f.liters, 2),
          },
          {
            header: "ราคา (บาท)",
            align: "right",
            cell: (f) => fmtMoney(f.amount),
          },
          { header: "ปั๊ม", cell: (f) => f.station || "-", hideBelow: "lg" },
          {
            header: "ใบเบิก / คนขับ",
            hideBelow: "md",
            cell: (f) =>
              f.trip ? (
                <span>
                  <Link
                    href={`/vehicle-trips/${f.trip.id}`}
                    className="font-mono text-xs text-brand hover:underline"
                  >
                    {f.trip.docNo}
                  </Link>
                  <span className="block text-xs text-muted">
                    {f.trip.driverName}
                  </span>
                </span>
              ) : (
                "-"
              ),
          },
        ]}
        empty={
          <EmptyState
            title={filtered ? "ไม่พบบิลน้ำมันที่ตรงกับตัวกรอง" : "ยังไม่มีบิลน้ำมัน"}
            description="บิลน้ำมันบันทึกได้ในหน้าใบเบิกรถแต่ละใบ"
          />
        }
      />
      <Pagination
        basePath="/vehicle-trips/fuel"
        params={Object.fromEntries(toQuery(sp))}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        pageSize={result.pageSize}
      />
    </>
  );
}
