import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { Kpi } from "@/components/ui/command";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { bangkokNow } from "@/lib/clock";
import { prisma } from "@/lib/db";
import { fmtDay, fmtNumber } from "@/lib/format";
import { employeeOptions, masterOptions } from "@/lib/options";
import { param, type SearchParams } from "@/lib/search-params";
import { dayOf } from "@/lib/workday";
import { daySheet, ownEmployee, siteFor } from "@/services/time";
import { ClockPanel } from "./clock-panel";
import { DayTable } from "./day-table";

export const metadata: Metadata = { title: "ลงเวลา" };

const SHOW = [
  { value: "", label: "ทั้งหมด" },
  { value: "in", label: "มาแล้ว" },
  { value: "late", label: "มาสาย" },
  { value: "leave", label: "ลา" },
  { value: "absent", label: "ยังไม่ลงเวลา" },
];

/**
 * ลงเวลา: the counts for the day across the top, the clock-in box on the left (what most people come here for),
 * and the day's table for everyone on the right for those who may see it.
 */
export default async function TimePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("time:clock_self");
  const sp = await searchParams;
  const today = bangkokNow().date;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(param(sp, "date") ?? "") && param(sp, "date")! <= today ? param(sp, "date")! : today;
  const show = param(sp, "show") ?? "";
  const writer = can(actor, "time:write");
  const seeAll = can(actor, "time:read_all");
  const me = await ownEmployee(actor);
  const [sheet, opts, emps, mySite, myLogs] = await Promise.all([
    seeAll || me ? daySheet(actor, date) : null,
    masterOptions(),
    writer ? employeeOptions() : [],
    me ? siteFor(prisma, me, dayOf(today)) : null,
    me ? prisma.timeLog.findMany({ where: { employeeId: me.id, workDate: dayOf(today) } }) : [],
  ]);
  const c = sheet?.counts;
  const q = (s: string) => `/time?${new URLSearchParams({ ...(date !== today ? { date } : {}), ...(s ? { show: s } : {}) })}`;

  return (
    <>
      <PageHeader
        title="ลงเวลาเข้า-ออกงาน"
        description={`${fmtDay(dayOf(date))}${sheet?.holiday ? ` · ${sheet.holiday}` : ""}`}
        actions={
          seeAll ? (
            <form method="get" className="flex items-center gap-2" aria-label="เลือกวันที่">
              <input type="date" name="date" defaultValue={date} max={today} className="input h-9 w-[10.5rem] py-0" />
              <button className={buttonClass("secondary", "sm", "h-9")}>ดู</button>
            </form>
          ) : undefined
        }
      />
      {seeAll && c && (
        <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
          <Kpi label="มาแล้ว" value={fmtNumber(c.present)} unit={`/ ${fmtNumber(c.total)} คน`} accent="success" href={q("in")} />
          <Kpi label="มาสาย" value={fmtNumber(c.late)} unit="คน" accent={c.late ? "warning" : "none"} href={q("late")} />
          <Kpi label="ลา" value={fmtNumber(c.leave)} unit="คน" accent="brand" href={q("leave")} />
          <Kpi label="ยังไม่ลงเวลา" value={fmtNumber(c.absent)} unit="คน" accent={c.absent && !sheet?.holiday ? "danger" : "none"} href={q("absent")} />
          <Kpi label="ลงเวลาออกแล้ว" value={fmtNumber(c.out)} unit="คน" href={q("")} />
        </div>
      )}
      <div className={seeAll ? "grid gap-5 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]" : "mx-auto max-w-xl"}>
        <div className="min-w-0">
          <ClockPanel
            me={me ? { id: me.id, code: me.code, fullName: me.fullName, in: myLogs.find((l) => l.kind === "IN")?.time ?? null, out: myLogs.find((l) => l.kind === "OUT")?.time ?? null } : null}
            writer={writer}
            employees={emps}
            sites={opts.sites}
            defaultSiteId={mySite?.id ?? opts.sites[0]?.value ?? ""}
            today={today}
            preselect={writer ? param(sp, "employee") : undefined}
          />
          {can(actor, "time:read_all") && (
            <p className="mt-3 text-center text-xs text-muted">
              สแกนบัตร QR ที่ทางเข้า: <Link href="/scan" className="font-semibold text-brand-ink hover:underline">สแกน QR ลงเวลา →</Link>
            </p>
          )}
        </div>
        {sheet && (seeAll || sheet.rows.length > 0) && (
          <div className="min-w-0">
            {seeAll && (
              <nav className="mb-2 flex flex-wrap gap-1.5" aria-label="กรองรายชื่อ">
                {SHOW.map((s) => (
                  <Link key={s.value} href={q(s.value)} aria-current={show === s.value ? "page" : undefined} className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${show === s.value ? "bg-brand text-white ring-brand" : "bg-panel text-muted ring-line hover:text-fg"}`}>
                    {s.label}
                  </Link>
                ))}
              </nav>
            )}
            <DayTable rows={sheet.rows} workDate={date} writer={writer} show={show} />
          </div>
        )}
      </div>
    </>
  );
}
