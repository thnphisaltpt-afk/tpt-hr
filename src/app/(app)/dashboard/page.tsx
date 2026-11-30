import { repairTarget, REPAIR_VEHICLE } from "@/lib/repair-target";
import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import {
  BarList,
  ColumnChart,
  type MeterTone,
  type Series,
} from "@/components/charts";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Kpi } from "@/components/ui/command";
import { Icon } from "@/components/ui/icon";
import { CountUp } from "@/components/motion";
import { IconTile, type TileTone } from "@/components/fx/icon-tile";
import { FlipTile } from "@/components/fx/flip-tile";
import {
  ChapterRail,
  PointerFx,
} from "@/components/fx/interactive";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import {
  fmtDate,
  fmtDateTime,
  fmtMoney,
  fmtMonth,
  fmtNumber,
  THAI_MONTHS,
} from "@/lib/format";
import {
  selectedMonth,
  yearOptions,
  type SearchParams,
} from "@/lib/search-params";
import {
  EQUIPMENT_STATUS,
  MAINTENANCE_STATUS,
  PO_STATUS,
  REQUISITION_STATUS,
  STOCK_STATUS,
  type Tone,
} from "@/lib/status-labels";
import { COMPANY_TZ, monthRange, tzParts } from "@/lib/time";
import { AUDIT_ACTION_LABEL, AUDIT_MODULE_LABEL } from "@/services/audit-log";
import { expenseTrend, monthlyExpenseSummary } from "@/services/expense";
import { stockStatus } from "@/services/stock";

export const metadata: Metadata = { title: "Dashboard" };

const SHORT_MONTHS = [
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
const MAINT_ORDER = [
  "NEW",
  "INSPECTING",
  "PENDING_APPROVAL",
  "IN_PROGRESS",
  "WAITING_PARTS",
  "COMPLETED",
  "UNREPAIRABLE",
  "CANCELLED",
];

const OPEN_REPAIR = {
  notIn: ["COMPLETED", "UNREPAIRABLE", "CANCELLED"] as (
    "COMPLETED" | "UNREPAIRABLE" | "CANCELLED"
  )[],
};

/** Expense chart series, in the validated categorical order (orange → blue → aqua → violet). */
const EXPENSE_SERIES: Series[] = [
  { label: "จัดซื้อ", color: "rgb(var(--series-1))" },
  { label: "ซ่อมบำรุง", color: "rgb(var(--series-2))" },
  { label: "น้ำมัน", color: "rgb(var(--series-3))" },
  { label: "ค่าใช้จ่ายงาน", color: "rgb(var(--series-4))" },
];

/** Audit modules whose refId is the record's own page. */
const MODULE_HREF: Record<string, string> = {
  equipment: "/equipment",
  maintenance: "/maintenance",
  material: "/materials",
  requisition: "/requisitions",
  loan: "/loans",
  material_return: "/material-returns",
  purchase_order: "/purchase-orders",
  stocktake: "/stocktakes",
  vehicle: "/vehicles",
  vehicle_trip: "/vehicle-trips",
};
const ACTION_TONE: Record<string, Tone> = {
  CREATE: "brand",
  APPROVE: "success",
  DELETE: "danger",
  CANCEL: "warning",
  REJECT: "warning",
  ADJUST: "warning",
  PERMISSION_CHANGE: "brand",
  EXPORT: "info",
};

const STOCK_TONE: Record<string, MeterTone> = {
  OUT_OF_STOCK: "danger",
  BELOW_MIN: "warning",
  AT_MIN: "brand",
  NORMAL: "success",
};

/** Submitted requisitions per month for the 12 months ending at `until`, bucketed in company time (one query). */
async function requisitionTrend(months: number, until: Date) {
  const { year, month } = tzParts(until);
  const periods = Array.from({ length: months }, (_, i) => {
    const idx = year * 12 + (month - 1) - (months - 1 - i);
    return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
  });
  const rows = await prisma.requisition.findMany({
    where: {
      requestedAt: {
        gte: monthRange(periods[0].year, periods[0].month).start,
        lt: monthRange(year, month).end,
      },
      status: { not: "DRAFT" },
    },
    select: { requestedAt: true, status: true },
  });
  const key = (d: Date) => {
    const p = tzParts(d);
    return `${p.year}-${p.month}`;
  };
  return periods.map((p) => {
    const inMonth = rows.filter(
      (r) => key(r.requestedAt) === `${p.year}-${p.month}`,
    );
    const count = (...s: string[]) =>
      inMonth.filter((r) => s.includes(r.status)).length;
    return {
      ...p,
      total: inMonth.length,
      issued: count("ISSUED", "PARTIALLY_ISSUED"),
      waiting: count("PENDING_APPROVAL", "APPROVED"),
      closed: count("REJECTED", "CANCELLED"),
    };
  });
}

/** Scrollytelling chapters: the rail on the right follows these. */
const CHAPTERS = [
  { id: "overview", label: "ภาพรวม" },
  { id: "monthly", label: "รายเดือน" },
  { id: "status", label: "สถานะงาน" },
  { id: "watch", label: "ต้องติดตาม" },
];

/** Bento tile entrance order. */
const tile = (i: number) => ({ "--i": i }) as CSSProperties;

/** Greeting by the hour in company time. */
function greeting(at: Date) {
  const h = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: COMPANY_TZ,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(at),
  );
  return h < 5
    ? "สวัสดี"
    : h < 12
      ? "สวัสดีตอนเช้า"
      : h < 17
        ? "สวัสดีตอนบ่าย"
        : "สวัสดีตอนเย็น";
}

/** "5 นาทีที่แล้ว" for recent events, the date for older ones. */
function ago(d: Date, now: Date) {
  const min = Math.floor((now.getTime() - d.getTime()) / 60000);
  if (min < 1) return "เมื่อสักครู่";
  if (min < 60) return `${min} นาทีที่แล้ว`;
  if (min < 60 * 24) return `${Math.floor(min / 60)} ชั่วโมงที่แล้ว`;
  if (min < 60 * 24 * 7) return `${Math.floor(min / (60 * 24))} วันที่แล้ว`;
  return fmtDate(d);
}

/** Every figure comes from the database (SRS 3.5) — no sample numbers. */
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor();
  const sp = await searchParams;
  const { year, month } = selectedMonth(sp);
  const now = new Date();
  const canAudit = can(actor, "audit:read");

  const [
    equipmentTotal,
    equipmentAvailable,
    equipmentUnavailable,
    materialTotal,
    lowStock,
    requisitionsPending,
    openRepairs,
    expense,
    pendingApprovals,
    poAwaiting,
    overdueLoans,
    overdueCount,
    latestRepairs,
    activity,
  ] = await Promise.all([
    prisma.equipment.count({ where: { status: { not: "RETIRED" } } }),
    prisma.equipment.count({ where: { status: "AVAILABLE" } }),
    prisma.equipment.count({
      where: { status: { in: ["UNDER_REPAIR", "UNAVAILABLE", "LOST"] } },
    }),
    prisma.material.count({ where: { status: "ACTIVE" } }),
    prisma.$queryRaw<
      {
        id: string;
        code: string;
        name: string;
        quantity_on_hand: string;
        min_quantity: string;
      }[]
    >`
      SELECT id, code, name, quantity_on_hand::text, min_quantity::text FROM materials
      WHERE status = 'ACTIVE' AND reuse_of_id IS NULL AND quantity_on_hand <= min_quantity
      ORDER BY (quantity_on_hand - min_quantity) ASC, code`,
    prisma.requisition.count({
      where: {
        status: { in: ["PENDING_APPROVAL", "APPROVED", "PARTIALLY_ISSUED"] },
      },
    }),
    prisma.maintenanceOrder.count({ where: { status: OPEN_REPAIR } }),
    monthlyExpenseSummary(year, month),
    prisma.requisition.findMany({
      where: { status: "PENDING_APPROVAL" },
      orderBy: { requestedAt: "asc" },
      take: 5,
    }),
    prisma.purchaseOrder.findMany({
      where: { status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] } },
      orderBy: { expectedAt: "asc" },
      take: 5,
    }),
    prisma.loan.findMany({
      where: {
        status: { in: ["ON_LOAN", "PARTIALLY_RETURNED"] },
        dueAt: { lt: now },
      },
      orderBy: { dueAt: "asc" },
      take: 5,
    }),
    prisma.loan.count({
      where: {
        status: { in: ["ON_LOAN", "PARTIALLY_RETURNED"] },
        dueAt: { lt: now },
      },
    }),
    prisma.maintenanceOrder.findMany({
      orderBy: { reportedAt: "desc" },
      take: 5,
      include: {
        equipment: { select: { code: true, name: true } },
        vehicle: REPAIR_VEHICLE,
      },
    }),
    // Everyone sees their own recent work; people who may read the audit trail see the whole team's.
    prisma.auditLog.findMany({
      where: {
        action: { notIn: ["LOGIN", "LOGOUT", "LOGIN_FAILED"] },
        ...(canAudit ? {} : { actorId: actor.id }),
      },
      orderBy: { createdAt: "desc" },
      take: 7,
      select: {
        id: true,
        actorName: true,
        action: true,
        module: true,
        refId: true,
        refDocNo: true,
        createdAt: true,
      },
    }),
  ]);

  const monthLabel = fmtMonth(year, month);
  // Trends end at the selected month, so choosing a past month shows the year leading up to it.
  const until = new Date(Date.UTC(year, month - 1, 15));
  const [trend, reqTrend, repairGroups, equipmentGroups] = await Promise.all([
    expenseTrend(12, until),
    requisitionTrend(12, until),
    prisma.maintenanceOrder.groupBy({ by: ["status"], _count: true }),
    prisma.equipment.groupBy({
      by: ["status"],
      _count: true,
      where: { status: { not: "RETIRED" } },
    }),
  ]);

  // Month-over-month change of the expense total (only when the previous month had spending to compare with).
  const cur = trend[trend.length - 1];
  const prev = trend[trend.length - 2];
  const delta =
    prev && prev.total > 0
      ? ((cur.total - prev.total) / prev.total) * 100
      : null;
  const readyPct = equipmentTotal
    ? Math.round((equipmentAvailable / equipmentTotal) * 100)
    : 0;
  const reqNow = reqTrend[reqTrend.length - 1];
  // Back faces of the billboard tiles.
  const byCategory = [
    {
      label: EXPENSE_SERIES[0].label,
      color: EXPENSE_SERIES[0].color,
      amount: Number(expense.received.amount),
    },
    {
      label: EXPENSE_SERIES[1].label,
      color: EXPENSE_SERIES[1].color,
      amount: Number(expense.maintenance.amount),
    },
    {
      label: EXPENSE_SERIES[2].label,
      color: EXPENSE_SERIES[2].color,
      amount: Number(expense.fuel.amount),
    },
    {
      label: EXPENSE_SERIES[3].label,
      color: EXPENSE_SERIES[3].color,
      amount: Number(expense.job.amount),
    },
  ]
    .map((c) => ({
      ...c,
      pct:
        Number(expense.total) > 0
          ? (c.amount / Number(expense.total)) * 100
          : 0,
    }))
    .sort((x, y) => y.amount - x.amount);
  const yearTotal = trend.reduce((n, t) => n + t.total, 0);
  const peak = trend.reduce((m, t) => (t.total > m.total ? t : m), trend[0]);
  const openRepairGroups = repairGroups
    .filter(
      (g) => !["COMPLETED", "UNREPAIRABLE", "CANCELLED"].includes(g.status),
    )
    .sort((x, y) => y._count - x._count);
  const reqYear = reqTrend.reduce((n, r) => n + r.total, 0);

  const [categoryGroups, categories, vehiclesActive, vehiclesOut, fuelMonth] =
    await Promise.all([
      prisma.equipment.groupBy({
        by: ["categoryId", "status"],
        _count: true,
        where: { status: { not: "RETIRED" } },
      }),
      prisma.equipmentCategory.findMany({ select: { id: true, name: true } }),
      prisma.vehicle.count({ where: { isActive: true } }),
      prisma.vehicleTrip.count({ where: { status: "OUT" } }),
      prisma.fuelRecord.aggregate({
        _sum: { liters: true },
        where: {
          filledAt: {
            gte: monthRange(year, month).start,
            lt: monthRange(year, month).end,
          },
        },
      }),
    ]);
  // The five largest equipment categories and how many of each are ready to use.
  const topCategories = categories
    .map((c) => {
      const groups = categoryGroups.filter((g) => g.categoryId === c.id);
      const count = (...s: string[]) =>
        groups
          .filter((g) => s.includes(g.status))
          .reduce((n, g) => n + g._count, 0);
      const total = groups.reduce((n, g) => n + g._count, 0);
      const ready = count("AVAILABLE");
      return {
        id: c.id,
        name: c.name,
        total,
        ready,
        down: count("UNDER_REPAIR", "UNAVAILABLE", "LOST"),
        pct: total ? (ready / total) * 100 : 0,
      };
    })
    .filter((c) => c.total > 0)
    .sort((x, y) => y.total - x.total)
    .slice(0, 5);

  // One worklist from the four document queues, oldest date first within what the queues already limit.
  const docs = [
    ...pendingApprovals.map((r) => ({
      key: `r${r.id}`,
      docNo: r.docNo,
      kind: "ใบเบิก",
      icon: "requisition",
      title: r.purpose,
      at: r.requestedAt,
      href: `/requisitions/${r.id}`,
      badge: <StatusBadge map={REQUISITION_STATUS} value={r.status} />,
    })),
    ...overdueLoans.map((l) => ({
      key: `l${l.id}`,
      docNo: l.docNo,
      kind: "การยืม",
      icon: "loan",
      title: `กำหนดคืน ${fmtDate(l.dueAt)}`,
      at: l.dueAt,
      href: `/loans/${l.id}`,
      badge: <Badge tone="danger">เกินกำหนด</Badge>,
    })),
    ...latestRepairs.map((m) => ({
      key: `m${m.id}`,
      docNo: m.docNo,
      kind: "งานซ่อม",
      icon: "maintenance",
      title: `${repairTarget(m).name} · ${m.symptom}`,
      at: m.reportedAt,
      href: `/maintenance/${m.id}`,
      badge: <StatusBadge map={MAINTENANCE_STATUS} value={m.status} />,
    })),
    ...poAwaiting.map((o) => ({
      key: `p${o.id}`,
      docNo: o.docNo,
      kind: "จัดซื้อ",
      icon: "purchase",
      title: o.expectedAt ? `คาดว่าจะได้รับ ${fmtDate(o.expectedAt)}` : "รอรับสินค้า",
      at: o.expectedAt ?? o.createdAt,
      href: `/purchase-orders/${o.id}`,
      badge: <StatusBadge map={PO_STATUS} value={o.status} />,
    })),
  ]
    .sort((x, y) => y.at.getTime() - x.at.getTime())
    .slice(0, 10);

  const dock = [
    {
      href: "/requisitions/new",
      label: "เบิกวัสดุ",
      icon: "requisition",
      ok: can(actor, "requisition:create"),
    },
    {
      href: "/maintenance/new",
      label: "แจ้งซ่อม",
      icon: "maintenance",
      ok: can(actor, "maintenance:create"),
    },
    {
      href: "/vehicle-trips/new",
      label: "เบิกรถ",
      icon: "vehicle",
      ok: can(actor, "vehicle:use"),
    },
    {
      href: "/stocktakes/new",
      label: "ตรวจนับ",
      icon: "stocktake",
      ok: can(actor, "stocktake:count"),
    },
  ].filter((d) => d.ok);

  return (
    <PointerFx>
      <ChapterRail chapters={CHAPTERS} />
      {/* v1.35: one plain row — page title with the date, the month picker and the two shortcuts (no clock, no animated background). */}
      <section className="mb-5 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0">
          <h1 className="text-[21px] font-bold leading-tight tracking-tight text-fg">
            {greeting(now)} คุณ{actor.fullName}
          </h1>
          <p className="mt-0.5 text-sm text-muted">Dashboard · {fmtDate(now)} · ภาพรวมอุปกรณ์ วัสดุ การเบิก การซ่อม การจัดซื้อ และค่าใช้จ่าย</p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
              <form
                method="get"
                className="flex w-full items-center gap-2 sm:w-auto"
                aria-label="เลือกเดือนที่ต้องการดู"
              >
                <label className="relative block min-w-0 flex-1 sm:flex-none">
                  <span className="sr-only">เดือน</span>
                  <Icon
                    name="calendar"
                    size={15}
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
                  />
                  <select
                    name="month"
                    defaultValue={month}
                    className="input h-9 py-0 pl-8 sm:w-[9.5rem]"
                  >
                    {THAI_MONTHS.map((m, i) => (
                      <option key={m} value={i + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block shrink-0">
                  <span className="sr-only">ปี</span>
                  <select
                    name="year"
                    defaultValue={year}
                    className="input h-9 w-[5.75rem] py-0 sm:w-[6.25rem]"
                  >
                    {yearOptions().map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  className={buttonClass("secondary", "sm", "h-9 shrink-0")}
                >
                  ดูข้อมูล
                </button>
              </form>
              {can(actor, "maintenance:create") && (
                <Link
                  href="/maintenance/new"
                  className={buttonClass("secondary", "sm", "h-9")}
                >
                  <Icon name="maintenance" size={15} /> แจ้งซ่อม
                </Link>
              )}
              {can(actor, "requisition:create") && (
                <Link
                  href="/requisitions/new"
                  className={buttonClass("primary", "sm", "h-9 px-3.5")}
                >
                  <Icon name="plus" size={15} /> เบิกวัสดุ
                </Link>
              )}
        </div>
      </section>

      {/* Five figures across, as in the design. Each tile still rolls over like a billboard to a face with related detail. */}
      <div
        data-chapter="overview"
        className="bento grid scroll-mt-24 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5"
      >
        <FlipTile
          index={0}
          style={tile(0)}
          front={
            <Kpi
              compact
              className="h-full"
              href="/equipment"
              label="ทรัพย์สินและอุปกรณ์"
              value={<CountUp value={equipmentTotal} />}
              unit="รายการ"
              icon="equipment"
              hint={`พร้อมใช้ ${fmtNumber(equipmentAvailable)} · พร้อม ${readyPct}%`}
              aside={
                equipmentUnavailable
                  ? `ไม่พร้อม ${fmtNumber(equipmentUnavailable)}`
                  : undefined
              }
            />
          }
          back={
            <BackFace
              icon="equipment"
              tone="success"
              title="สถานะอุปกรณ์"
              href="/equipment"
            >
              {equipmentGroups.length === 0 ? (
                <BackEmpty text="ยังไม่มีอุปกรณ์ในทะเบียน" />
              ) : (
                <ul className="space-y-1.5">
                  {[...equipmentGroups]
                    .sort((x, y) => y._count - x._count)
                    .slice(0, 3)
                    .map((g) => (
                      <BackRow
                        key={g.status}
                        href={`/equipment?status=${g.status}`}
                        left={
                          <StatusBadge
                            map={EQUIPMENT_STATUS}
                            value={g.status}
                          />
                        }
                        right={fmtNumber(g._count)}
                      />
                    ))}
                </ul>
              )}
            </BackFace>
          }
        />
        <FlipTile
          index={1}
          style={tile(1)}
          front={
            <Kpi
              compact
              className="h-full"
              href="/materials?stockStatus=LOW"
              label="วัสดุใกล้หมดสต็อก"
              value={<CountUp value={lowStock.length} />}
              unit="รายการ"
              icon="materials"
              tone={lowStock.length ? "danger" : "success"}
              accent={lowStock.length ? "danger" : "none"}
              colorValue
              hint={`จากวัสดุทั้งหมด ${fmtNumber(materialTotal)} รายการ`}
            />
          }
          back={
            <BackFace
              icon="materials"
              tone={lowStock.length ? "danger" : "brand"}
              title="ใกล้หมดที่สุด"
              href="/materials?stockStatus=LOW"
            >
              {lowStock.length === 0 ? (
                <BackEmpty ok text="ไม่มีวัสดุต่ำกว่าขั้นต่ำ" />
              ) : (
                <ul className="space-y-1.5">
                  {lowStock.slice(0, 3).map((m) => (
                    <BackRow
                      key={m.id}
                      danger
                      href={`/materials/${m.id}`}
                      left={<span className="truncate">{m.name}</span>}
                      right={`${fmtNumber(m.quantity_on_hand)} / ${fmtNumber(m.min_quantity)}`}
                    />
                  ))}
                </ul>
              )}
            </BackFace>
          }
        />
        <FlipTile
          index={2}
          style={tile(2)}
          front={
            <Kpi
              compact
              className="h-full"
              href="/maintenance?status=OPEN"
              label="แจ้งซ่อมค้างดำเนิน"
              value={<CountUp value={openRepairs} />}
              unit="งาน"
              icon="maintenance"
              tone="info"
              hint={`ใบเบิกรอดำเนินการ ${fmtNumber(requisitionsPending)} ใบ`}
            />
          }
          back={
            <BackFace
              icon="maintenance"
              tone="warning"
              title="งานซ่อมที่เปิดอยู่"
              href="/maintenance?status=OPEN"
            >
              {openRepairGroups.length === 0 ? (
                <BackEmpty ok text="ไม่มีงานซ่อมค้าง" />
              ) : (
                <ul className="space-y-1.5">
                  {openRepairGroups.slice(0, 3).map((g) => (
                    <BackRow
                      key={g.status}
                      href={`/maintenance?status=${g.status}`}
                      left={
                        <StatusBadge
                          map={MAINTENANCE_STATUS}
                          value={g.status}
                        />
                      }
                      right={fmtNumber(g._count)}
                    />
                  ))}
                </ul>
              )}
            </BackFace>
          }
        />
        <FlipTile
          index={3}
          style={tile(3)}
          front={
            <Kpi
              compact
              className="h-full"
              href="/vehicle-trips"
              label="ยานพาหนะพร้อมใช้"
              value={`${fmtNumber(Math.max(0, vehiclesActive - vehiclesOut))} / ${fmtNumber(vehiclesActive)}`}
              unit="คัน"
              icon="vehicle"
              tone="info"
              hint={`ออกปฏิบัติการ ${fmtNumber(vehiclesOut)} คัน`}
              aside={`น้ำมันเดือนนี้ ${fmtNumber(Number(fuelMonth._sum.liters ?? 0), 0)} ลิตร`}
            />
          }
          back={
            <BackFace
              icon="clock"
              tone={overdueCount ? "danger" : "brand"}
              title="อุปกรณ์เกินกำหนดคืน"
              href="/loans?status=OVERDUE"
            >
              {overdueLoans.length === 0 ? (
                <BackEmpty ok text="ไม่มีรายการเกินกำหนดคืน" />
              ) : (
                <ul className="space-y-1.5">
                  {overdueLoans.slice(0, 3).map((l) => (
                    <BackRow
                      key={l.id}
                      danger
                      href={`/loans/${l.id}`}
                      left={
                        <span className="truncate font-mono text-xs">
                          {l.docNo}
                        </span>
                      }
                      right={fmtDate(l.dueAt)}
                    />
                  ))}
                </ul>
              )}
            </BackFace>
          }
        />
        <FlipTile
          index={4}
          className="sm:col-span-2 xl:col-span-1"
          style={tile(4)}
          front={
            <Kpi
              compact
              className="h-full"
              href={`/expenses?year=${year}&month=${month}`}
              label={`ค่าใช้จ่าย ${monthLabel}`}
              value={<CountUp value={Number(expense.total)} format="money" />}
              unit="บาท"
              icon="expense"
              tone="warning"
              hint={
                <span className="block w-full">
                  <span
                    className="flex h-1.5 w-full overflow-hidden rounded-full bg-line"
                    aria-hidden="true"
                  >
                    {byCategory.map((c) => (
                      <span
                        key={c.label}
                        style={{ width: `${c.pct}%`, background: c.color }}
                      />
                    ))}
                  </span>
                  <span className="mt-1.5 block">
                    {delta != null
                      ? `${delta > 0 ? "เพิ่มขึ้น" : delta < 0 ? "ลดลง" : "เท่าเดิม"} ${fmtNumber(Math.abs(delta), 1)}% จากเดือนก่อน`
                      : "ยังไม่มีเดือนก่อนให้เทียบ"}
                  </span>
                </span>
              }
            />
          }
          back={
            <BackFace
              icon="expense"
              title="แยกตามประเภท"
              href={`/expenses?year=${year}&month=${month}`}
            >
              <ul className="space-y-1.5">
                {byCategory.slice(0, 3).map((c) => (
                  <BackRow
                    key={c.label}
                    href={`/expenses?year=${year}&month=${month}`}
                    left={c.label}
                    right={`${fmtNumber(c.pct, 0)}%`}
                  />
                ))}
              </ul>
            </BackFace>
          }
        />
      </div>

      <div
        data-chapter="monthly"
        className="mt-4 grid scroll-mt-20 grid-cols-1 gap-4 xl:grid-cols-12"
      >
        <Panel
          className="xl:col-span-8"
          icon="expense"
          title="การจำแนกค่าใช้จ่ายรายเดือน (บาท)"
          subtitle={`12 เดือนถึง ${monthLabel} · คลิกแท่งเพื่อดูรายละเอียดของเดือนนั้น`}
        >
          <ColumnChart
            kind="money"
            height={280}
            series={EXPENSE_SERIES}
            ariaLabel="กราฟค่าใช้จ่ายรายเดือน 12 เดือน แยกจัดซื้อ ซ่อมบำรุง น้ำมัน และค่าใช้จ่ายงาน"
            highlight={11}
            data={trend.map((t) => ({
              label: SHORT_MONTHS[t.month - 1],
              fullLabel: fmtMonth(t.year, t.month),
              value: t.total,
              parts: [t.purchase, t.maintenance, t.fuel, t.job],
              href: `/expenses?year=${t.year}&month=${t.month}`,
            }))}
          />
          <p className="mt-3 flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-xs text-muted">
            <span>
              รวม 12 เดือน{" "}
              <strong className="font-mono text-fg">
                {fmtMoney(yearTotal)} บาท
              </strong>
            </span>
            {peak && peak.total > 0 && (
              <span>
                สูงสุด {fmtMonth(peak.year, peak.month)}{" "}
                <strong className="font-mono text-fg">
                  {fmtMoney(peak.total)} บาท
                </strong>
              </span>
            )}
          </p>
        </Panel>

        <Panel
          className="xl:col-span-4"
          icon="equipment"
          title={`ความพร้อมอุปกรณ์ ${topCategories.length} หมวดหลัก`}
          subtitle="สัดส่วนพร้อมใช้งานต่อจำนวนในหมวด ไม่รวมที่เลิกใช้งาน"
        >
          {topCategories.length === 0 ? (
            <AllClear text="ยังไม่มีอุปกรณ์ในทะเบียน" />
          ) : (
            <>
              <ol className="space-y-3.5">
                {topCategories.map((c, i) => (
                  <li key={c.id}>
                    <Link
                      href={`/equipment?categoryId=${c.id}`}
                      className="group block"
                    >
                      <span className="flex items-baseline justify-between gap-2 text-[13px]">
                        <span className="min-w-0 truncate font-medium text-fg group-hover:text-brand-ink">
                          {i + 1}. {c.name}
                        </span>
                        <span className="font-mono text-xs font-semibold">
                          {fmtNumber(c.pct, 1)}%
                        </span>
                      </span>
                      <span
                        className="mt-1 block h-1.5 overflow-hidden rounded-full bg-line"
                        role="presentation"
                      >
                        <span
                          className={cn(
                            "anim-grow-x block h-full rounded-full",
                            c.pct >= 90
                              ? "bg-success"
                              : c.pct >= 60
                                ? "bg-brand"
                                : "bg-danger",
                          )}
                          style={{ width: `${c.pct}%` }}
                        />
                      </span>
                      <span className="mt-1 flex justify-between text-[11px] text-muted">
                        <span>พร้อมใช้ {fmtNumber(c.ready)}</span>
                        <span>ไม่พร้อม {fmtNumber(c.down)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
              <p className="mt-3 flex justify-between rounded border border-line bg-surface px-3 py-2 text-xs">
                <span className="text-muted">พร้อมใช้งานรวมทุกหมวด</span>
                <span className="font-mono font-semibold text-success">
                  {readyPct}%
                </span>
              </p>
            </>
          )}
        </Panel>
      </div>

      <div data-chapter="status" className="scroll-mt-20">
        <SectionTitle title="สถานะการดำเนินงาน" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Panel
            icon="materials"
            title="วัสดุใกล้หมด"
            subtitle="คงเหลือเทียบกับจำนวนขั้นต่ำ"
            action={
              <CountPill
                n={lowStock.length}
                tone={lowStock.length ? "danger" : "neutral"}
              />
            }
          >
            {lowStock.length === 0 ? (
              <AllClear text="วัสดุทุกรายการมีมากกว่าจำนวนขั้นต่ำ" />
            ) : (
              <>
                <ul className="-mx-2 space-y-0.5">
                  {lowStock.slice(0, 6).map((m, i) => {
                    const s = stockStatus(m.quantity_on_hand, m.min_quantity);
                    const min = Number(m.min_quantity);
                    const pct =
                      min > 0
                        ? Math.min(
                            100,
                            Math.round(
                              (Number(m.quantity_on_hand) / min) * 100,
                            ),
                          )
                        : 0;
                    return (
                      <li key={m.id}>
                        <Link
                          href={`/materials/${m.id}`}
                          className="group block rounded-md px-2 py-2 transition-colors hover:bg-surface"
                        >
                          <span className="flex items-center justify-between gap-3">
                            <span className="min-w-0 truncate text-[13px] font-medium text-fg">
                              <span className="mr-1.5 font-mono text-[11.5px] text-muted">
                                {m.code}
                              </span>
                              {m.name}
                            </span>
                            <StatusBadge map={STOCK_STATUS} value={s} />
                          </span>
                          <span className="mt-1.5 flex items-center gap-2.5">
                            <span
                              className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2"
                              aria-hidden="true"
                            >
                              <span
                                className={cn(
                                  "anim-grow-x block h-full rounded-full",
                                  {
                                    danger: "bg-danger",
                                    warning: "bg-warning",
                                    brand: "bg-brand",
                                    success: "bg-success",
                                    idle: "bg-idle",
                                  }[STOCK_TONE[s] ?? "brand"],
                                )}
                                style={{
                                  width: `${pct > 0 ? Math.max(pct, 3) : 0}%`,
                                  animationDelay: `${i * 60}ms`,
                                }}
                              />
                            </span>
                            <span className="shrink-0 text-[11.5px] tabular-nums text-muted">
                              {fmtNumber(m.quantity_on_hand)} /{" "}
                              {fmtNumber(m.min_quantity)}
                            </span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                {lowStock.length > 6 && (
                  <Link
                    href="/materials?stockStatus=LOW"
                    className="mt-2 block text-center text-xs font-semibold text-brand hover:underline"
                  >
                    ดูทั้งหมด {fmtNumber(lowStock.length)} รายการ
                  </Link>
                )}
              </>
            )}
          </Panel>
          <Panel
            icon="maintenance"
            title="งานซ่อมแยกตามสถานะ"
            subtitle="คลิกเพื่อดูรายการในสถานะนั้น"
          >
            <BarList
              data={repairGroups
                .sort(
                  (a, b) =>
                    MAINT_ORDER.indexOf(a.status) -
                    MAINT_ORDER.indexOf(b.status),
                )
                .map((g) => ({
                  label: MAINTENANCE_STATUS[g.status].label,
                  value: g._count,
                  href: `/maintenance?status=${g.status}`,
                }))}
            />
          </Panel>
          <Panel
            icon="equipment"
            title="สัดส่วนสถานะอุปกรณ์"
            subtitle={`จากทั้งหมด ${fmtNumber(equipmentTotal)} รายการ`}
          >
            <BarList
              total={equipmentTotal}
              data={equipmentGroups
                .sort((a, b) => b._count - a._count)
                .map((g) => ({
                  label: EQUIPMENT_STATUS[g.status].label,
                  value: g._count,
                  href: `/equipment?status=${g.status}`,
                }))}
            />
          </Panel>
        </div>
        <div className="mt-4">
          <Panel
            className=""
            icon="requisition"
            title="การเบิกวัสดุรายเดือน (ใบ)"
            subtitle="ใบเบิกที่ส่งแล้ว ตามวันที่ขอเบิก"
            action={
              <Link
                href={`/requisitions?year=${year}&month=${month}`}
                className="group flex shrink-0 items-center gap-1 text-xs font-semibold text-brand hover:underline"
              >
                ดูใบเบิก <Icon name="arrowRight" size={13} />
              </Link>
            }
          >
            <div className="mb-3 grid grid-cols-3 gap-2 rounded-md border border-line bg-surface/60 p-2.5 text-center">
              <Mini
                label={SHORT_MONTHS[month - 1] + " " + year}
                value={fmtNumber(reqNow.total)}
              />
              <Mini label="จ่ายแล้ว" value={fmtNumber(reqNow.issued)} />
              <Mini label="รวม 12 เดือน" value={fmtNumber(reqYear)} />
            </div>
            <ColumnChart
              kind="number"
              height={200}
              highlight={reqTrend.length - 1}
              ariaLabel="กราฟจำนวนใบเบิกวัสดุรายเดือน 12 เดือน"
              data={reqTrend.map((r) => ({
                label: SHORT_MONTHS[r.month - 1],
                fullLabel: fmtMonth(r.year, r.month),
                value: r.total,
                href: `/requisitions?year=${r.year}&month=${r.month}`,
                detail: [
                  `จ่ายแล้ว/จ่ายบางส่วน ${r.issued} ใบ`,
                  `รออนุมัติ/รอจ่าย ${r.waiting} ใบ`,
                  `ไม่อนุมัติ/ยกเลิก ${r.closed} ใบ`,
                ],
              }))}
            />
          </Panel>
        </div>
      </div>

      <div data-chapter="watch" className="scroll-mt-20">
        <SectionTitle title="เอกสารและงานที่ต้องติดตาม" />
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <section className="card spot flex min-w-0 flex-col overflow-hidden xl:col-span-8">
            <PanelHead
              icon="report"
              title="เอกสารล่าสุดที่ต้องดำเนินการ"
              subtitle="ใบเบิกรออนุมัติ การยืมเกินกำหนด งานซ่อมล่าสุด และใบสั่งซื้อรอรับสินค้า"
            />
            {docs.length === 0 ? (
              <AllClear text="ไม่มีเอกสารที่ต้องติดตาม" />
            ) : (
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[620px] text-[13px]">
                  <thead>
                    <tr className="border-y border-line bg-surface text-left text-[11.5px] font-semibold tracking-[0.04em] text-muted">
                      <th className="px-4 py-2">เลขที่เอกสาร</th>
                      <th className="px-3 py-2">ประเภท</th>
                      <th className="px-3 py-2">รายการ</th>
                      <th className="px-3 py-2">วันที่</th>
                      <th className="px-3 py-2">สถานะ</th>
                      <th className="px-4 py-2 text-right">เปิด</th>
                    </tr>
                  </thead>
                  <tbody>
                    {docs.map((d) => (
                      <tr
                        key={d.key}
                        className="border-b border-line/70 last:border-0 hover:bg-surface-2"
                      >
                        <td className="whitespace-nowrap px-4 py-2 font-mono text-xs font-semibold text-brand-ink">
                          {d.docNo}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <span className="inline-flex items-center gap-1.5 text-muted">
                            <Icon name={d.icon} size={14} /> {d.kind}
                          </span>
                        </td>
                        <td
                          className="max-w-[16rem] truncate px-3 py-2"
                          title={d.title}
                        >
                          {d.title}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-xs text-muted">
                          {fmtDate(d.at)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {d.badge}
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Link
                            href={d.href}
                            aria-label={`เปิด ${d.docNo}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-brand-soft hover:text-brand-ink"
                          >
                            <Icon name="eye" size={16} />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="flex min-w-0 flex-col gap-4 xl:col-span-4">
            {dock.length > 0 && (
              <section className="card spot p-4">
                <h2 className="text-[15px] font-semibold text-fg">
                  เครื่องมือด่วน
                </h2>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {dock.map((d) => (
                    <Link
                      key={d.href}
                      href={d.href}
                      className="flex flex-col items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-3 text-center text-[12.5px] font-medium text-fg transition-colors hover:border-brand/40 hover:bg-brand-soft"
                    >
                      <Icon name={d.icon} size={20} className="text-brand" />
                      {d.label}
                    </Link>
                  ))}
                </div>
              </section>
            )}
            <section className="card spot flex flex-col overflow-hidden">
              <PanelHead
                icon="activity"
                title={canAudit ? "กิจกรรมล่าสุด" : "กิจกรรมล่าสุดของฉัน"}
                action={
                  canAudit ? (
                    <Link
                      href="/audit-logs"
                      className="group flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
                    >
                      ประวัติทั้งหมด <Icon name="arrowRight" size={13} />
                    </Link>
                  ) : undefined
                }
              />
              {activity.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-muted">
                  ยังไม่มีกิจกรรม
                </p>
              ) : (
                <ol className="flex-1 px-4 py-4">
                  {activity.map((a, i) => {
                    const href =
                      a.refId && a.action !== "DELETE" && MODULE_HREF[a.module]
                        ? `${MODULE_HREF[a.module]}/${a.refId}`
                        : undefined;
                    return (
                      <li
                        key={a.id}
                        className="relative flex gap-3 pb-4 last:pb-0"
                      >
                        {i < activity.length - 1 && (
                          <span
                            className="absolute bottom-0 left-[15px] top-8 w-px bg-line"
                            aria-hidden="true"
                          />
                        )}
                        <span
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-[12px] font-semibold text-fg/80"
                          aria-hidden="true"
                        >
                          {(a.actorName ?? "ร")
                            .match(/[ก-ฮA-Za-z0-9]/)?.[0]
                            ?.toUpperCase() ?? "•"}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-fg">
                            <span className="font-semibold">
                              {a.actorName ?? "ระบบ"}
                            </span>
                            <Badge tone={ACTION_TONE[a.action] ?? "neutral"}>
                              {AUDIT_ACTION_LABEL[a.action] ?? a.action}
                            </Badge>
                          </p>
                          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                            <span>
                              {AUDIT_MODULE_LABEL[a.module] ?? a.module}
                            </span>
                            {a.refDocNo && (
                              <>
                                <span aria-hidden="true">·</span>
                                {href ? (
                                  <Link
                                    href={href}
                                    className="font-mono text-brand hover:underline"
                                  >
                                    {a.refDocNo}
                                  </Link>
                                ) : (
                                  <span className="font-mono">
                                    {a.refDocNo}
                                  </span>
                                )}
                              </>
                            )}
                          </p>
                        </div>
                        <time
                          dateTime={a.createdAt.toISOString()}
                          title={fmtDateTime(a.createdAt)}
                          className="shrink-0 pt-0.5 text-[11px] text-muted"
                        >
                          {ago(a.createdAt, now)}
                        </time>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>
        </div>
      </div>
    </PointerFx>
  );
}

/** The other face of a billboard tile: a titled card with a link to the full list. */
function BackFace({
  icon,
  tone = "brand",
  title,
  href,
  big,
  children,
}: {
  icon: string;
  tone?: TileTone;
  title: string;
  href: string;
  big?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "card spot group flex flex-col overflow-hidden bg-gradient-to-br from-panel via-panel to-brand-soft/70",
        big ? "p-5 sm:p-6" : "p-4 sm:p-5",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <IconTile icon={icon} tone={tone} size={big ? 42 : 30} />
          <h3
            className={cn(
              "truncate font-semibold text-fg",
              big ? "text-sm" : "text-[13px]",
            )}
          >
            {title}
          </h3>
        </div>
        <Link
          href={href}
          className="flex shrink-0 items-center gap-0.5 text-[11.5px] font-semibold text-brand hover:underline"
        >
          ดูทั้งหมด <Icon name="arrowRight" size={12} />
        </Link>
      </div>
      <div className={cn("min-h-0 flex-1", big ? "mt-5" : "mt-3")}>
        {children}
      </div>
    </section>
  );
}

function BackRow({
  href,
  left,
  right,
  danger,
}: {
  href: string;
  left: ReactNode;
  right: string;
  danger?: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        className="-mx-1.5 flex items-center justify-between gap-2 rounded px-1.5 py-1 text-[12.5px] transition-colors hover:bg-brand-soft"
      >
        <span className="min-w-0 truncate text-fg">{left}</span>
        <span
          className={cn(
            "shrink-0 tabular-nums",
            danger ? "font-semibold text-danger" : "text-muted",
          )}
        >
          {right}
        </span>
      </Link>
    </li>
  );
}

function BackEmpty({ text, ok }: { text: string; ok?: boolean }) {
  return (
    <p className="flex h-full items-center justify-center gap-2 py-2 text-center text-[13px] text-muted">
      {ok && <Icon name="check" size={15} className="text-success" />}
      {text}
    </p>
  );
}

function SectionTitle({ title, note }: { title: string; note?: string }) {
  return (
    <div className="mb-3 mt-10 flex items-center gap-3">
      <h2 className="flex items-center gap-2 text-[17px] font-bold tracking-tight text-fg">
        <span
          className="h-5 w-[4px] rounded-full bg-gradient-to-b from-orange-400 to-orange-600"
          aria-hidden="true"
        />
        {title}
      </h2>
      {note && <span className="text-xs text-muted">{note}</span>}
      <span className="h-px flex-1 bg-line" aria-hidden="true" />
    </div>
  );
}

function PanelHead({
  icon,
  title,
  subtitle,
  action,
}: {
  icon: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
      <div className="group flex min-w-0 items-center gap-2.5">
        <IconTile icon={icon} size={34} />
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-fg">{title}</h3>
          {subtitle && (
            <p className="truncate text-xs text-muted">{subtitle}</p>
          )}
        </div>
      </div>
      {action}
    </header>
  );
}

function Panel({
  icon,
  title,
  subtitle,
  action,
  children,
  className,
}: {
  icon: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn("card spot flex flex-col overflow-hidden", className)}
    >
      <PanelHead
        icon={icon}
        title={title}
        subtitle={subtitle}
        action={action}
      />
      <div className="flex-1 p-4 sm:p-5">{children}</div>
    </section>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] text-muted">{label}</p>
      <p className="mt-0.5 text-lg font-bold leading-none text-fg">{value}</p>
    </div>
  );
}

function CountPill({
  n,
  tone = "neutral",
  label,
}: {
  n: number;
  tone?: Tone;
  label?: string;
}) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ring-inset",
        tone === "danger" && n > 0
          ? "bg-danger/[0.07] text-danger ring-danger/25"
          : "bg-surface text-muted ring-line",
      )}
    >
      {label ?? fmtNumber(n)}
    </span>
  );
}

function AllClear({ text }: { text: string }) {
  return (
    <p className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted">
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-success/[0.08] text-success ring-1 ring-inset ring-success/20">
        <Icon name="check" size={17} />
      </span>
      {text}
    </p>
  );
}
