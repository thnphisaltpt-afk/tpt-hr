import type { Metadata } from "next";
import { BulkMenu } from "@/components/ui/bulk-menu";
import { exportHref } from "@/lib/export-href";
import { compactUi } from "@/lib/ui-mode";
import Link from "next/link";
import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { backdatedAt } from "@/lib/backdated";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FilterBar,
  FilterInput,
  FilterSelect,
  MonthYearFilter,
} from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtMoney, fmtMonth } from "@/lib/format";
import {
  param,
  toQuery,
  yearOptions,
  type SearchParams,
} from "@/lib/search-params";
import { LOAN_STATUS, REQUISITION_STATUS } from "@/lib/status-labels";
import { jobCosts } from "@/services/job-cost";
import { listRequisitions } from "@/services/requisition";

export const metadata: Metadata = { title: "เบิกวัสดุและอุปกรณ์" };

type Row = Awaited<ReturnType<typeof listRequisitions>>["items"][number];

export default async function RequisitionsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("requisition:create");
  const sp = await searchParams;
  const query = toQuery(sp);
  const result = await listRequisitions(actor, query);
  const pendingApproval = can(actor, "requisition:approve")
    ? await prisma.requisition.count({ where: { status: "PENDING_APPROVAL" } })
    : 0;
  const [users, costs] = await Promise.all([
    prisma.user.findMany({
      where: {
        id: { in: [...new Set(result.items.map((r) => r.requesterId))] },
      },
      select: { id: true, fullName: true },
    }),
    jobCosts(result.items.map((r) => r.id)),
  ]);
  const names = new Map(users.map((u) => [u.id, u.fullName]));
  const month = Number(param(sp, "month")) || undefined;
  const year = Number(param(sp, "year")) || undefined;

  const compact = compactUi();
  const columns: Column<Row>[] = [
    {
      header: "เลขที่ใบเบิก",
      className: "whitespace-nowrap",
      cell: (r) => (
        <>
          <Link
            href={`/requisitions/${r.id}`}
            className="font-mono text-brand hover:underline"
          >
            {r.docNo}
          </Link>
          <BackdatedBadge
            show={backdatedAt(r.requestedAt, r.createdAt)}
            at={r.requestedAt}
            keyedAt={r.createdAt}
            className="ml-2"
          />
        </>
      ),
    },
    {
      header: "วันที่ขอเบิก",
      className: "whitespace-nowrap",
      cell: (r) => fmtDateTime(r.requestedAt),
      hideBelow: "md",
    },
    {
      header: "ผู้ขอเบิก",
      className: "whitespace-nowrap",
      cell: (r) => names.get(r.requesterId) ?? "-",
      hideBelow: "xl",
    },
    {
      header: "งาน / รายการ",
      className: "min-w-[12rem] max-w-[20rem]",
      cell: (r) => (
        <span className="block">
          <span className="block truncate font-medium">{r.purpose}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted">
            {r.job && (
              <span
                className="inline-flex min-w-0 items-center gap-1 font-medium text-fg/75"
                title={r.job.name}
              >
                <Icon name="job" size={12} className="shrink-0" />
                <span className="truncate">{r.job.docNo}</span>
              </span>
            )}
            {r.items.length > 0 && (
              <span
                className="inline-flex min-w-0 items-center gap-1"
                title={r.items.map((i) => i.material.name).join(", ")}
              >
                <Icon name="materials" size={12} className="shrink-0" />
                <span className="truncate">วัสดุ {r.items.length} รายการ</span>
              </span>
            )}
            {r.loan && (
              <span className="inline-flex items-center gap-1">
                <Icon name="equipment" size={12} />
                อุปกรณ์ {r.loan.items.length} รายการ
              </span>
            )}
          </span>
        </span>
      ),
    },
    {
      header: "สถานะ",
      cell: (r) => (
        <span className="flex flex-col items-start gap-1">
          <StatusBadge map={REQUISITION_STATUS} value={r.status} />
          {r.loan &&
            ["ON_LOAN", "PARTIALLY_RETURNED", "RETURNED"].includes(
              r.loan.status,
            ) && (
              <Badge
                tone={LOAN_STATUS[r.loan.displayStatus]?.tone ?? "neutral"}
              >
                อุปกรณ์: {LOAN_STATUS[r.loan.displayStatus]?.label}
              </Badge>
            )}
        </span>
      ),
    },
    {
      header: "ค่าใช้จ่ายงาน",
      align: "right",
      className: "whitespace-nowrap",
      hideBelow: "lg",
      cell: (r) => {
        const c = costs.get(r.id);
        return c && !c.total.isZero() ? (
          <span className="font-medium tabular-nums">{fmtMoney(c.total)}</span>
        ) : (
          <span className="text-muted">-</span>
        );
      },
    },
    {
      header: "การจัดการ",
      align: "right",
      className: "whitespace-nowrap",
      cell: (r) => (
        <Link
          href={`/requisitions/${r.id}`}
          className="text-sm text-brand hover:underline"
        >
          {(r.status === "APPROVED" || r.status === "PARTIALLY_ISSUED") &&
          (can(actor, "stock:issue") || (r.loan && can(actor, "loan:handle")))
            ? "จ่ายของ"
            : compact
              ? ""
              : "ดูรายละเอียด"}
        </Link>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="เบิกวัสดุและอุปกรณ์"
        description={`${can(actor, "requisition:read_all") ? "ใบเบิกทั้งหมด" : "ใบเบิกของคุณ"} — ใบเดียวต่องาน ทั้งวัสดุ อุปกรณ์ที่ยืม และค่าใช้จ่ายของงาน${month && year ? ` · ${fmtMonth(year, month)}` : ""}`}
        actions={
          <>
            <BulkMenu
              items={[
                can(actor, "stock:issue") && { href: "/requisitions/issue", label: "จ่ายของหลายใบเบิก", hint: "จ่ายครบตามที่อนุมัติในครั้งเดียว" },
                can(actor, "requisition:approve") && { href: "/requisitions/approve", label: `อนุมัติหลายใบ${pendingApproval ? ` (รอ ${pendingApproval} ใบ)` : ""}` },
                { href: "/requisitions/print-many", label: "พิมพ์หลายใบ", hint: "แต่ละใบขึ้นหน้าใหม่" },
                { href: "/requisitions/drafts", label: "ยกเลิกใบร่าง", hint: "ใบที่บันทึกร่างไว้แต่ไม่ได้ส่ง" },
                { href: exportHref("requisitions", query), label: "ส่งออก Excel", hint: "รายการตามตัวกรองที่ใช้อยู่", download: true },
              ]}
            />
            <ButtonLink href="/requisitions/new">
              <Icon name="plus" size={16} /> สร้างใบเบิก
            </ButtonLink>
          </>
        }
      />
      <FilterBar basePath="/requisitions">
        <FilterInput
          label="เลขที่ใบเบิก เลขที่งาน วัสดุ หรืออุปกรณ์"
          name="q"
          defaultValue={param(sp, "q")}
        />
        <FilterSelect
          label="สถานะ"
          name="status"
          defaultValue={param(sp, "status")}
          options={[
            { value: "TO_ISSUE", label: "รอจ่าย (อนุมัติแล้ว + จ่ายบางส่วน)" },
            ...Object.entries(REQUISITION_STATUS).map(([value, s]) => ({
              value,
              label: s.label,
            })),
          ]}
        />
        <FilterSelect
          label="มีรายการ"
          name="kind"
          defaultValue={param(sp, "kind")}
          options={[
            { value: "MATERIAL", label: "มีวัสดุ" },
            { value: "EQUIPMENT", label: "มีอุปกรณ์ที่ยืม" },
          ]}
        />
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
      </FilterBar>
      <DataTable
        columns={columns}
        rows={result.items}
        rowKey={(r) => r.id}
        rowHref={(r) => `/requisitions/${r.id}`}
        empty={
          <EmptyState
            icon="requisition"
            title="ไม่พบใบเบิก"
            description={
              query.size ? "ลองเปลี่ยนหรือล้างตัวกรอง" : "เริ่มต้นด้วยการสร้างใบเบิก"
            }
          />
        }
      />
      <Pagination
        basePath="/requisitions"
        params={Object.fromEntries(query)}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        pageSize={result.pageSize}
      />
    </>
  );
}
