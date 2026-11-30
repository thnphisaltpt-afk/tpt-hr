import type { Metadata } from "next";
import { BulkMenu } from "@/components/ui/bulk-menu";
import { exportHref } from "@/lib/export-href";
import { compactUi } from "@/lib/ui-mode";
import Link from "next/link";
import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { backdatedAt } from "@/lib/backdated";
import { StatusBadge } from "@/components/ui/badge";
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
import { Kpi } from "@/components/ui/command";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtMonth } from "@/lib/format";
import {
  param,
  toQuery,
  yearOptions,
  type SearchParams,
} from "@/lib/search-params";
import { MATERIAL_RETURN_STATUS } from "@/lib/status-labels";
import { listMaterialReturns } from "@/services/material-return";

export const metadata: Metadata = { title: "คืนวัสดุเหลือใช้" };

type Row = Awaited<ReturnType<typeof listMaterialReturns>>["items"][number];

export default async function MaterialReturnsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("return:create");
  const compact = compactUi();
  const sp = await searchParams;
  const query = toQuery(sp);
  const result = await listMaterialReturns(actor, query);
  const returnGroups = await prisma.materialReturn.groupBy({
    by: ["status"],
    _count: true,
    where: can(actor, "return:read_all") ? {} : { returnerId: actor.id },
  });
  const returnCount = (s: string) =>
    returnGroups.find((g) => g.status === s)?._count ?? 0;
  const names = new Map(
    (
      await prisma.user.findMany({
        where: {
          id: { in: [...new Set(result.items.map((r) => r.returnerId))] },
        },
        select: { id: true, fullName: true },
      })
    ).map((u) => [u.id, u.fullName]),
  );
  const month = Number(param(sp, "month")) || undefined;
  const year = Number(param(sp, "year")) || undefined;

  const columns: Column<Row>[] = [
    {
      header: "เลขที่ใบคืน",
      className: "whitespace-nowrap",
      cell: (r) => (
        <>
          <Link
            href={`/material-returns/${r.id}`}
            className="font-mono text-brand hover:underline"
          >
            {r.docNo}
          </Link>
          <BackdatedBadge
            show={backdatedAt(r.returnedAt, r.createdAt)}
            at={r.returnedAt}
            keyedAt={r.createdAt}
            className="ml-2"
          />
        </>
      ),
    },
    {
      header: "วันที่คืน",
      className: "whitespace-nowrap",
      cell: (r) => fmtDateTime(r.returnedAt),
      hideBelow: "md",
    },
    {
      header: "ผู้คืน",
      className: "whitespace-nowrap",
      cell: (r) => names.get(r.returnerId) ?? "-",
      hideBelow: "lg",
    },
    {
      header: "ใบเบิกอ้างอิง",
      className: "whitespace-nowrap font-mono text-xs",
      cell: (r) =>
        r.requisition?.docNo ?? (
          <span className="font-sans text-muted">ไม่อ้างอิง</span>
        ),
    },
    {
      header: "รายการวัสดุ",
      className: "min-w-[10rem] max-w-[16rem]",
      cell: (r) => (
        <span className="block truncate text-sm">
          {r.items
            .map(
              (i) =>
                `${i.material.name} × ${Number(i.returnQty).toLocaleString()}`,
            )
            .join(", ")}
        </span>
      ),
    },
    {
      header: "สถานะ",
      cell: (r) => (
        <StatusBadge map={MATERIAL_RETURN_STATUS} value={r.status} />
      ),
    },
    {
      header: "การจัดการ",
      align: "right",
      className: "whitespace-nowrap",
      cell: (r) => (
        <Link
          href={`/material-returns/${r.id}`}
          className="text-sm text-brand hover:underline"
        >
          {can(actor, "return:inspect") && r.status === "SUBMITTED"
            ? "ตรวจรับ"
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
        title="คืนวัสดุเหลือใช้"
        help="ใช้สำหรับวัสดุที่เบิกไปแล้วเหลือใช้ แยกจากการคืนอุปกรณ์ที่ยืม"
        description={`รับวัสดุที่เหลือจากการเบิกกลับเข้าคลัง${month && year ? ` · ${fmtMonth(year, month)}` : ""}`}
        actions={
          <>
            <BulkMenu items={[can(actor, "return:inspect") && { href: "/material-returns/inspect", label: "ตรวจรับหลายใบ", hint: "ใบที่ของครบและสภาพดี" }]} />
            <ButtonLink href="/material-returns/new">
              <Icon name="plus" size={16} /> สร้างใบคืนวัสดุ
            </ButtonLink>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Kpi
          href="/material-returns?status=SUBMITTED"
          label="รอตรวจรับ"
          value={String(returnCount("SUBMITTED"))}
          unit="ใบ"
          icon="clock"
          tone="warning"
          accent={returnCount("SUBMITTED") ? "warning" : "none"}
          colorValue
          hint="คลังยังไม่ได้ตรวจรับ"
        />
        <Kpi
          href="/material-returns?status=ACCEPTED"
          label="ตรวจรับแล้ว"
          value={String(returnCount("ACCEPTED"))}
          unit="ใบ"
          icon="check"
          tone="success"
          accent="success"
          colorValue
          hint="ของใช้งานได้กลับเข้าสต็อกแล้ว"
        />
        <Kpi
          href="/material-returns?status=REJECTED"
          label="ไม่รับคืน"
          value={String(returnCount("REJECTED"))}
          unit="ใบ"
          icon="alert"
          tone="danger"
          hint="ไม่มีผลกับสต็อก"
        />
      </div>
      <FilterBar basePath="/material-returns">
        <FilterInput
          label="เลขที่ใบคืนหรือใบเบิก"
          name="q"
          defaultValue={param(sp, "q")}
        />
        <FilterSelect
          label="สถานะ"
          name="status"
          defaultValue={param(sp, "status")}
          options={Object.entries(MATERIAL_RETURN_STATUS).map(([value, s]) => ({
            value,
            label: s.label,
          }))}
        />
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
      </FilterBar>
      <DataTable
        columns={columns}
        rows={result.items}
        rowKey={(r) => r.id}
        rowHref={(r) => `/material-returns/${r.id}`}
        empty={
          <EmptyState
            icon="return"
            title="ไม่พบใบคืนวัสดุ"
            description={query.size ? "ลองเปลี่ยนหรือล้างตัวกรอง" : undefined}
          />
        }
      />
      <Pagination
        basePath="/material-returns"
        params={Object.fromEntries(query)}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        pageSize={result.pageSize}
      />
    </>
  );
}
