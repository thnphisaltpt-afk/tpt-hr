import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Kpi } from "@/components/ui/command";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader, Section } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { bangkokNow } from "@/lib/clock";
import { fmtDay, fmtNumber } from "@/lib/format";
import { employeeOptions } from "@/lib/options";
import { addDays, dayOf } from "@/lib/workday";
import { WARNING_STATUS as STATUS } from "@/lib/warning";
import { listWarnings, warningSuggestions } from "@/services/warning";
import { SuggestionList, WarningForm } from "./warning-form";

export const metadata: Metadata = { title: "หนังสือตักเตือน" };


export default async function WarningsPage() {
  const actor = await requireActor("warning:read");
  const writer = can(actor, "warning:write");
  const today = bangkokNow().date;
  const [rows, emps, suggestions] = await Promise.all([listWarnings(actor), writer ? employeeOptions() : [], writer ? warningSuggestions(actor) : []]);
  const yearAgo = addDays(dayOf(today), -365);
  const inForce = rows.filter((r) => r.status !== "CANCELLED" && r.date > yearAgo);
  return (
    <>
      <PageHeader title="หนังสือตักเตือน" description="ออกหนังสือตักเตือน ติดตามการลงชื่อรับทราบ หนังสือเตือนมีผล 1 ปีนับแต่วันที่กระทำผิด (ม.119(4))" />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="ยังมีผล (1 ปี)" value={fmtNumber(inForce.length)} unit="ฉบับ" />
        <Kpi label="รอลงชื่อรับทราบ" value={fmtNumber(rows.filter((r) => r.status === "ISSUED").length)} unit="ฉบับ" accent="brand" />
        <Kpi label="ควรพิจารณาออกหนังสือ" value={fmtNumber(suggestions.length)} unit="ราย" />
        <Kpi label="ทั้งหมด" value={fmtNumber(rows.length)} unit="ฉบับ" />
      </div>
      {writer && suggestions.length > 0 && (
        <Section title="ควรพิจารณาออกหนังสือตักเตือน" count={suggestions.length}>
          <SuggestionList items={suggestions} />
        </Section>
      )}
      <div className={writer ? "grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]" : ""}>
        <DataTable
          rows={rows}
          rowKey={(r) => r.id}
          empty="ยังไม่มีหนังสือตักเตือน"
          columns={[
            { header: "เลขที่", className: "whitespace-nowrap", cell: (r) => <Link href={`/warnings/${r.id}`} className="font-mono font-semibold text-brand hover:underline">{r.docNo}</Link> },
            { header: "พนักงาน", cell: (r) => <><span className="font-medium">{r.employee.fullName}</span><span className="block text-[11.5px] text-muted">{r.employee.code}{r.employee.nickname ? ` · ${r.employee.nickname}` : ""}</span></> },
            { header: "ความผิด / ระดับ", cell: (r) => <><span>{r.type}</span><span className="block text-[11.5px] text-muted">{r.levelText}</span></> },
            { header: "วันที่", className: "whitespace-nowrap", hideBelow: "md", cell: (r) => fmtDay(r.date) },
            { header: "สถานะ", cell: (r) => <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge> },
          ]}
        />
        {writer && (
          <Section title="ออกหนังสือตักเตือน">
            <WarningForm employees={emps} today={today} issuer={actor.fullName} />
          </Section>
        )}
      </div>
    </>
  );
}
