import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterBar, FilterInput, FilterSelect } from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { Kpi } from "@/components/ui/command";
import { Thumb } from "@/components/ui/thumb";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtMoney, fmtNumber } from "@/lib/format";
import { masterOptions } from "@/lib/options";
import { param, type SearchParams } from "@/lib/search-params";
import { listEmployees, type EmployeeView } from "@/services/employee";

export const metadata: Metadata = { title: "แฟ้มพนักงาน" };

/**
 * Employee list. F-pattern: the head counts across the top, then one search row, then the table with code and name
 * at the left edge. Click a row for the full file.
 */
export default async function EmployeesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("employee:read");
  const sp = await searchParams;
  const status = param(sp, "status") === "RESIGNED" ? "RESIGNED" : "ACTIVE";
  const payType = (["MONTHLY", "DAILY"] as const).find((t) => t === param(sp, "payType"));
  const [rows, opts, counts, noSso] = await Promise.all([
    listEmployees(actor, { search: param(sp, "q"), departmentId: param(sp, "departmentId"), siteId: param(sp, "siteId"), payType, status }),
    masterOptions(),
    prisma.employee.groupBy({ by: ["status", "payType"], _count: true }),
    prisma.employee.count({ where: { status: "ACTIVE", noSocialSecurity: true } }),
  ]);
  const n = (s: string, t?: string) => counts.filter((c) => c.status === s && (!t || c.payType === t)).reduce((x, c) => x + c._count, 0);
  const filtered = ["q", "departmentId", "siteId", "payType"].some((k) => param(sp, k));
  const writer = can(actor, "employee:write");

  const columns: Column<EmployeeView>[] = [
    { header: "รูป", hideBelow: "sm", cell: (e) => <Thumb attachmentId={e.photoId} alt={e.fullName} icon="users" size={36} className="rounded-full" /> },
    {
      header: "รหัส",
      className: "whitespace-nowrap",
      cell: (e) => (
        <Link href={`/employees/${e.id}`} className="font-mono text-brand-ink hover:underline">
          {e.code}
        </Link>
      ),
    },
    {
      header: "ชื่อ-นามสกุล",
      className: "min-w-[12rem]",
      cell: (e) => (
        <span className="block">
          <span className="font-medium">{e.fullName}</span>
          {e.nickname && <span className="text-muted"> ({e.nickname})</span>}
          <span className="block text-xs text-muted">{e.position ?? "-"}</span>
        </span>
      ),
    },
    { header: "แผนก", hideBelow: "md", className: "whitespace-nowrap", cell: (e) => e.department?.name ?? "-" },
    { header: "ไซต์ประจำ", hideBelow: "lg", className: "whitespace-nowrap", cell: (e) => e.site?.name ?? "-" },
    {
      header: "ประเภท",
      cell: (e) => (
        <span className="inline-flex flex-wrap gap-1">
          <Badge tone={e.payType === "MONTHLY" ? "info" : "neutral"}>{e.payType === "MONTHLY" ? "รายเดือน" : "รายวัน"}</Badge>
          {e.noSocialSecurity && <Badge tone="warning">ไม่เข้า สปส.</Badge>}
        </span>
      ),
    },
    {
      header: "ค่าจ้าง",
      align: "right",
      hideBelow: "md",
      className: "whitespace-nowrap tabular-nums",
      cell: (e) => (e.payRate == null ? <span className="text-muted">-</span> : <>{fmtMoney(e.payRate)} <span className="text-xs text-muted">{e.payType === "MONTHLY" ? "/เดือน" : "/วัน"}</span></>),
    },
  ];

  return (
    <>
      <PageHeader
        title="แฟ้มพนักงาน"
        description="ข้อมูลพนักงาน บัตร QR และเอกสารประจำตัว"
        actions={
          writer ? (
            <ButtonLink href="/employees/new">
              <Icon name="plus" size={16} /> เพิ่มพนักงาน
            </ButtonLink>
          ) : undefined
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="พนักงานปัจจุบัน" value={fmtNumber(n("ACTIVE"))} unit="คน" href="/employees" />
        <Kpi label="รายเดือน" value={fmtNumber(n("ACTIVE", "MONTHLY"))} unit="คน" accent="brand" href="/employees?payType=MONTHLY" />
        <Kpi label="รายวัน" value={fmtNumber(n("ACTIVE", "DAILY"))} unit="คน" accent="success" href="/employees?payType=DAILY" />
        <Kpi label="ไม่เข้าประกันสังคม" value={fmtNumber(noSso)} unit="คน" accent={noSso ? "warning" : "none"} />
      </div>
      <FilterBar basePath="/employees">
        <FilterInput label="รหัส ชื่อ หรือตำแหน่ง" name="q" defaultValue={param(sp, "q")} placeholder="เช่น EMP012 หรือ สมชาย" />
        <FilterSelect label="แผนก" name="departmentId" defaultValue={param(sp, "departmentId")} options={opts.departments} />
        <FilterSelect label="ไซต์ประจำ" name="siteId" defaultValue={param(sp, "siteId")} options={opts.sites} />
        <FilterSelect label="ประเภท" name="payType" defaultValue={param(sp, "payType")} options={[{ value: "MONTHLY", label: "รายเดือน" }, { value: "DAILY", label: "รายวัน" }]} />
        <FilterSelect label="สถานะ" name="status" defaultValue={param(sp, "status")} options={[{ value: "RESIGNED", label: `ลาออกแล้ว (${fmtNumber(n("RESIGNED"))})` }]} />
      </FilterBar>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(e) => e.id}
        rowHref={(e) => `/employees/${e.id}`}
        empty={
          <EmptyState
            icon="users"
            title={filtered ? "ไม่พบพนักงานที่ตรงกับตัวกรอง" : status === "RESIGNED" ? "ยังไม่มีพนักงานที่ลาออก" : "ยังไม่มีพนักงาน"}
            action={!filtered && writer && status === "ACTIVE" ? <Link href="/employees/new" className={buttonClass()}>เพิ่มพนักงาน</Link> : undefined}
          />
        }
      />
      <p className="mt-2 text-xs text-muted">{fmtNumber(rows.length)} คน</p>
    </>
  );
}
