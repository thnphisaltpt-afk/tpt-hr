import type { Metadata } from "next";
import { BulkApproveList } from "@/components/bulk-approve-list";
import { FilterBar, FilterInput, MonthYearFilter } from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { fmtDateTime } from "@/lib/format";
import { param, toQuery, yearOptions, type SearchParams } from "@/lib/search-params";
import { REQUISITION_STATUS } from "@/lib/status-labels";
import { tzParts } from "@/lib/time";
import { userNames } from "@/lib/user-names";
import { listRequisitions } from "@/services/requisition";

export const metadata: Metadata = { title: "พิมพ์ใบเบิกหลายใบ" };

/** C9: tick requisitions of a month and print them in one go (each on its own page). */
export default async function PrintManyRequisitionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const now = tzParts(new Date());
  const month = Number(param(sp, "month")) || now.month;
  const year = Number(param(sp, "year")) || now.year;
  const q = toQuery(sp);
  q.set("month", String(month));
  q.set("year", String(year));
  q.set("pageSize", "100");
  const result = await listRequisitions(actor, q);
  const names = await userNames(result.items.map((r) => r.requesterId));
  return (
    <>
      <PageHeader
        title="พิมพ์ใบเบิกหลายใบ"
        description="เลือกเดือน ติ๊กใบเบิกที่ต้องการ แล้วกดพิมพ์ครั้งเดียว แต่ละใบขึ้นหน้าใหม่ (ครั้งละไม่เกิน 50 ใบ)"
      />
      <FilterBar basePath="/requisitions/print-many">
        <FilterInput label="เลขที่ วัตถุประสงค์ หรือวัสดุ" name="q" defaultValue={param(sp, "q")} />
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
      </FilterBar>
      <BulkApproveList
        noun="ใบ"
        verb="พิมพ์"
        printPath="/print/batch?kind=requisitions"
        emptyTitle="ไม่มีใบเบิกในเดือนนี้"
        emptyText="ลองเลือกเดือนอื่น"
        noteLabel={null}
        footnote={
          result.total > result.items.length
            ? `แสดง ${result.items.length} ใบล่าสุดจาก ${result.total} ใบ · ใช้ช่องค้นหาเพื่อหาใบที่ต้องการ`
            : null
        }
        rows={result.items.map((r) => ({
          id: r.id,
          docNo: r.docNo,
          href: `/requisitions/${r.id}`,
          title: r.purpose,
          detail: REQUISITION_STATUS[r.status]?.label ?? r.status,
          by: names.get(r.requesterId) ?? "-",
          when: fmtDateTime(r.requestedAt),
        }))}
      />
    </>
  );
}
