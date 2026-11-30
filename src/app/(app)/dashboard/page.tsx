import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { BarList, ColumnChart, type Datum } from "@/components/charts";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Kpi } from "@/components/ui/command";
import { Icon } from "@/components/ui/icon";
import { CountUp } from "@/components/motion";
import { IconTile } from "@/components/fx/icon-tile";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDay, fmtMonth, fmtNumber, THAI_MONTHS } from "@/lib/format";
import { selectedMonth, yearOptions, type SearchParams } from "@/lib/search-params";
import { COMPANY_TZ } from "@/lib/time";
import { addDays, dayOf, todayDate, ymd } from "@/lib/workday";

export const metadata: Metadata = { title: "Dashboard" };

/** Greeting by the hour in company time. */
function greeting(at: Date) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: COMPANY_TZ, hour: "2-digit", hourCycle: "h23" }).format(at));
  return h < 5 ? "สวัสดี" : h < 12 ? "สวัสดีตอนเช้า" : h < 17 ? "สวัสดีตอนบ่าย" : "สวัสดีตอนเย็น";
}

/**
 * HR overview. Laid out for an F-shaped read: who is here today across the top (left to right, most important first),
 * then the month in one chart, then the short lists that need a look. Every figure comes from the database.
 */
export default async function DashboardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const { year, month } = selectedMonth(sp);
  const now = new Date();
  const today = todayDate(now);
  const first = dayOf(`${year}-${String(month).padStart(2, "0")}-01`);
  const next = dayOf(month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`);
  const seeAll = can(actor, "time:read_all");

  const [active, monthly, inToday, leaveToday, otMonth, pendingOt, pendingLeave, perDay, leaveByType, sites, latest, holiday] = await Promise.all([
    prisma.employee.count({ where: { status: "ACTIVE" } }),
    prisma.employee.count({ where: { status: "ACTIVE", payType: "MONTHLY" } }),
    prisma.timeLog.findMany({ where: { workDate: today, kind: "IN", employee: { status: "ACTIVE" } }, distinct: ["employeeId"], select: { employeeId: true, siteId: true, siteName: true, status: true } }),
    prisma.leaveRecord.findMany({
      where: { fromDate: { lte: today }, toDate: { gte: today }, status: "APPROVED", employee: { status: "ACTIVE" } },
      select: { type: true, employeeId: true },
    }),
    prisma.otRequest.aggregate({ where: { workDate: { gte: first, lt: next }, status: "APPROVED" }, _sum: { hours: true }, _count: true }),
    prisma.otRequest.count({ where: { status: "PENDING" } }),
    prisma.leaveRecord.count({ where: { status: "PENDING" } }),
    prisma.$queryRaw<{ d: Date; n: bigint }[]>`
      SELECT work_date AS d, COUNT(DISTINCT employee_id) AS n FROM time_logs
      WHERE kind = 'IN' AND work_date >= ${first} AND work_date < ${next} GROUP BY work_date`,
    prisma.leaveRecord.groupBy({ by: ["type"], where: { fromDate: { gte: first, lt: next }, status: "APPROVED" }, _sum: { days: true } }),
    prisma.site.findMany({ where: { isActive: true }, select: { id: true, name: true, _count: { select: { employees: { where: { status: "ACTIVE" } } } } } }),
    seeAll
      ? prisma.timeLog.findMany({
          where: { workDate: today },
          orderBy: { createdAt: "desc" },
          take: 8,
          select: { id: true, kind: true, time: true, status: true, method: true, siteName: true, employee: { select: { id: true, code: true, fullName: true } } },
        })
      : [],
    prisma.holiday.findUnique({ where: { date: today } }),
  ]);

  const present = inToday.length;
  const onLeave = new Set(leaveToday.map((l) => l.employeeId)).size;
  const absent = Math.max(0, active - present - onLeave);
  const late = inToday.filter((l) => l.status.includes("สาย")).length;
  const presentPct = active ? Math.round((present / active) * 100) : 0;

  // One column per calendar day of the month; days after today stay empty.
  const counts = new Map(perDay.map((r) => [ymd(r.d), Number(r.n)]));
  const days: Datum[] = [];
  for (let d = first; d < next; d = addDays(d, 1)) {
    const key = ymd(d);
    days.push({
      label: String(d.getUTCDate()),
      fullLabel: fmtDay(d),
      value: d > today ? 0 : (counts.get(key) ?? 0),
      href: seeAll ? `/attendance?date=${key}` : undefined,
    });
  }
  const worked = days.filter((d) => d.value > 0);
  const avg = worked.length ? Math.round(worked.reduce((n, d) => n + d.value, 0) / worked.length) : 0;

  const bySite = sites
    .map((s) => ({ label: s.name, value: inToday.filter((l) => l.siteId === s.id).length, detail: [`พนักงานประจำไซต์ ${fmtNumber(s._count.employees)} คน`] }))
    .filter((s) => s.value > 0 || sites.length <= 6)
    .sort((a, b) => b.value - a.value);
  const leaveRows: Datum[] = leaveByType
    .map((g) => ({ label: g.type, value: Number(g._sum.days ?? 0), tone: g.type === "ขาดงาน" ? ("danger" as const) : ("brand" as const) }))
    .sort((a, b) => b.value - a.value);

  return (
    <>
      <section className="mb-5 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0">
          <h1 className="text-[21px] font-bold leading-tight tracking-tight text-fg">
            {greeting(now)} คุณ{actor.fullName}
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            Dashboard · {fmtDate(now)}
            {holiday ? ` · วันหยุด: ${holiday.name}` : ""}
          </p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          <form method="get" className="flex w-full items-center gap-2 sm:w-auto" aria-label="เลือกเดือนที่ต้องการดู">
            <label className="relative block min-w-0 flex-1 sm:flex-none">
              <span className="sr-only">เดือน</span>
              <Icon name="calendar" size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
              <select name="month" defaultValue={month} className="input h-9 py-0 pl-8 sm:w-[9.5rem]">
                {THAI_MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label className="block shrink-0">
              <span className="sr-only">ปี</span>
              <select name="year" defaultValue={year} className="input h-9 w-[6.25rem] py-0">
                {yearOptions().map((y) => (
                  <option key={y} value={y}>
                    {y + 543}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={buttonClass("secondary", "sm", "h-9 shrink-0")}>
              ดูข้อมูล
            </button>
          </form>
          {can(actor, "time:clock_self") && (
            <Link href="/time" className={buttonClass("primary", "sm", "h-9 px-3.5")}>
              <Icon name="pin" size={15} /> ลงเวลา
            </Link>
          )}
        </div>
      </section>

      {/* Today, left to right by importance: who is here, who is not, then the month's OT and what waits for approval. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi compact featured href={seeAll ? "/time" : undefined} label="มาทำงานวันนี้" value={<CountUp value={present} />} unit={`/ ${fmtNumber(active)} คน`} icon="pin" tone="success" hint={`มาแล้ว ${presentPct}%${late ? ` · สาย ${fmtNumber(late)} คน` : ""}`} />
        <Kpi
          compact
          href={seeAll ? "/time?show=absent" : undefined}
          label="ยังไม่ลงเวลา"
          value={<CountUp value={holiday ? 0 : absent} />}
          unit="คน"
          icon="users"
          tone={absent && !holiday ? "warning" : "brand"}
          accent={absent && !holiday ? "warning" : "none"}
          colorValue
          hint={holiday ? "วันนี้เป็นวันหยุด" : "ไม่นับคนที่ลาวันนี้"}
        />
        <Kpi compact href="/leave" label="ลา / ขาดวันนี้" value={<CountUp value={onLeave} />} unit="คน" icon="leave" tone="info" hint={leaveToday.length ? [...new Set(leaveToday.map((l) => l.type))].join(" · ") : "ไม่มีคนลาวันนี้"} />
        <Kpi compact href="/ot" label={`OT ${THAI_MONTHS[month - 1]}`} value={<CountUp value={Number(otMonth._sum.hours ?? 0)} />} unit="ชม." icon="timer" hint={`อนุมัติแล้ว ${fmtNumber(otMonth._count)} ใบ`} />
        <Kpi
          compact
          href="/my-work"
          label="รออนุมัติ"
          value={<CountUp value={pendingOt + pendingLeave} />}
          unit="ใบ"
          icon="bell"
          tone={pendingOt + pendingLeave ? "danger" : "brand"}
          accent={pendingOt + pendingLeave ? "danger" : "none"}
          colorValue
          hint={`OT ${fmtNumber(pendingOt)} · ลา ${fmtNumber(pendingLeave)}`}
        />
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Panel
          icon="grid"
          title={`คนมาทำงานรายวัน · ${fmtMonth(year, month)}`}
          subtitle={`พนักงานที่ลงเวลาเข้างานแต่ละวัน · คลิกแท่งเพื่อดูรายชื่อ · พนักงานปัจจุบัน ${fmtNumber(active)} คน (รายเดือน ${fmtNumber(monthly)} · รายวัน ${fmtNumber(active - monthly)})`}
        >
          <ColumnChart data={days} kind="number" ariaLabel="จำนวนคนมาทำงานรายวัน" height={240} series={[{ label: "คนมาทำงาน", color: "rgb(var(--brand))" }]} />
          <p className="mt-3 flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-xs text-muted">
            <span>
              เฉลี่ยวันที่มีคนมาทำงาน <b className="text-fg">{fmtNumber(avg)} คน</b>
            </span>
            <span>
              ทำงาน <b className="text-fg">{fmtNumber(worked.length)} วัน</b>
            </span>
          </p>
        </Panel>
        <Panel icon="org" title="มาทำงานวันนี้ แยกตามไซต์" subtitle="จากเวลาเข้างานวันนี้">
          {present === 0 ? <AllClear text={holiday ? "วันนี้เป็นวันหยุด" : "ยังไม่มีใครลงเวลาเข้างานวันนี้"} muted /> : <BarList data={bySite} total={present} suffix="คน" />}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel icon="leave" title={`การลาเดือน${THAI_MONTHS[month - 1]}`} subtitle="รวมจำนวนวันตามประเภท (อนุมัติแล้ว)" action={<HeadLink href="/leave">ดูทั้งหมด</HeadLink>}>
          {leaveRows.length === 0 ? <AllClear text="ไม่มีการลาในเดือนนี้" /> : <BarList data={leaveRows} suffix="วัน" />}
        </Panel>
        {seeAll && (
          <Panel icon="history" title="ลงเวลาล่าสุดวันนี้" subtitle="8 รายการล่าสุดจากทุกเครื่อง" action={<HeadLink href="/time">ดูทั้งหมด</HeadLink>}>
            {latest.length === 0 ? (
              <AllClear text="ยังไม่มีการลงเวลาวันนี้" muted />
            ) : (
              <ul className="-my-2 divide-y divide-line">
                {latest.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 py-2 text-sm">
                    <span className={cn("w-12 shrink-0 font-mono text-[13px] font-semibold tabular-nums", l.kind === "IN" ? "text-[rgb(var(--success-ink))]" : "text-brand-ink")}>{l.time}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {l.employee.fullName} <span className="font-mono text-xs text-muted">{l.employee.code}</span>
                    </span>
                    <span className="hidden shrink-0 text-xs text-muted sm:inline">{l.siteName ?? ""}</span>
                    <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-muted ring-1 ring-inset ring-line">{l.kind === "IN" ? "เข้า" : "ออก"}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
      </div>
    </>
  );
}

function HeadLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="shrink-0 text-xs font-semibold text-brand-ink hover:underline">
      {children} →
    </Link>
  );
}

function Panel({ icon, title, subtitle, action, children, className }: { icon: string; title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("card spot flex flex-col overflow-hidden", className)}>
      <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="group flex min-w-0 items-center gap-2.5">
          <IconTile icon={icon} size={34} />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-fg">{title}</h2>
            {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
          </div>
        </div>
        {action}
      </header>
      <div className="flex-1 p-4 sm:p-5">{children}</div>
    </section>
  );
}

function AllClear({ text, muted }: { text: string; muted?: boolean }) {
  return (
    <p className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted">
      <span className={cn("flex h-9 w-9 items-center justify-center rounded-full ring-1 ring-inset", muted ? "bg-surface text-muted ring-line" : "bg-success/[0.08] text-success ring-success/20")}>
        <Icon name={muted ? "clock" : "check"} size={17} />
      </span>
      {text}
    </p>
  );
}
