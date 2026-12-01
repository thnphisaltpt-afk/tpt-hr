import type { Metadata } from "next";
import Link from "next/link";
import { Kpi } from "@/components/ui/command";
import { DataTable } from "@/components/ui/data-table";
import { FilterBar, FilterInput, FilterSelect } from "@/components/ui/filter-bar";
import { PageHeader, Section } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { bangkokNow } from "@/lib/clock";
import { prisma } from "@/lib/db";
import { fmtDay, fmtNumber } from "@/lib/format";
import { FORMS, FORM_CATEGORIES } from "@/lib/hr-forms";
import { param, type SearchParams } from "@/lib/search-params";
import { ymd } from "@/lib/workday";
import { listHrDocuments } from "@/services/hr-forms";
import { HrFormCreate } from "./hr-form-create";

export const metadata: Metadata = { title: "แบบฟอร์ม HR" };

/** Issue a form (36 templates in 6 groups, following an employee's journey) and find any issued before. */
export default async function HrFormsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("document:write");
  const sp = await searchParams;
  const formFilter = param(sp, "form");
  const search = param(sp, "q") ?? "";
  const [docs, emps] = await Promise.all([
    listHrDocuments(actor, { search, form: formFilter ? Number(formFilter) : undefined }),
    prisma.employee.findMany({ where: { status: "ACTIVE" }, orderBy: { code: "asc" }, include: { department: { select: { name: true } } } }),
  ]);
  const year = bangkokNow().date.slice(0, 4);
  return (
    <>
      <PageHeader title="แบบฟอร์ม HR" description="ออกเอกสาร HR ตั้งแต่รับสมัครจนถึงหลังเลิกจ้าง ข้อมูลพนักงานกรอกให้อัตโนมัติ ทุกฉบับมีเลขที่และเก็บประวัติไว้เปิดพิมพ์ซ้ำได้" />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Kpi label="เอกสารทั้งหมด" value={fmtNumber(docs.length)} unit="ฉบับ" />
        <Kpi label={`ออกในปี ${Number(year) + 543}`} value={fmtNumber(docs.filter((d) => ymd(d.date).startsWith(year)).length)} unit="ฉบับ" />
        <Kpi label="แบบฟอร์มที่มี" value={fmtNumber(FORMS.length)} unit="แบบ" />
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <FilterBar basePath="/hr-forms">
            <FilterInput label="ค้นหา" name="q" defaultValue={search} placeholder="เลขที่ ชื่อ หรือชื่อแบบฟอร์ม" />
            <FilterSelect label="แบบฟอร์ม" name="form" defaultValue={formFilter ?? ""} options={FORMS.filter((f) => f.template !== null || f.index === 16 || f.index === 18).map((f) => ({ value: String(f.index), label: `${f.index + 1}. ${f.title}` }))} />
          </FilterBar>
          <DataTable
            rows={docs}
            rowKey={(d) => d.id}
            empty="ยังไม่มีเอกสาร"
            columns={[
              { header: "เลขที่", className: "whitespace-nowrap", cell: (d) => <Link href={`/hr-forms/${d.id}`} className="font-mono font-semibold text-brand hover:underline">{d.docNo}</Link> },
              { header: "แบบฟอร์ม", cell: (d) => d.type },
              { header: "ชื่อ", cell: (d) => d.personName ?? "-" },
              { header: "วันที่", className: "whitespace-nowrap", hideBelow: "md", cell: (d) => fmtDay(d.date) },
            ]}
          />
        </div>
        <Section title="ออกเอกสารใหม่">
          <HrFormCreate
            forms={FORMS.map((f) => ({ index: f.index, category: f.category, title: f.title, fields: f.fields }))}
            categories={FORM_CATEGORIES}
            employees={emps.map((e) => ({ id: e.id, label: `${e.code} · ${e.fullName}`, name: e.fullName, pos: e.position ?? "", dept: e.department?.name ?? "", pay: e.payRate.toString(), hire: e.hireDate ? ymd(e.hireDate) : "", posa: e.positionAllowance.toString() }))}
            today={bangkokNow().date}
          />
        </Section>
      </div>
    </>
  );
}
