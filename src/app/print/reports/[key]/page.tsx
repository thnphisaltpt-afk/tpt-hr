import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import { describeFilters } from "@/components/report-filters";
import { ReportTable } from "@/components/report-table";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { toQuery, type SearchParams } from "@/lib/search-params";
import {
  findReport,
  parseReportFilters,
  REPORT_ROW_LIMIT,
  totalsRow,
} from "@/services/reports";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ key: string }>;
}): Promise<Metadata> {
  return {
    title: `พิมพ์ ${findReport((await params).key)?.title ?? "รายงาน"}`,
  };
}

/** Printable version of any report, with the same filters as the screen. */
export default async function PrintReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("report:read");
  const def = findReport((await params).key);
  if (!def) notFound();
  if (!can(actor, def.permission)) redirect("/forbidden");
  const sp = await searchParams;
  const qs = toQuery(sp);
  const [rows, filterText] = await Promise.all([
    def.run(parseReportFilters(qs), REPORT_ROW_LIMIT + 1),
    describeFilters(def, sp),
  ]);
  const data = rows.slice(0, REPORT_ROW_LIMIT);

  return (
    <PrintDocument
      title={def.title}
      subtitle={filterText}
      preparedBy={actor.fullName}
      backHref={`/reports/${def.key}?${qs}`}
      signatures={["ผู้จัดทำรายงาน", "ผู้ตรวจสอบ"]}
    >
      {data.length === 0 ? (
        <p className="border border-dashed border-gray-400 p-4 text-center text-gray-600">
          ไม่พบข้อมูลตามตัวกรอง
        </p>
      ) : (
        <ReportTable
          columns={def.columns}
          rows={data}
          totals={totalsRow(def, data)}
          variant="print"
        />
      )}
      {rows.length > REPORT_ROW_LIMIT && (
        <p className="mt-2 text-[10px]">
          * แสดง {REPORT_ROW_LIMIT.toLocaleString()} แถวแรก
          กรุณาใช้ตัวกรองให้แคบลง
        </p>
      )}
    </PrintDocument>
  );
}
