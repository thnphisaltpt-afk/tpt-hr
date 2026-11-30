import type { Metadata } from "next";
import { FilterBar, FilterSelect } from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { bangkokNow } from "@/lib/clock";
import { fmtMonth, THAI_MONTHS } from "@/lib/format";
import { employeeOptions } from "@/lib/options";
import { param, type SearchParams } from "@/lib/search-params";
import { monthGrid } from "@/services/attendance";
import { AttendanceGrid } from "./grid";

export const metadata: Metadata = { title: "ตารางมาทำงาน" };

/** Who came which day, for the whole month. HR clicks a cell to correct it. */
export default async function AttendancePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const now = bangkokNow();
  const m = param(sp, "month");
  const month = m && /^\d{4}-\d{2}$/.test(m) ? m : now.date.slice(0, 7);
  const [grid, emps] = await Promise.all([monthGrid(actor, month, { employeeId: param(sp, "employee") }), can(actor, "time:read_all") ? employeeOptions() : []]);
  const [y, mo] = month.split("-").map(Number);
  const months = Array.from({ length: 13 }, (_, i) => {
    const d = new Date(Date.UTC(Number(now.date.slice(0, 4)), Number(now.date.slice(5, 7)) - 1 - i, 1));
    const v = d.toISOString().slice(0, 7);
    return { value: v, label: `${THAI_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}` };
  });
  return (
    <>
      <PageHeader
        title="ตารางมาทำงาน"
        description={`${fmtMonth(y, mo)} · ${grid.rows.length} คน · คลิกช่องเพื่อแก้ ✓ มา · ส สาย · ½ ครึ่งวัน · ป ก พ ม ลา · ข ขาด`}
      />
      <FilterBar basePath="/attendance">
        <FilterSelect label="เดือน" name="month" defaultValue={month} options={months} />
        {emps.length > 0 && <FilterSelect label="พนักงาน" name="employee" defaultValue={param(sp, "employee")} options={emps} />}
      </FilterBar>
      <AttendanceGrid rows={grid.rows} days={grid.days} today={grid.today} canTime={can(actor, "time:write")} canLeave={can(actor, "leave:approve")} />
    </>
  );
}
