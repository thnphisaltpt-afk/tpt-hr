import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { Kpi } from "@/components/ui/command";
import { DataTable } from "@/components/ui/data-table";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { listJobSheets } from "@/services/job-wage";
import { JobActions, NewJobButton } from "./job-actions";

export const metadata: Metadata = { title: "ค่าแรงงานซ่อม" };

/** Repair-job labour sheets, newest first: what each job cost in labour and materials. */
export default async function JobWagesPage() {
  const actor = await requireActor("payroll:read");
  const writer = can(actor, "payroll:write");
  const rows = await listJobSheets(actor);
  const sum = (f: (t: (typeof rows)[number]["totals"]) => number) => rows.reduce((a, r) => a + f(r.totals), 0);
  const range = (a: string, b: string) => (a === b ? fmtDay(a) : `${fmtDay(a)} – ${fmtDay(b)}`);
  return (
    <>
      <PageHeader
        title="ตารางค่าแรงงานซ่อม"
        description="แรงงานรายวันของแต่ละงานซ่อม/โครงการ กรอกวันละ 2 ช่อง (ทำงาน / โอที) วันหยุดแยกให้เอง รวมกับค่าวัสดุเป็นยอดสุทธิของงาน"
        actions={
          <>
            {rows.length > 0 && <Link href="/print/job-wages" className={buttonClass("secondary")}><Icon name="printer" size={15} /> พิมพ์ทุกตาราง</Link>}
            {writer && <NewJobButton />}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="จำนวนงาน" value={fmtNumber(rows.length)} unit="งาน" />
        <Kpi label="ค่าแรงรวม" value={fmtMoney(sum((t) => t.labour))} unit="บาท" />
        <Kpi label="ค่าใช้จ่ายอื่นรวม" value={fmtMoney(sum((t) => t.expenses))} unit="บาท" />
        <Kpi label="รวมสุทธิทุกงาน" value={fmtMoney(sum((t) => t.net))} unit="บาท" accent="brand" />
      </div>
      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        empty="ยังไม่มีตารางงาน"
        columns={[
          { header: "ชื่องาน", cell: (r) => <Link href={`/job-wages/${r.id}`} className="font-semibold text-brand hover:underline">{r.name || "(ไม่มีชื่อ)"}</Link> },
          { header: "วันที่", className: "whitespace-nowrap", cell: (r) => range(r.fromDate, r.toDate) },
          { header: "คน", align: "right", className: "tabular-nums", cell: (r) => fmtNumber(r.totals.people) },
          { header: "ค่าแรง", align: "right", className: "tabular-nums", hideBelow: "md", cell: (r) => fmtMoney(r.totals.labour) },
          { header: "ค่าใช้จ่ายอื่น", align: "right", className: "tabular-nums", hideBelow: "md", cell: (r) => fmtMoney(r.totals.expenses) },
          { header: "รวมสุทธิ", align: "right", className: "tabular-nums font-semibold", cell: (r) => fmtMoney(r.totals.net) },
          { header: "", align: "right", cell: (r) => <JobActions id={r.id} name={r.name} writer={writer} /> },
        ]}
      />
    </>
  );
}
