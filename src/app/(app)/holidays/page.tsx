import type { Metadata } from "next";
import { FilterBar, FilterSelect } from "@/components/ui/filter-bar";
import { PageHeader, Section } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { bangkokNow } from "@/lib/clock";
import { prisma } from "@/lib/db";
import { fmtNumber, THAI_MONTHS } from "@/lib/format";
import { hrSettings } from "@/lib/hr-settings";
import { param, type SearchParams } from "@/lib/search-params";
import { dayOf } from "@/lib/workday";
import { AddHoliday, RemoveHoliday, WeeklyOff } from "./holiday-editor";

export const metadata: Metadata = { title: "วันหยุดประจำปี" };
const WD = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

/** The year's company holidays, by month, and the weekly day off. Everyone can read it; HR edits it here. */
export default async function HolidaysPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("holiday:read");
  const sp = await searchParams;
  const now = Number(bangkokNow().date.slice(0, 4));
  const year = Number(param(sp, "year")) || now;
  const manage = can(actor, "holiday:manage");
  const [hols, settings] = await Promise.all([prisma.holiday.findMany({ where: { date: { gte: dayOf(`${year}-01-01`), lt: dayOf(`${year + 1}-01-01`) } }, orderBy: { date: "asc" } }), hrSettings()]);
  const byMonth = THAI_MONTHS.map((m, i) => ({ m, list: hols.filter((h) => h.date.getUTCMonth() === i) })).filter((x) => x.list.length);
  return (
    <>
      <PageHeader title={`วันหยุดประจำปี ${year + 543}`} description={`วันหยุดบริษัท ${fmtNumber(hols.length)} วัน · หยุดทุกวัน${settings.weeklyOff.map((d) => ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"][d]).join(" ")}`} />
      <FilterBar basePath="/holidays">
        <FilterSelect label="ปี" name="year" defaultValue={String(year)} options={[now + 1, now, now - 1, now - 2].map((y) => ({ value: String(y), label: String(y + 543) }))} />
      </FilterBar>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="card spot overflow-hidden">
          {byMonth.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted">ยังไม่มีวันหยุดในปีนี้</p>
          ) : (
            <ul>
              {byMonth.map(({ m, list }) => (
                <li key={m} className="border-b border-line last:border-0">
                  <p className="bg-surface px-4 py-1.5 text-xs font-semibold text-muted">{m}</p>
                  <ul className="divide-y divide-line">
                    {list.map((h) => (
                      <li key={h.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                        <span className="w-16 shrink-0 tabular-nums">
                          <b>{h.date.getUTCDate()}</b> <span className="text-xs text-muted">{WD[h.date.getUTCDay()]}</span>
                        </span>
                        <span className="min-w-0 flex-1">{h.name}</span>
                        {manage && <RemoveHoliday id={h.id} label={h.name} />}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </section>
        {manage && (
          <div className="space-y-4">
            <Section title="วันหยุดประจำสัปดาห์">
              <WeeklyOff days={settings.weeklyOff} />
              <p className="mt-2 text-xs text-muted">กดเลือกวันที่หยุดทุกสัปดาห์ ใช้นับวันลา วันทำงาน และแรง OT วันหยุด</p>
            </Section>
            <Section title="เพิ่มวันหยุด">
              <AddHoliday />
            </Section>
          </div>
        )}
      </div>
    </>
  );
}
