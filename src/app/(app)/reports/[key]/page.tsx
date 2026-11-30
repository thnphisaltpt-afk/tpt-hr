import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ReportFilters, describeFilters } from "@/components/report-filters";
import { ReportTable } from "@/components/report-table";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { toQuery, type SearchParams } from "@/lib/search-params";
import {
  findReport,
  parseReportFilters,
  REPORT_ROW_LIMIT,
  totalsRow,
} from "@/services/reports";

/** On-screen rows are capped; the CSV carries up to REPORT_ROW_LIMIT rows. */
const SCREEN_LIMIT = 500;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ key: string }>;
}): Promise<Metadata> {
  return { title: findReport((await params).key)?.title ?? "รายงาน" };
}

export default async function ReportPage({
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
  const shown = rows.slice(0, SCREEN_LIMIT);
  const capped = Math.min(rows.length, REPORT_ROW_LIMIT);

  return (
    <>
      <PageHeader
        title={def.title}
        description={`${def.description} · ${filterText}`}
        actions={
          <>
            <a
              href={`/print/reports/${def.key}?${qs}`}
              target="_blank"
              rel="noreferrer"
              className={buttonClass("secondary", "sm")}
            >
              <Icon name="printer" size={14} /> พิมพ์ / PDF
            </a>
            {can(actor, "report:export") && (
              <a
                href={`/api/reports/${def.key}/export?${qs}`}
                className={buttonClass("secondary", "sm")}
              >
                <Icon name="download" size={14} /> ส่งออก CSV
              </a>
            )}
          </>
        }
      />
      <ReportFilters def={def} sp={sp} />
      {rows.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="report"
            title="ไม่พบข้อมูลตามตัวกรอง"
            description="ลองเปลี่ยนช่วงวันที่หรือตัวกรอง"
          />
        </div>
      ) : (
        <>
          <p className="mb-2 flex items-center gap-1.5 text-sm text-muted">
            <span
              className="h-1.5 w-1.5 rounded-full bg-brand"
              aria-hidden="true"
            />
            {rows.length > SCREEN_LIMIT
              ? `แสดง ${SCREEN_LIMIT.toLocaleString()} แถวแรกจาก ${capped.toLocaleString()}${rows.length > REPORT_ROW_LIMIT ? "+" : ""} แถว — ส่งออก CSV เพื่อดูทั้งหมด หรือใช้ตัวกรองให้แคบลง`
              : `${rows.length.toLocaleString()} แถว`}
          </p>
          <ReportTable
            columns={def.columns}
            rows={shown}
            totals={rows.length <= SCREEN_LIMIT ? totalsRow(def, shown) : null}
          />
        </>
      )}
    </>
  );
}
