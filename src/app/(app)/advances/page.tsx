import type { Metadata } from "next";
import { Kpi } from "@/components/ui/command";
import { DataTable } from "@/components/ui/data-table";
import { FilterBar, FilterSelect } from "@/components/ui/filter-bar";
import { PageHeader, Section } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { bangkokNow } from "@/lib/clock";
import { prisma } from "@/lib/db";
import { fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { employeeOptions } from "@/lib/options";
import { monthOptions } from "@/lib/request-status";
import { param, type SearchParams } from "@/lib/search-params";
import { dayOf } from "@/lib/workday";
import { AdvanceForm, DeleteAdvance } from "./advance-form";

export const metadata: Metadata = { title: "เงินเบิก" };

/** Salary advances of a month: list on the left, the form to record one on the right. Deducted in the period of the date. */
export default async function AdvancesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("payroll:read");
  const sp = await searchParams;
  const today = bangkokNow().date;
  const month = /^\d{4}-\d{2}$/.test(param(sp, "month") ?? "") ? param(sp, "month")! : today.slice(0, 7);
  const first = dayOf(`${month}-01`);
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const writer = can(actor, "payroll:write");
  const [rows, emps] = await Promise.all([
    prisma.advance.findMany({ where: { date: { gte: first, lt: next } }, orderBy: { date: "desc" }, include: { employee: { select: { code: true, fullName: true } } } }),
    writer ? employeeOptions() : [],
  ]);
  const p1 = rows.filter((r) => r.date.getUTCDate() <= 15).reduce((n, r) => n + Number(r.amount), 0);
  const p2 = rows.filter((r) => r.date.getUTCDate() > 15).reduce((n, r) => n + Number(r.amount), 0);
  return (
    <>
      <PageHeader title="เงินเบิก" description="เงินเบิกล่วงหน้า หักในงวดของวันที่เบิก (1–15 หักงวด 1, 16–สิ้นเดือน หักงวด 2)" />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Kpi label="รายการเดือนนี้" value={fmtNumber(rows.length)} unit="รายการ" />
        <Kpi label="หักงวด 1" value={fmtMoney(p1)} unit="บาท" accent="brand" />
        <Kpi label="หักงวด 2" value={fmtMoney(p2)} unit="บาท" accent="brand" />
      </div>
      <FilterBar basePath="/advances">
        <FilterSelect label="เดือน" name="month" defaultValue={month} options={monthOptions(today)} />
      </FilterBar>
      <div className={writer ? "grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]" : ""}>
        <DataTable
          rows={rows}
          rowKey={(r) => r.id}
          columns={[
            { header: "วันที่", className: "whitespace-nowrap", cell: (r) => fmtDay(r.date) },
            { header: "พนักงาน", cell: (r) => <><span className="font-medium">{r.employee.fullName}</span><span className="block font-mono text-[11.5px] text-muted">{r.docNo ?? r.employee.code}</span></> },
            { header: "จำนวน", align: "right", className: "tabular-nums", cell: (r) => fmtMoney(r.amount) },
            { header: "หักงวด", cell: (r) => (r.date.getUTCDate() <= 15 ? "งวด 1" : "งวด 2") },
            { header: "หมายเหตุ", hideBelow: "lg", cell: (r) => r.note ?? "-" },
            ...(writer ? [{ header: "จัดการ", align: "right" as const, cell: (r: (typeof rows)[number]) => <DeleteAdvance id={r.id} label={`${r.employee.fullName} ${fmtMoney(r.amount)} บาท`} /> }] : []),
          ]}
        />
        {writer && (
          <Section title="บันทึกเงินเบิก">
            <AdvanceForm employees={emps} today={today} />
          </Section>
        )}
      </div>
    </>
  );
}
