import type { Metadata } from "next";
import Link from "next/link";
import { ReportTable } from "@/components/hr/report-table";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { FilterBar, FilterSelect } from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { bangkokNow } from "@/lib/clock";
import { monthOptions } from "@/lib/request-status";
import { param, type SearchParams } from "@/lib/search-params";
import { reportDef, runReport, visibleReports } from "@/services/reports";

export const metadata: Metadata = { title: "รายงาน" };

/** Reports: pick one on the left (F-pattern: the list you scan, then the figures), choose the period, export or print. */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("report:read");
  const sp = await searchParams;
  const list = visibleReports(actor);
  const key = list.some((r) => r.key === param(sp, "r")) ? param(sp, "r")! : list[0]?.key;
  const def = key ? reportDef(key)! : null;
  const today = bangkokNow().date;
  const month = /^\d{4}-\d{2}$/.test(param(sp, "month") ?? "") ? param(sp, "month")! : today.slice(0, 7);
  const year = Number(param(sp, "year")) || Number(today.slice(0, 4));
  const r = def ? await runReport(actor, def.key, { month, year }) : null;
  const qs = def?.period === "month" ? `month=${month}` : def?.period === "year" ? `year=${year}` : "";
  const years = Array.from({ length: 5 }, (_, i) => Number(today.slice(0, 4)) - i).map((y) => ({ value: String(y), label: `พ.ศ. ${y + 543}` }));
  return (
    <>
      <PageHeader title="รายงาน" description="เลือกรายงาน กำหนดช่วงเวลา แล้วส่งออกเป็น Excel หรือพิมพ์ A4 ตัวเลขดึงจากข้อมูลล่าสุดทุกครั้ง" />
      {!def || !r ? (
        <p className="text-muted">บัญชีนี้ยังไม่มีสิทธิ์ดูรายงานใด</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
          <nav className="flex flex-col gap-1" aria-label="รายงาน">
            {list.map((x) => (
              <Link key={x.key} href={`/reports?r=${x.key}`} aria-current={x.key === def.key ? "page" : undefined}
                className={cn("flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-sm", x.key === def.key ? "bg-brand/10 text-brand-ink ring-1 ring-brand/30" : "hover:bg-surface-2")}>
                <Icon name={x.icon} size={16} className="mt-0.5 shrink-0" />
                <span><span className="block font-semibold">{x.title}</span><span className="block text-[12px] text-muted">{x.description}</span></span>
              </Link>
            ))}
          </nav>
          <section className="min-w-0">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">{r.title}</h2>
                <p className="text-sm text-muted">{r.subtitle} · {r.rows.length} รายการ</p>
              </div>
              <span className="flex gap-2">
                {can(actor, "report:export") && <a href={`/api/reports/${def.key}?${qs}`} className={buttonClass("secondary")}><Icon name="download" size={15} /> Excel (CSV)</a>}
                <Link href={`/print/reports/${def.key}?${qs}`} className={buttonClass("secondary")}><Icon name="printer" size={15} /> พิมพ์ A4</Link>
              </span>
            </div>
            {def.period !== "none" && (
              <FilterBar basePath="/reports">
                <input type="hidden" name="r" value={def.key} />
                {def.period === "month"
                  ? <FilterSelect label="เดือน" name="month" defaultValue={month} options={monthOptions(today)} allLabel="เดือนนี้" />
                  : <FilterSelect label="ปี" name="year" defaultValue={String(year)} options={years} allLabel="ปีนี้" />}
              </FilterBar>
            )}
            <div className="overflow-x-auto rounded-xl border border-line bg-panel"><ReportTable r={r} /></div>
            {r.note && <p className="mt-2 text-[12.5px] text-muted">{r.note}</p>}
          </section>
        </div>
      )}
    </>
  );
}
