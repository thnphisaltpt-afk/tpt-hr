import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Kpi } from "@/components/ui/command";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterBar, FilterSelect } from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { DecisionButtons } from "@/components/hr/decision-buttons";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { bangkokNow } from "@/lib/clock";
import { prisma } from "@/lib/db";
import { fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { employeeOptions } from "@/lib/options";
import { monthOptions, REQUEST_STATUS } from "@/lib/request-status";
import { param, type SearchParams } from "@/lib/search-params";
import { selfApprovalAllowed } from "@/lib/self-approval";
import { dayOf } from "@/lib/workday";
import { otFigures } from "@/services/requests";

export const metadata: Metadata = { title: "OT" };

/**
 * OT for a month. Across the top: waiting, hours, แรง and (for payroll) baht. Then the list, newest first, with
 * approve/reject at the end of each row for whoever may decide it.
 */
export default async function OtPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("ot:request");
  const sp = await searchParams;
  const today = bangkokNow().date;
  const month = /^\d{4}-\d{2}$/.test(param(sp, "month") ?? "") ? param(sp, "month")! : today.slice(0, 7);
  const status = param(sp, "status");
  const all = can(actor, "ot:read_all");
  const own = await prisma.employee.findUnique({ where: { userId: actor.id }, select: { id: true } });
  const first = dayOf(`${month}-01`);
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const who = all ? (param(sp, "employee") ? { employeeId: param(sp, "employee") } : {}) : { employeeId: own?.id ?? "-" };
  const pending = status === "PENDING";
  const [rows, emps, selfOk] = await Promise.all([
    prisma.otRequest.findMany({
      where: { ...who, ...(pending ? { status: "PENDING" } : { workDate: { gte: first, lt: next }, ...(status ? { status: status as "APPROVED" } : {}) }) },
      orderBy: [{ workDate: "desc" }, { startTime: "desc" }],
      include: { employee: { select: { id: true, code: true, fullName: true, userId: true, payType: true, payRate: true } } },
    }),
    all ? employeeOptions() : [],
    selfApprovalAllowed(),
  ]);
  const showPay = can(actor, "payroll:read");
  const figs = await otFigures(rows, showPay);
  const approver = can(actor, "ot:approve");
  const approved = rows.map((r, i) => ({ r, f: figs[i] })).filter((x) => x.r.status === "APPROVED");
  const waiting = await prisma.otRequest.count({ where: { status: "PENDING", ...who } });
  type Row = (typeof rows)[number] & { f: (typeof figs)[number] };
  const list: Row[] = rows.map((r, i) => ({ ...r, f: figs[i] }));

  const columns: Column<Row>[] = [
    { header: "วันที่", className: "whitespace-nowrap", cell: (r) => <>{fmtDay(r.workDate)}{r.f.dayOff && <span className="block text-[11px] text-danger">วันหยุด</span>}</> },
    {
      header: "พนักงาน",
      className: "min-w-[11rem]",
      cell: (r) => (
        <Link href={`/ot/${r.id}`} className="block hover:text-brand">
          <span className="font-medium">{r.employee.fullName}</span>
          <span className="block font-mono text-[11.5px] text-muted">{r.docNo ?? r.employee.code}</span>
        </Link>
      ),
    },
    { header: "เวลา", className: "whitespace-nowrap font-mono tabular-nums", cell: (r) => `${r.startTime}–${r.endTime}` },
    { header: "ชม.", align: "right", className: "tabular-nums", cell: (r) => fmtNumber(r.hours, 2) },
    { header: "แรง", align: "right", className: "tabular-nums", hideBelow: "sm", cell: (r) => (r.payMode === "UNITS" ? fmtNumber(r.f.units, 2) : <span className="text-xs text-muted">{r.payMode === "FIXED" ? "เหมา" : `×${fmtNumber(r.multiplier)}`}</span>) },
    ...(showPay ? [{ header: "เงิน OT", align: "right" as const, className: "whitespace-nowrap tabular-nums", hideBelow: "md" as const, cell: (r: Row) => (r.f.amount == null ? "-" : fmtMoney(r.f.amount)) }] : []),
    { header: "งานที่ไหน / เหตุผล", hideBelow: "lg", className: "max-w-[16rem]", cell: (r) => <span className="line-clamp-2 text-muted">{[r.location, r.reason].filter(Boolean).join(" · ") || "-"}</span> },
    { header: "สถานะ", cell: (r) => <StatusBadge map={REQUEST_STATUS} value={r.status} /> },
    {
      header: "จัดการ",
      align: "right",
      cell: (r) => {
        const mine = r.requestedById === actor.id || r.employee.userId === actor.id;
        return (
          <DecisionButtons
            kind="ot"
            id={r.id}
            label={`${r.employee.fullName} · ${fmtDay(r.workDate)} ${r.startTime}–${r.endTime}`}
            canDecide={approver && r.status === "PENDING" && (!mine || selfOk)}
            canCancel={r.status !== "CANCELLED" && r.status !== "REJECTED" && (approver || (mine && r.status === "PENDING"))}
          />
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title="OT"
        description="ขอ OT อนุมัติ และสรุปชั่วโมง OT รายเดือน · ผู้อนุมัติต้องไม่ใช่คนขอ"
        actions={
          <ButtonLink href="/ot/new">
            <Icon name="plus" size={16} /> ขอ OT
          </ButtonLink>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="รออนุมัติ" value={fmtNumber(waiting)} unit="ใบ" accent={waiting ? "danger" : "none"} colorValue={!!waiting} href="/ot?status=PENDING" />
        <Kpi label="ชั่วโมงที่อนุมัติ" value={fmtNumber(approved.reduce((n, x) => n + Number(x.r.hours), 0), 2)} unit="ชม." accent="brand" />
        <Kpi label="แรง OT" value={fmtNumber(approved.reduce((n, x) => n + (x.r.payMode === "UNITS" ? x.f.units : 0), 0), 2)} unit="แรง" accent="success" />
        {showPay ? <Kpi label="เงิน OT ที่อนุมัติ" value={fmtMoney(approved.reduce((n, x) => n + (x.f.amount ?? 0), 0))} unit="บาท" /> : <Kpi label="ใบที่อนุมัติ" value={fmtNumber(approved.length)} unit="ใบ" />}
      </div>
      <FilterBar basePath="/ot">
        <FilterSelect label="เดือน" name="month" defaultValue={month} options={monthOptions(today)} />
        <FilterSelect label="สถานะ" name="status" defaultValue={status} options={Object.entries(REQUEST_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
        {all && <FilterSelect label="พนักงาน" name="employee" defaultValue={param(sp, "employee")} options={emps} />}
      </FilterBar>
      <DataTable columns={columns} rows={list} rowKey={(r) => r.id} empty={<EmptyState icon="timer" title={pending ? "ไม่มี OT รออนุมัติ" : "ไม่มี OT ในเดือนนี้"} />} />
      {pending && <p className="mt-2 text-xs text-muted">แสดงรายการรออนุมัติทุกเดือน</p>}
    </>
  );
}
