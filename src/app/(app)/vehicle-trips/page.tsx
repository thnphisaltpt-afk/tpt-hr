import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { backdatedAt } from "@/lib/backdated";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Kpi } from "@/components/ui/command";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FilterBar,
  FilterInput,
  FilterSelect,
} from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtMoney, fmtNumber } from "@/lib/format";
import { param, toQuery, type SearchParams } from "@/lib/search-params";
import { VEHICLE_TRIP_STATUS } from "@/lib/status-labels";
import { monthRange, tzParts } from "@/lib/time";
import { listTrips, listVehicles } from "@/services/vehicle";
import { TripTabs } from "./trip-tabs";

export const metadata: Metadata = { title: "เบิกรถและน้ำมัน" };

export default async function VehicleTripsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("vehicle:read");
  const sp = await searchParams;
  const now = tzParts(new Date());
  const month = monthRange(now.year, now.month);
  const [result, vehicles, fleet, photos, fuel, monthTrips, lastTrips] =
    await Promise.all([
      listTrips(toQuery(sp)),
      prisma.vehicle.findMany({
        orderBy: { plateNo: "asc" },
        select: { id: true, plateNo: true },
      }),
      listVehicles(),
      prisma.attachment.findMany({
        where: { module: "vehicle", kind: "image" },
        orderBy: { createdAt: "asc" },
        select: { refId: true, id: true },
      }),
      prisma.fuelRecord.aggregate({
        _sum: { liters: true, amount: true },
        where: { filledAt: { gte: month.start, lt: month.end } },
      }),
      prisma.vehicleTrip.findMany({
        where: {
          status: "RETURNED",
          returnedAt: { gte: month.start, lt: month.end },
        },
        select: {
          startMileage: true,
          endMileage: true,
          fuels: { select: { liters: true } },
        },
      }),
      prisma.vehicleTrip.findMany({
        where: { status: { not: "CANCELLED" } },
        orderBy: { departAt: "desc" },
        distinct: ["vehicleId"],
        select: { vehicleId: true, startMileage: true, endMileage: true },
      }),
    ]);
  const filtered = ["q", "status", "vehicleId", "from", "to"].some((k) =>
    param(sp, k),
  );
  const cover = new Map<string, string>();
  for (const p of photos)
    if (p.refId && !cover.has(p.refId)) cover.set(p.refId, p.id);
  const mileage = new Map(
    lastTrips.map((t) => [t.vehicleId, t.endMileage ?? t.startMileage]),
  );
  const active = fleet.filter((v) => v.isActive);
  const out = active.filter((v) => v.currentTrip);
  const readyCount = active.length - out.length;
  const types = [
    ...active.reduce(
      (m, v) =>
        m.set(
          v.vehicleType || "ไม่ระบุ",
          (m.get(v.vehicleType || "ไม่ระบุ") ?? 0) + 1,
        ),
      new Map<string, number>(),
    ),
  ];
  // Kilometres per litre, only from returned trips this month that have both mileages and fuel bills.
  const measured = monthTrips.flatMap((t) => {
    const litres = t.fuels.reduce((n, f) => n + Number(f.liters), 0);
    return t.startMileage != null && t.endMileage != null && litres > 0
      ? [{ km: t.endMileage - t.startMileage, litres }]
      : [];
  });
  const usedLitres = measured.reduce((n, t) => n + t.litres, 0);
  const kmPerLitre = usedLitres
    ? measured.reduce((n, t) => n + t.km, 0) / usedLitres
    : null;
  const view = param(sp, "fleet");
  const cards = (
    view === "ready"
      ? active.filter((v) => !v.currentTrip)
      : view === "out"
        ? out
        : active
  ).slice(0, 6);
  const fleetLink = (f?: string) => {
    const q = toQuery(sp);
    if (f) q.set("fleet", f);
    else q.delete("fleet");
    const s = q.toString();
    return s ? `/vehicle-trips?${s}` : "/vehicle-trips";
  };
  const canUse = can(actor, "vehicle:use");

  return (
    <>
      <PageHeader
        title="เบิกรถและน้ำมัน"
        description="ใบเบิกรถ คนขับ เงินสำรองจ่าย และบิลน้ำมันของแต่ละเที่ยว"
        help="ค่าน้ำมันทุกบิลถูกนับเป็นค่าสิ้นเปลืองในหน้าค่าใช้จ่ายประจำเดือน ตามวันที่เติมในบิล"
        actions={
          <>
            {can(actor, "report:read") && (
              <ButtonLink href="/reports/vehicle-trips" variant="secondary">
                <Icon name="printer" size={16} /> พิมพ์รายงาน
              </ButtonLink>
            )}
            {canUse && (
              <ButtonLink href="/vehicle-trips/new">
                <Icon name="plus" size={16} /> เบิกรถ
              </ButtonLink>
            )}
          </>
        }
      />
      <TripTabs active="trips" />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          href="/vehicles"
          label="ยานพาหนะในสังกัด"
          value={fmtNumber(active.length)}
          unit="คัน"
          icon="vehicle"
          tone="info"
          hint={
            types.map(([t, n]) => `${t} ${n}`).join(" · ") || "ยังไม่มีรถในทะเบียน"
          }
        />
        <Kpi
          label="สถานะพร้อมใช้งาน"
          value={`${fmtNumber(readyCount)} / ${fmtNumber(active.length)}`}
          unit="คัน"
          icon="check"
          tone="success"
          accent="success"
          colorValue
          hint={`ออกปฏิบัติการ ${fmtNumber(out.length)} คัน`}
        />
        <Kpi
          label="ปริมาณน้ำมันเดือนนี้"
          value={fmtNumber(Number(fuel._sum.liters ?? 0), 0)}
          unit="ลิตร"
          icon="fuel"
          tone="warning"
          hint={
            kmPerLitre != null
              ? `เฉลี่ย ${fmtNumber(kmPerLitre, 1)} กม./ลิตร`
              : "ยังไม่มีเที่ยวที่คำนวณอัตราสิ้นเปลืองได้"
          }
        />
        <Kpi
          href="/vehicle-trips/fuel"
          label="ค่าน้ำมันเดือนนี้"
          value={fmtMoney(fuel._sum.amount ?? 0)}
          unit="บาท"
          icon="expense"
          tone="brand"
          hint="ตามวันที่เติมในบิล"
        />
      </div>

      <section className="mb-4" aria-labelledby="fleet-title">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2
            id="fleet-title"
            className="flex items-center gap-2 text-[15px] font-semibold"
          >
            <span
              className="h-2 w-2 rounded-full bg-brand"
              aria-hidden="true"
            />{" "}
            ทะเบียนยานพาหนะและสถานะการวิ่ง
            <span className="rounded-full border border-line bg-surface px-2 py-px text-[11px] font-medium text-muted">
              {active.length} คันในระบบ
            </span>
          </h2>
          <nav
            aria-label="กรองรถ"
            className="inline-flex gap-1 rounded-lg border border-line bg-panel p-1 text-xs"
          >
            {[
              { key: undefined, label: `ทั้งหมด (${active.length})` },
              { key: "ready", label: `พร้อมใช้ (${readyCount})` },
              { key: "out", label: `ติดภารกิจ (${out.length})` },
            ].map((t) => (
              <Link
                key={t.label}
                href={fleetLink(t.key)}
                scroll={false}
                aria-current={
                  view === t.key || (!view && !t.key) ? "true" : undefined
                }
                className={cn(
                  "rounded px-2.5 py-1 font-medium",
                  view === t.key || (!view && !t.key)
                    ? "bg-brand-soft font-semibold text-brand-ink"
                    : "text-muted hover:text-fg",
                )}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        </div>
        {cards.length === 0 ? (
          <p className="card p-8 text-center text-sm text-muted">
            ไม่มีรถในมุมมองนี้
          </p>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {cards.map((v) => {
              const miles = mileage.get(v.id);
              return (
                <li
                  key={v.id}
                  className="card spot flex flex-col overflow-hidden"
                >
                  <div className="relative aspect-[16/8] bg-surface-2">
                    {cover.get(v.id) ? (
                      // eslint-disable-next-line @next/next/no-img-element -- served by the permission-checked attachments API
                      <img
                        src={`/api/attachments/${cover.get(v.id)}`}
                        alt={v.plateNo}
                        loading="lazy"
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                    ) : (
                      <span className="absolute inset-0 flex items-center justify-center text-line-strong">
                        <Icon name="vehicle" size={52} />
                      </span>
                    )}
                    <span className="absolute left-2.5 top-2.5">
                      {v.currentTrip ? (
                        <Badge tone="info">ติดภารกิจ</Badge>
                      ) : (
                        <Badge tone="success">พร้อมใช้งาน</Badge>
                      )}
                    </span>
                    <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-slate-900/80 to-transparent px-3 pb-2 pt-8 text-white">
                      <span className="min-w-0">
                        <span className="block font-mono text-sm font-bold">
                          {v.plateNo}
                          {v.province ? ` ${v.province}` : ""}
                        </span>
                        <span className="block truncate text-xs">
                          {[v.brand, v.model].filter(Boolean).join(" ") || "-"}
                        </span>
                      </span>
                      {v.vehicleType && (
                        <span className="shrink-0 rounded bg-brand px-1.5 py-0.5 text-[11px] font-semibold">
                          {v.vehicleType}
                        </span>
                      )}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-2 p-3 text-[12.5px]">
                    <div className="rounded border border-line bg-surface px-2.5 py-1.5">
                      <dt className="text-[11px] text-muted">
                        {v.currentTrip ? "ผู้ใช้งานปัจจุบัน" : "หน่วยงานที่ดูแล"}
                      </dt>
                      <dd className="truncate font-medium">
                        {v.currentTrip?.driverName ?? v.department?.name ?? "-"}
                      </dd>
                    </div>
                    <div className="rounded border border-line bg-surface px-2.5 py-1.5">
                      <dt className="text-[11px] text-muted">เลขไมล์ล่าสุด</dt>
                      <dd className="font-mono font-medium">
                        {miles != null ? `${fmtNumber(miles)} กม.` : "-"}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-auto grid grid-cols-2 gap-2 px-3 pb-3">
                    <Link
                      href={`/vehicles/${v.id}`}
                      className={buttonClass("secondary", "sm")}
                    >
                      ดูประวัติรถ
                    </Link>
                    {v.currentTrip ? (
                      <Link
                        href={`/vehicle-trips/${v.currentTrip.id}`}
                        className={buttonClass("secondary", "sm")}
                      >
                        เปิดใบเบิก / คืนรถ
                      </Link>
                    ) : canUse ? (
                      <Link
                        href={`/vehicle-trips/new?vehicleId=${v.id}`}
                        className={buttonClass("primary", "sm")}
                      >
                        เบิกรถคันนี้
                      </Link>
                    ) : (
                      <span />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {active.length > 6 && cards.length === 6 && (
          <p className="mt-2 text-right text-xs">
            <Link
              href="/vehicles"
              className="font-medium text-brand-ink hover:underline"
            >
              ดูรถทั้งหมด {active.length} คัน
            </Link>
          </p>
        )}
      </section>

      <h2 className="mb-3 text-[15px] font-semibold">บันทึกการเบิกรถล่าสุด</h2>
      <FilterBar basePath="/vehicle-trips">
        <FilterInput
          label="เลขที่ ทะเบียน คนขับ"
          name="q"
          defaultValue={param(sp, "q")}
          placeholder="เช่น VT-2026-0001"
        />
        <FilterSelect
          label="รถ"
          name="vehicleId"
          defaultValue={param(sp, "vehicleId")}
          options={vehicles.map((v) => ({ value: v.id, label: v.plateNo }))}
        />
        <FilterSelect
          label="สถานะ"
          name="status"
          defaultValue={param(sp, "status")}
          options={Object.entries(VEHICLE_TRIP_STATUS).map(([value, s]) => ({
            value,
            label: s.label,
          }))}
        />
        <FilterInput
          label="ออกตั้งแต่"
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
      <DataTable
        rows={result.items}
        rowKey={(t) => t.id}
        rowHref={(t) => `/vehicle-trips/${t.id}`}
        columns={[
          {
            header: "เลขที่",
            className: "whitespace-nowrap",
            cell: (t) => (
              <>
                <Link
                  href={`/vehicle-trips/${t.id}`}
                  className="font-mono text-brand hover:underline"
                >
                  {t.docNo}
                </Link>
                <BackdatedBadge
                  show={backdatedAt(t.departAt, t.createdAt)}
                  at={t.departAt}
                  keyedAt={t.createdAt}
                  className="ml-2"
                />
              </>
            ),
          },
          {
            header: "รถ",
            className: "whitespace-nowrap",
            cell: (t) => (
              <span className="font-medium">{t.vehicle.plateNo}</span>
            ),
          },
          { header: "คนขับ", cell: (t) => t.driverName },
          {
            header: "วัตถุประสงค์",
            className: "min-w-[10rem]",
            cell: (t) => t.purpose,
            hideBelow: "lg",
          },
          {
            header: "วันเวลาออก",
            className: "whitespace-nowrap",
            cell: (t) => fmtDateTime(t.departAt),
            hideBelow: "md",
          },
          {
            header: "ไมล์ก่อน → หลัง",
            align: "right",
            className: "whitespace-nowrap font-mono text-xs",
            cell: (t) =>
              `${t.startMileage != null ? fmtNumber(t.startMileage) : "-"} → ${t.endMileage != null ? fmtNumber(t.endMileage) : "-"}`,
            hideBelow: "xl",
          },
          {
            header: "ระยะทาง",
            align: "right",
            className: "whitespace-nowrap",
            cell: (t) =>
              t.startMileage != null && t.endMileage != null ? (
                <span className="font-mono text-xs text-success">
                  +{fmtNumber(t.endMileage - t.startMileage)} กม.
                </span>
              ) : (
                "-"
              ),
            hideBelow: "lg",
          },
          {
            header: "สำรองจ่าย",
            align: "right",
            cell: (t) => fmtMoney(t.advanceAmount),
            hideBelow: "sm",
          },
          {
            header: "ค่าน้ำมัน",
            align: "right",
            cell: (t) =>
              Number(t.fuelAmount) ? (
                <span title={`${fmtNumber(t.fuelLiters, 2)} ลิตร`}>
                  {fmtMoney(t.fuelAmount)}
                </span>
              ) : (
                "-"
              ),
            hideBelow: "md",
          },
          {
            header: "สถานะ",
            cell: (t) => (
              <StatusBadge map={VEHICLE_TRIP_STATUS} value={t.status} />
            ),
          },
        ]}
        empty={
          <EmptyState
            title={filtered ? "ไม่พบใบเบิกรถที่ตรงกับตัวกรอง" : "ยังไม่มีใบเบิกรถ"}
            description={
              filtered
                ? "ลองเปลี่ยนหรือล้างตัวกรอง"
                : "เริ่มต้นด้วยการเบิกรถ ระบบจะออกเลขที่ใบเบิกให้อัตโนมัติ"
            }
            action={
              !filtered && canUse ? (
                <ButtonLink href="/vehicle-trips/new">เบิกรถ</ButtonLink>
              ) : undefined
            }
          />
        }
      />
      <Pagination
        basePath="/vehicle-trips"
        params={Object.fromEntries(toQuery(sp))}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        pageSize={result.pageSize}
      />
    </>
  );
}
