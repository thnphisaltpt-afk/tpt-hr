import type { Metadata } from "next";
import { Icon } from "@/components/ui/icon";
import { ButtonLink } from "@/components/ui/button";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FilterBar,
  FilterInput,
  FilterSelect,
} from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Kpi } from "@/components/ui/command";
import { prisma } from "@/lib/db";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { fmtDate, fmtDay, fmtMoney, todayInput } from "@/lib/format";
import { param, toQuery, type SearchParams } from "@/lib/search-params";
import { JOB_STATUS } from "@/lib/status-labels";
import { listJobs } from "@/services/job";
import { JobDialog } from "./job-dialog";

export const metadata: Metadata = { title: "สรุปงาน" };

type Row = Awaited<ReturnType<typeof listJobs>>["items"][number];

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("requisition:read_all");
  const sp = await searchParams;
  const query = toQuery(sp);
  const result = await listJobs(actor, query);
  const jobGroups = await prisma.job.groupBy({ by: ["status"], _count: true });
  const jobCount = (x: string) =>
    jobGroups.find((g) => g.status === x)?._count ?? 0;

  const columns: Column<Row>[] = [
    {
      header: "เลขที่งาน",
      className: "whitespace-nowrap",
      cell: (j) => (
        <Link
          href={`/jobs/${j.id}`}
          className="font-mono text-brand hover:underline"
        >
          {j.docNo}
        </Link>
      ),
    },
    {
      header: "งาน",
      className: "min-w-[12rem] max-w-[22rem]",
      cell: (j) => (
        <span className="block">
          <span className="block truncate font-medium">{j.name}</span>
          {(j.location || j.customer) && (
            <span className="block truncate text-xs text-muted">
              {[j.location, j.customer].filter(Boolean).join(" · ")}
            </span>
          )}
        </span>
      ),
    },
    {
      header: "ช่วงเวลา",
      className: "whitespace-nowrap",
      hideBelow: "md",
      cell: (j) => (
        <span className="text-sm">
          {fmtDay(j.startDate)} – {j.endDate ? fmtDay(j.endDate) : "ปัจจุบัน"}
          {j.lastAt && (
            <span className="block text-xs text-muted">
              เบิกล่าสุด {fmtDate(j.lastAt)}
            </span>
          )}
        </span>
      ),
    },
    {
      header: "ใบเบิก",
      align: "right",
      className: "whitespace-nowrap tabular-nums",
      cell: (j) => (
        <span>
          {j.requisitionCount} ใบ
          {j.tripCount > 0 && (
            <span className="block text-xs text-muted">
              ใบเบิกรถ {j.tripCount} ใบ
            </span>
          )}
        </span>
      ),
    },
    {
      header: "ค่าใช้จ่ายรวม",
      align: "right",
      className: "whitespace-nowrap",
      cell: (j) =>
        j.cost.total.isZero() ? (
          <span className="text-muted">-</span>
        ) : (
          <span className="font-semibold tabular-nums">
            {fmtMoney(j.cost.total)}
          </span>
        ),
    },
    {
      header: "สถานะ",
      cell: (j) => <StatusBadge map={JOB_STATUS} value={j.status} />,
    },
  ];

  return (
    <>
      <PageHeader
        title="สรุปงาน"
        description="หนึ่งงานรวมได้หลายใบเบิกและใบเบิกรถ (เบิกหลายครั้ง หลายวัน) — ดูค่าใช้จ่ายทั้งหมดของงานในที่เดียว"
        actions={
          <>
            {can(actor, "report:read") && (
              <ButtonLink href="/reports/job-costs" variant="secondary">
                <Icon name="printer" size={16} /> พิมพ์รายงาน
              </ButtonLink>
            )}
            {can(actor, "requisition:approve") && (
              <JobDialog today={todayInput()} />
            )}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Kpi
          href="/jobs?status=OPEN"
          label="งานที่เปิดอยู่"
          value={String(jobCount("OPEN"))}
          unit="งาน"
          icon="job"
          hint="ยังเพิ่มใบเบิกเข้างานได้"
        />
        <Kpi
          href="/jobs?status=CLOSED"
          label="ปิดงานแล้ว"
          value={String(jobCount("CLOSED"))}
          unit="งาน"
          icon="check"
          tone="success"
          accent="success"
          colorValue
          hint="เปิดอีกครั้งได้ถ้าต้องเพิ่มใบเบิก"
        />
      </div>
      <FilterBar basePath="/jobs">
        <FilterInput
          label="เลขที่งาน ชื่องาน สถานที่ เลขที่ใบเบิก หรือใบเบิกรถ"
          name="q"
          defaultValue={param(sp, "q")}
        />
        <FilterSelect
          label="สถานะ"
          name="status"
          defaultValue={param(sp, "status")}
          options={Object.entries(JOB_STATUS).map(([value, s]) => ({
            value,
            label: s.label,
          }))}
        />
      </FilterBar>
      <DataTable
        columns={columns}
        rows={result.items}
        rowKey={(j) => j.id}
        rowHref={(j) => `/jobs/${j.id}`}
        empty={
          <EmptyState
            icon="job"
            title="ยังไม่มีงาน"
            description={
              query.size
                ? "ลองเปลี่ยนหรือล้างตัวกรอง"
                : can(actor, "requisition:approve")
                  ? "กด “เปิดงานใหม่” แล้วเลือกงานนี้ตอนสร้างใบเบิก หรือเพิ่มใบเบิกที่มีอยู่เข้างาน"
                  : "ผู้จัดการเป็นผู้เปิดงาน"
            }
          />
        }
      />
      <Pagination
        basePath="/jobs"
        params={Object.fromEntries(query)}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        pageSize={result.pageSize}
      />
    </>
  );
}
