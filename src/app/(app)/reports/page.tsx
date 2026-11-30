import type { Metadata } from "next";
import Link from "next/link";
import { ColumnChart } from "@/components/charts";
import { IconTile, type TileTone } from "@/components/fx/icon-tile";
import { buttonClass } from "@/components/ui/button";
import { Kpi, Panel } from "@/components/ui/command";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtMoney, fmtMonth, fmtNumber } from "@/lib/format";
import { tzParts } from "@/lib/time";
import { expenseTrend } from "@/services/expense";
import { REPORTS } from "@/services/reports";

export const metadata: Metadata = { title: "รายงาน" };

const SHORT = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
];

/** Each report's mark: icon and tile colour by subject. */
const LOOK: Record<string, { icon: string; tone: TileTone }> = {
  "equipment-register": { icon: "equipment", tone: "brand" },
  "equipment-status": { icon: "gauge", tone: "success" },
  "maintenance-history": { icon: "maintenance", tone: "warning" },
  "stock-on-hand": { icon: "materials", tone: "brand" },
  "low-stock": { icon: "alert", tone: "danger" },
  "stock-movements": { icon: "activity", tone: "info" },
  requisitions: { icon: "requisition", tone: "brand" },
  loans: { icon: "loan", tone: "info" },
  "material-returns": { icon: "return", tone: "success" },
  "purchase-orders": { icon: "purchase", tone: "info" },
  "goods-receipts": { icon: "download", tone: "success" },
  "monthly-expense": { icon: "expense", tone: "warning" },
  "vehicle-depreciation": { icon: "depreciation", tone: "info" },
  "stocktake-results": { icon: "stocktake", tone: "steel" },
};

export default async function ReportsIndexPage() {
  const actor = await requireActor("report:read");
  const visible = REPORTS.filter((r) => can(actor, r.permission));
  const money = can(actor, "expense:read");
  const canExport = can(actor, "report:export");
  const now = new Date();
  const p = tzParts(now);
  const yearAgo = new Date(now.getTime() - 365 * 86_400_000);
  const quarterAgo = new Date(now.getTime() - 90 * 86_400_000);
  const [
    equipGroups,
    closed,
    stock,
    lowCount,
    repairTypes,
    trips,
    fuels,
    trend,
  ] = await Promise.all([
    prisma.equipment.groupBy({
      by: ["status"],
      _count: true,
      where: { status: { not: "RETIRED" } },
    }),
    prisma.maintenanceOrder.findMany({
      where: { status: "COMPLETED", completedAt: { gte: quarterAgo } },
      select: { reportedAt: true, completedAt: true },
    }),
    prisma.$queryRaw<
      { v: string | null }[]
    >`SELECT sum(quantity_on_hand * unit_price)::text v FROM materials WHERE status = 'ACTIVE'`,
    prisma.$queryRaw<
      { n: bigint }[]
    >`SELECT count(*) n FROM materials WHERE status = 'ACTIVE' AND reuse_of_id IS NULL AND quantity_on_hand <= min_quantity`,
    prisma.maintenanceOrder.groupBy({
      by: ["repairType"],
      _count: true,
      where: { reportedAt: { gte: yearAgo }, status: { not: "CANCELLED" } },
      orderBy: { _count: { repairType: "desc" } },
      take: 5,
    }),
    prisma.vehicleTrip.findMany({
      where: { status: "RETURNED", departAt: { gte: quarterAgo } },
      select: {
        vehicleId: true,
        startMileage: true,
        endMileage: true,
        vehicle: { select: { plateNo: true } },
      },
    }),
    prisma.fuelRecord.aggregate({
      _sum: { liters: true, amount: true },
      where: { filledAt: { gte: quarterAgo } },
    }),
    money ? expenseTrend(12, now) : Promise.resolve([]),
  ]);
  const totalEq = equipGroups.reduce((n, g) => n + g._count, 0);
  const readyEq =
    equipGroups.find((g) => g.status === "AVAILABLE")?._count ?? 0;
  const mttr = closed.length
    ? closed.reduce(
        (n, m) => n + (m.completedAt!.getTime() - m.reportedAt.getTime()),
        0,
      ) /
      closed.length /
      3_600_000
    : null;
  const cur = trend[trend.length - 1];
  const repairTotal = repairTypes.reduce((n, r) => n + r._count, 0);
  const km = trips.reduce(
    (n, t) =>
      n +
      (t.startMileage != null && t.endMileage != null
        ? t.endMileage - t.startMileage
        : 0),
    0,
  );
  const litres = Number(fuels._sum.liters ?? 0);
  const fuelCost = Number(fuels._sum.amount ?? 0);
  const busiest = [
    ...trips.reduce(
      (m, t) => m.set(t.vehicle.plateNo, (m.get(t.vehicle.plateNo) ?? 0) + 1),
      new Map<string, number>(),
    ),
  ]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  return (
    <>
      <PageHeader
        title="รายงาน"
        description="สถิติภาพรวมจากข้อมูลจริง และคลังรายงานสำเร็จรูป ดูบนหน้าจอ พิมพ์ หรือส่งออกได้"
      />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          featured
          href="/equipment"
          label="ความพร้อมของอุปกรณ์"
          value={totalEq ? `${fmtNumber((readyEq / totalEq) * 100, 1)}%` : "-"}
          icon="gauge"
          hint={`พร้อมใช้ ${fmtNumber(readyEq)} จาก ${fmtNumber(totalEq)} รายการ`}
        />
        <Kpi
          href="/maintenance"
          label="เวลาซ่อมเฉลี่ย (MTTR)"
          value={mttr != null ? fmtNumber(mttr, 1) : "-"}
          unit="ชั่วโมง"
          icon="maintenance"
          tone="info"
          hint={`จากงานที่ซ่อมเสร็จ ${fmtNumber(closed.length)} งานใน 90 วัน`}
        />
        {money && (
          <Kpi
            href="/expenses"
            label={`ค่าใช้จ่าย ${fmtMonth(p.year, p.month)}`}
            value={fmtMoney(cur?.total ?? 0)}
            unit="บาท"
            icon="expense"
            tone="warning"
            hint="จัดซื้อ ซ่อมบำรุง น้ำมัน ค่าใช้จ่ายงาน"
          />
        )}
        <Kpi
          href="/materials?stockStatus=LOW"
          label="มูลค่าวัสดุคงเหลือ"
          value={fmtMoney(stock[0]?.v ?? 0)}
          unit="บาท"
          icon="materials"
          tone="success"
          hint={`ใกล้หมด ${fmtNumber(Number(lowCount[0]?.n ?? 0))} รายการ`}
        />
      </div>

      <div className="mb-4 grid gap-4 xl:grid-cols-12">
        {money && (
          <Panel
            className="xl:col-span-7"
            icon="report"
            title="ค่าซ่อมบำรุงย้อนหลัง 12 เดือน"
            subtitle="บาท ต่อเดือน · คลิกแท่งเพื่อดูค่าใช้จ่ายของเดือนนั้น"
          >
            <ColumnChart
              kind="money"
              height={240}
              highlight={11}
              ariaLabel="กราฟค่าซ่อมบำรุง 12 เดือน"
              data={trend.map((t) => ({
                label: SHORT[t.month - 1],
                fullLabel: fmtMonth(t.year, t.month),
                value: t.maintenance,
                href: `/expenses?year=${t.year}&month=${t.month}&expenseType=MAINTENANCE`,
              }))}
            />
          </Panel>
        )}
        <Panel
          className={money ? "xl:col-span-5" : "xl:col-span-12"}
          icon="alert"
          tone="danger"
          title="ประเภทการซ่อมที่พบบ่อย"
          subtitle={`12 เดือนล่าสุด · ${fmtNumber(repairTotal)} งาน`}
        >
          {repairTypes.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">
              ยังไม่มีข้อมูลงานซ่อม
            </p>
          ) : (
            <ol className="space-y-3.5">
              {repairTypes.map((r, i) => {
                const pct = (r._count / repairTotal) * 100;
                return (
                  <li key={r.repairType}>
                    <span className="flex justify-between gap-2 text-[13px]">
                      <span className="min-w-0 truncate font-medium">
                        {i + 1}. {r.repairType}
                      </span>
                      <span className="shrink-0 font-mono text-xs font-semibold">
                        {pct.toFixed(0)}% ({fmtNumber(r._count)} งาน)
                      </span>
                    </span>
                    <span
                      className="mt-1 block h-1.5 overflow-hidden rounded-full bg-line"
                      aria-hidden="true"
                    >
                      <span
                        className="block h-full rounded-full bg-brand"
                        style={{ width: `${pct}%` }}
                      />
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </Panel>
      </div>

      <div className="mb-4">
        <Panel
          icon="vehicle"
          tone="info"
          title="การใช้รถและพลังงาน"
          subtitle="เที่ยวที่คืนรถแล้วและบิลน้ำมันใน 90 วันล่าสุด"
        >
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-line bg-surface p-3">
              <p className="text-xs text-muted">ใช้น้ำมันเฉลี่ย</p>
              <p className="mt-1 font-mono text-2xl font-bold">
                {km > 0 && litres > 0 ? fmtNumber(km / litres, 1) : "-"}{" "}
                <span className="font-sans text-xs font-medium text-muted">
                  กม./ลิตร
                </span>
              </p>
            </div>
            <div className="rounded-lg border border-line bg-surface p-3">
              <p className="text-xs text-muted">รถที่ใช้บ่อยที่สุด</p>
              {busiest.length === 0 ? (
                <p className="mt-1 text-sm text-muted">ยังไม่มีเที่ยวที่คืนรถแล้ว</p>
              ) : (
                <ol className="mt-1 space-y-0.5 text-[13px]">
                  {busiest.map(([plate, n], i) => (
                    <li key={plate} className="flex justify-between gap-2">
                      <span className="font-mono">
                        {i + 1}. {plate}
                      </span>
                      <span className="text-muted">{fmtNumber(n)} เที่ยว</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <div className="rounded-lg border border-line bg-surface p-3">
              <p className="text-xs text-muted">ค่าน้ำมันต่อกิโลเมตร</p>
              <p className="mt-1 font-mono text-2xl font-bold">
                {km > 0 && money ? fmtMoney(fuelCost / km) : "-"}{" "}
                <span className="font-sans text-xs font-medium text-muted">
                  บาท/กม.
                </span>
              </p>
            </div>
          </div>
        </Panel>
      </div>

      <Panel
        flush
        icon="book"
        title={`คลังรายงานสำเร็จรูป (${visible.length} แบบ)`}
        subtitle="กดชื่อรายงานเพื่อเลือกตัวกรองและดูบนหน้าจอ"
      >
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead>
              <tr className="border-b border-line bg-surface text-left text-[11.5px] font-semibold text-muted">
                <th className="px-4 py-2">รหัส / ชื่อรายงาน</th>
                <th className="px-4 py-2 text-right">ดาวน์โหลด / ส่งออก</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r, i) => {
                const l = LOOK[r.key] ?? {
                  icon: "report",
                  tone: "brand" as TileTone,
                };
                return (
                  <tr
                    key={r.key}
                    className="border-b border-line/70 last:border-0 hover:bg-surface-2"
                  >
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-3">
                        <IconTile icon={l.icon} tone={l.tone} size={34} />
                        <span className="min-w-0">
                          <Link
                            href={`/reports/${r.key}`}
                            className="block font-semibold text-fg hover:text-brand-ink"
                          >
                            {r.title}
                          </Link>
                          <span className="block text-xs text-muted">
                            <span className="font-mono">
                              R-{String(i + 1).padStart(2, "0")}
                            </span>{" "}
                            · {r.description}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      <span className="inline-flex gap-1.5">
                        <Link
                          href={`/reports/${r.key}`}
                          className={buttonClass("primary", "sm")}
                        >
                          เปิดรายงาน <Icon name="arrowRight" size={13} />
                        </Link>
                        <Link
                          href={`/print/reports/${r.key}`}
                          className={buttonClass("secondary", "sm")}
                        >
                          PDF
                        </Link>
                        {canExport && (
                          <a
                            href={`/api/reports/${r.key}/export`}
                            className={buttonClass("secondary", "sm")}
                          >
                            CSV
                          </a>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
