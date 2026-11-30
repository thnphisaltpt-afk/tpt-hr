import type { Metadata } from "next";
import Link from "next/link";
import { Badge, StatusBadge } from "@/components/ui/badge";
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
import { fmtDay, fmtNumber } from "@/lib/format";
import { LEAVE_TYPES } from "@/lib/ot";
import { employeeOptions } from "@/lib/options";
import { monthOptions, REQUEST_STATUS } from "@/lib/request-status";
import { param, type SearchParams } from "@/lib/search-params";
import { selfApprovalAllowed } from "@/lib/self-approval";
import { dayOf } from "@/lib/workday";
import { leaveBalance } from "@/services/requests";

export const metadata: Metadata = { title: "ขาด / ลา" };

/**
 * Leave and absence. Your own allowance left this year sits at the top (what people come here to check), then the
 * month's list with approve/reject at the end of each row for whoever may decide.
 */
export default async function LeavePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("leave:request");
  const sp = await searchParams;
  const today = bangkokNow().date;
  const month = /^\d{4}-\d{2}$/.test(param(sp, "month") ?? "") ? param(sp, "month")! : today.slice(0, 7);
  const status = param(sp, "status");
  const type = param(sp, "type");
  const all = can(actor, "leave:read_all");
  const own = await prisma.employee.findUnique({ where: { userId: actor.id }, select: { id: true } });
  const first = dayOf(`${month}-01`);
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const who = all ? (param(sp, "employee") ? { employeeId: param(sp, "employee") } : {}) : { employeeId: own?.id ?? "-" };
  const pending = status === "PENDING";
  const [rows, emps, selfOk, balance, waiting] = await Promise.all([
    prisma.leaveRecord.findMany({
      where: { ...who, ...(type ? { type } : {}), ...(pending ? { status: "PENDING" } : { fromDate: { lt: next }, toDate: { gte: first }, ...(status ? { status: status as "APPROVED" } : {}) }) },
      orderBy: [{ fromDate: "desc" }],
      include: { employee: { select: { id: true, code: true, fullName: true, userId: true } } },
    }),
    all ? employeeOptions() : [],
    selfApprovalAllowed(),
    own ? leaveBalance(own.id, Number(today.slice(0, 4))) : [],
    prisma.leaveRecord.count({ where: { status: "PENDING", ...who } }),
  ]);
  const approver = can(actor, "leave:approve");
  const ok = rows.filter((r) => r.status === "APPROVED");
  const sum = (f: (t: string) => boolean) => ok.filter((r) => f(r.type)).reduce((n, r) => n + Number(r.days), 0);
  type Row = (typeof rows)[number];

  const columns: Column<Row>[] = [
    { header: "วันที่", className: "whitespace-nowrap", cell: (r) => <>{fmtDay(r.fromDate)}{r.toDate.getTime() !== r.fromDate.getTime() && <span className="block text-xs text-muted">ถึง {fmtDay(r.toDate)}</span>}</> },
    {
      header: "พนักงาน",
      className: "min-w-[11rem]",
      cell: (r) => (
        <Link href={`/leave/${r.id}`} className="block hover:text-brand">
          <span className="font-medium">{r.employee.fullName}</span>
          <span className="block font-mono text-[11.5px] text-muted">{r.docNo ?? r.employee.code}</span>
        </Link>
      ),
    },
    { header: "ประเภท", cell: (r) => <Badge tone={r.type === "ขาดงาน" ? "danger" : r.type === "วันพัก" ? "neutral" : "info"}>{r.type}</Badge> },
    { header: "วัน", align: "right", className: "tabular-nums", cell: (r) => fmtNumber(r.days) },
    { header: "หมายเหตุ", hideBelow: "lg", className: "max-w-[16rem]", cell: (r) => <span className="line-clamp-2 text-muted">{r.note ?? "-"}</span> },
    { header: "สถานะ", cell: (r) => <StatusBadge map={REQUEST_STATUS} value={r.status} /> },
    {
      header: "จัดการ",
      align: "right",
      cell: (r) => {
        const mine = r.requestedById === actor.id || r.employee.userId === actor.id;
        return (
          <DecisionButtons
            kind="leave"
            id={r.id}
            label={`${r.employee.fullName} · ${r.type} ${fmtNumber(r.days)} วัน (${fmtDay(r.fromDate)})`}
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
        title="ขาด / ลา"
        description="แจ้งลา อนุมัติ และสิทธิการลาตามกฎหมายคุ้มครองแรงงาน · ผู้อนุมัติต้องไม่ใช่คนขอ"
        actions={
          <ButtonLink href="/leave/new">
            <Icon name="plus" size={16} /> แจ้งลา
          </ButtonLink>
        }
      />
      {balance.length > 0 && (
        <section aria-label="สิทธิการลาของฉันปีนี้" className="card mb-4 p-4">
          <h2 className="mb-2 text-sm font-semibold">สิทธิการลาของฉัน ปี {Number(today.slice(0, 4)) + 543}</h2>
          <div className="flex flex-wrap gap-2">
            {balance
              .filter((b) => ["ลาป่วย", "ลากิจ", "ลาพักร้อน"].includes(b.type) || b.used > 0)
              .map((b) => (
                <span key={b.type} className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm">
                  <span className="text-muted">{b.type}</span> <b className="tabular-nums">{fmtNumber(b.used)}</b>
                  {b.left != null && b.paidDays > 0 && <span className="text-muted"> / {b.paidDays} วัน · เหลือ {fmtNumber(b.left)}</span>}
                </span>
              ))}
          </div>
        </section>
      )}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="รออนุมัติ" value={fmtNumber(waiting)} unit="ใบ" accent={waiting ? "danger" : "none"} colorValue={!!waiting} href="/leave?status=PENDING" />
        <Kpi label="ลาป่วย" value={fmtNumber(sum((t) => t === "ลาป่วย"))} unit="วัน" accent="brand" />
        <Kpi label="ลาอื่น ๆ" value={fmtNumber(sum((t) => !["ลาป่วย", "ขาดงาน", "วันพัก"].includes(t)))} unit="วัน" accent="success" />
        <Kpi label="ขาดงาน" value={fmtNumber(sum((t) => t === "ขาดงาน"))} unit="วัน" accent={sum((t) => t === "ขาดงาน") ? "danger" : "none"} />
      </div>
      <FilterBar basePath="/leave">
        <FilterSelect label="เดือน" name="month" defaultValue={month} options={monthOptions(today)} />
        <FilterSelect label="สถานะ" name="status" defaultValue={status} options={Object.entries(REQUEST_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
        <FilterSelect label="ประเภท" name="type" defaultValue={type} options={LEAVE_TYPES.map((t) => ({ value: t.type, label: t.type }))} />
        {all && <FilterSelect label="พนักงาน" name="employee" defaultValue={param(sp, "employee")} options={emps} />}
      </FilterBar>
      <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} empty={<EmptyState icon="leave" title={pending ? "ไม่มีใบลารออนุมัติ" : "ไม่มีการลาในเดือนนี้"} />} />
    </>
  );
}
