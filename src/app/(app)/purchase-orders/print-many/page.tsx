import type { Metadata } from "next";
import { BulkApproveList } from "@/components/bulk-approve-list";
import { FilterBar, FilterInput, MonthYearFilter } from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { fmtDay, fmtMoney } from "@/lib/format";
import { param, toQuery, yearOptions, type SearchParams } from "@/lib/search-params";
import { PO_STATUS } from "@/lib/status-labels";
import { tzParts } from "@/lib/time";
import { listPurchaseOrders } from "@/services/purchasing";

export const metadata: Metadata = { title: "พิมพ์ใบสั่งซื้อหลายใบ" };

/** C9: tick purchase orders of a month and print them in one go (each on its own page). */
export default async function PrintManyPurchaseOrdersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireActor("po:read");
  const sp = await searchParams;
  const now = tzParts(new Date());
  const month = Number(param(sp, "month")) || now.month;
  const year = Number(param(sp, "year")) || now.year;
  const q = toQuery(sp);
  q.set("month", String(month));
  q.set("year", String(year));
  q.set("pageSize", "100");
  const result = await listPurchaseOrders(q);
  return (
    <>
      <PageHeader
        title="พิมพ์ใบสั่งซื้อหลายใบ"
        description="เลือกเดือน ติ๊กใบสั่งซื้อที่ต้องการ แล้วกดพิมพ์ครั้งเดียว แต่ละใบขึ้นหน้าใหม่ (ครั้งละไม่เกิน 50 ใบ)"
      />
      <FilterBar basePath="/purchase-orders/print-many">
        <FilterInput label="เลขที่หรือรายการสินค้า" name="q" defaultValue={param(sp, "q")} />
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
      </FilterBar>
      <BulkApproveList
        noun="ใบ"
        verb="พิมพ์"
        printPath="/print/batch?kind=purchase-orders"
        emptyTitle="ไม่มีใบสั่งซื้อในเดือนนี้"
        emptyText="ลองเลือกเดือนอื่น"
        noteLabel={null}
        footnote={
          result.total > result.items.length
            ? `แสดง ${result.items.length} ใบล่าสุดจาก ${result.total} ใบ · ใช้ช่องค้นหาเพื่อหาใบที่ต้องการ`
            : null
        }
        rows={result.items.map((p) => ({
          id: p.id,
          docNo: p.docNo,
          href: `/purchase-orders/${p.id}`,
          title: p.supplier.name,
          detail: PO_STATUS[p.status]?.label ?? p.status,
          by: `${p.items.length} รายการ`,
          when: fmtDay(p.orderDate),
          amount: `${fmtMoney(p.grandTotal)} บาท`,
        }))}
      />
    </>
  );
}
