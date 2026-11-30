import type { Metadata } from "next";
import { BulkMenu } from "@/components/ui/bulk-menu";
import { exportHref } from "@/lib/export-href";
import { compactUi } from "@/lib/ui-mode";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { ButtonLink, buttonClass } from "@/components/ui/button";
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
import { Facts, Inspector, Kpi, Panel } from "@/components/ui/command";
import { cn } from "@/components/ui/cn";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtMonth, fmtNumber } from "@/lib/format";
import {
  param,
  toQuery,
  yearOptions,
  type SearchParams,
} from "@/lib/search-params";
import { LOAN_STATUS } from "@/lib/status-labels";
import { monthRange, tzParts } from "@/lib/time";
import { listLoans } from "@/services/loan";

export const metadata: Metadata = { title: "ยืมและคืนอุปกรณ์" };

type Row = Awaited<ReturnType<typeof listLoans>>["items"][number];

export default async function LoansPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("loan:create");
  const compact = compactUi();
  const sp = await searchParams;
  const query = toQuery(sp);
  const result = await listLoans(actor, query);
  const names = new Map(
    (
      await prisma.user.findMany({
        where: {
          id: { in: [...new Set(result.items.map((l) => l.borrowerId))] },
        },
        select: { id: true, fullName: true },
      })
    ).map((u) => [u.id, u.fullName]),
  );
  const month = Number(param(sp, "month")) || undefined;
  const year = Number(param(sp, "year")) || undefined;
  const canHandle = can(actor, "loan:handle");
  const scope =
    can(actor, "loan:read_all") || canHandle ? {} : { borrowerId: actor.id };
  const now = new Date();
  const p = tzParts(now);
  const month_ = monthRange(p.year, p.month);
  const OPEN = ["ON_LOAN", "PARTIALLY_RETURNED"] as (
    "ON_LOAN" | "PARTIALLY_RETURNED"
  )[];
  const dayStart = new Date(
    Date.parse(
      `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}T00:00:00+07:00`,
    ),
  );
  const [itemsOut, overdueCount, dueToday, returned, top] = await Promise.all([
    prisma.loanItem.count({ where: { isOut: true, loan: scope } }),
    prisma.loan.count({
      where: { ...scope, status: { in: OPEN }, dueAt: { lt: now } },
    }),
    prisma.loan.count({
      where: {
        ...scope,
        status: { in: OPEN },
        dueAt: { gte: now, lt: new Date(dayStart.getTime() + 86_400_000) },
      },
    }),
    prisma.loan.findMany({
      where: {
        ...scope,
        status: "RETURNED",
        returnedAt: { gte: month_.start, lt: month_.end },
      },
      select: { dueAt: true, returnedAt: true },
    }),
    prisma.loanItem.groupBy({
      by: ["equipmentId"],
      _count: true,
      where: {
        loan: { ...scope, loanedAt: { gte: month_.start, lt: month_.end } },
      },
      orderBy: { _count: { equipmentId: "desc" } },
      take: 3,
    }),
  ]);
  const topNames = new Map(
    (
      await prisma.equipment.findMany({
        where: { id: { in: top.map((t) => t.equipmentId) } },
        select: { id: true, code: true, name: true },
      })
    ).map((e) => [e.id, e]),
  );
  const onTime = returned.length
    ? (returned.filter((r) => r.returnedAt! <= r.dueAt).length /
        returned.length) *
      100
    : null;
  const status = param(sp, "status");
  const tabLink = (s: string | null) => {
    const q = new URLSearchParams(query);
    q.delete("selected");
    q.delete("page");
    if (s) q.set("status", s);
    else q.delete("status");
    return q.size ? `/loans?${q}` : "/loans";
  };
  const selectHref = (id: string) => {
    const q = new URLSearchParams(query);
    q.set("selected", id);
    return `/loans?${q}`;
  };
  const pickedId = param(sp, "selected");
  const picked =
    result.items.find((l) => l.id === pickedId) ?? result.items[0] ?? null;

  // Each loan is the equipment part of a requisition; the document is opened there.
  const docHref = (l: Row) =>
    l.requisition ? `/requisitions/${l.requisition.id}` : `/loans/${l.id}`;
  const columns: Column<Row>[] = [
    {
      header: "เลขที่ใบเบิก",
      className: "whitespace-nowrap",
      cell: (l) => (
        <Link
          href={docHref(l)}
          className="font-mono text-brand hover:underline"
        >
          {l.docNo}
        </Link>
      ),
    },
    {
      header: "ผู้ยืม",
      className: "whitespace-nowrap",
      cell: (l) => names.get(l.borrowerId) ?? "-",
      hideBelow: "xl",
    },
    {
      header: "รายการอุปกรณ์",
      className: "min-w-[9rem] max-w-[13rem]",
      cell: (l) => (
        <span className="block text-sm">
          {l.items.slice(0, 2).map((i) => (
            <span
              key={i.id}
              className={`block truncate ${i.returnedAt ? "text-muted line-through" : ""}`}
            >
              {i.equipment.code} · {i.equipment.name}
            </span>
          ))}
          {l.items.length > 2 && (
            <span className="text-xs text-muted">
              และอีก {l.items.length - 2} รายการ
            </span>
          )}
        </span>
      ),
    },
    {
      header: "วันที่ยืม",
      className: "whitespace-nowrap",
      cell: (l) => fmtDateTime(l.loanedAt),
      hideBelow: "xl",
    },
    {
      header: "กำหนดคืน",
      className: "whitespace-nowrap",
      cell: (l) => (
        <span
          className={
            l.displayStatus === "OVERDUE"
              ? "font-medium text-danger"
              : undefined
          }
        >
          {fmtDateTime(l.dueAt)}
        </span>
      ),
    },
    {
      header: "วันที่คืนจริง",
      className: "whitespace-nowrap",
      cell: (l) => fmtDateTime(l.returnedAt),
      hideBelow: "xl",
    },
    {
      header: "สถานะ",
      cell: (l) => <StatusBadge map={LOAN_STATUS} value={l.displayStatus} />,
    },
    {
      header: "การจัดการ",
      align: "right",
      className: "whitespace-nowrap",
      cell: (l) => (
        <span className="inline-flex items-center gap-3 text-sm">
          {!compact && (
            <Link href={docHref(l)} className="text-brand hover:underline">
              ดูใบเบิก
            </Link>
          )}
          {canHandle &&
            (l.status === "ON_LOAN" || l.status === "PARTIALLY_RETURNED") && (
              <Link
                href={`/loans/${l.id}/return`}
                className={buttonClass("primary", "sm")}
              >
                คืนอุปกรณ์
              </Link>
            )}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="ยืมและคืนอุปกรณ์"
        description={`ติดตามอุปกรณ์ที่ยืมตามใบเบิก กำหนดคืน และการรับคืน${can(actor, "loan:read_all") ? "" : " (ของคุณ)"}${month && year ? ` · ${fmtMonth(year, month)}` : ""}`}
        actions={
          <>
            <BulkMenu
              items={[
                can(actor, "loan:handle") && { href: "/loans/return", label: "รับคืนหลายรายการ", hint: "เลือกได้จากหลายใบ" },
                { href: exportHref("loans", query), label: "ส่งออก Excel", hint: "รายการตามตัวกรองที่ใช้อยู่", download: true },
              ]}
            />
            {can(actor, "requisition:create") && (
              <ButtonLink href="/requisitions/new">
                <Icon name="plus" size={16} /> เบิก/ยืมอุปกรณ์
              </ButtonLink>
            )}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          href="/loans?status=OUT"
          label="กำลังถูกยืมใช้งาน"
          value={fmtNumber(itemsOut)}
          unit="ชิ้น"
          icon="loan"
          tone="info"
          hint="อุปกรณ์ที่ยังไม่คืน"
        />
        <Kpi
          href="/loans?status=OVERDUE"
          label="เกินกำหนดส่งคืน"
          value={fmtNumber(overdueCount)}
          unit="รายการ"
          icon="alert"
          tone="danger"
          accent={overdueCount ? "danger" : "none"}
          colorValue
          hint="ควรติดตามผู้ยืม"
        />
        <Kpi
          label="กำหนดส่งคืนวันนี้"
          value={fmtNumber(dueToday)}
          unit="รายการ"
          icon="calendar"
          tone="warning"
          accent={dueToday ? "warning" : "none"}
          colorValue
          hint="ก่อนสิ้นวันนี้"
        />
        <Kpi
          label="คืนตรงเวลาเดือนนี้"
          value={onTime != null ? `${fmtNumber(onTime, 1)}%` : "-"}
          icon="check"
          tone="success"
          accent="success"
          colorValue
          hint={`คืนแล้ว ${fmtNumber(returned.length)} ใบ`}
        />
      </div>
      <FilterBar basePath="/loans">
        <FilterInput
          label="เลขที่ วัตถุประสงค์ หรืออุปกรณ์"
          name="q"
          defaultValue={param(sp, "q")}
        />
        <FilterSelect
          label="สถานะ"
          name="status"
          defaultValue={param(sp, "status")}
          options={[
            { value: "OUT", label: "ยังไม่คืนครบ (กำลังยืม + คืนบางส่วน)" },
            { value: "OVERDUE", label: "เกินกำหนดคืน" },
            ...Object.entries(LOAN_STATUS)
              .filter(([v]) => v !== "OVERDUE")
              .map(([value, s]) => ({ value, label: s.label })),
          ]}
        />
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
      </FilterBar>
      <nav
        aria-label="สถานะการยืม"
        className="mb-3 flex flex-wrap gap-1 text-[13px]"
      >
        {[
          { s: null, label: "ทั้งหมด" },
          { s: "OUT", label: "กำลังยืมอยู่" },
          { s: "OVERDUE", label: `เกินกำหนด (${overdueCount})` },
          { s: "RETURNED", label: "คืนแล้ว" },
        ].map((t) => (
          <Link
            key={t.label}
            href={tabLink(t.s)}
            aria-current={(status ?? null) === t.s ? "true" : undefined}
            className={cn(
              "rounded px-3 py-1.5 font-medium",
              (status ?? null) === t.s
                ? "bg-brand text-white"
                : "text-muted hover:bg-surface-2 hover:text-fg",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <div
        className={
          compact
            ? "min-w-0"
            : "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]"
        }
      >
        <div className="min-w-0">
          <DataTable
            columns={columns}
            rows={result.items}
            rowKey={(l) => l.id}
            rowHref={(l) => (compact ? docHref(l) : selectHref(l.id))}
            rowClassName={(l) =>
              l.id === picked?.id
                ? "bg-brand-soft"
                : l.displayStatus === "OVERDUE"
                  ? "bg-danger/5"
                  : undefined
            }
            empty={
              <EmptyState
                icon="loan"
                title="ไม่พบรายการยืมอุปกรณ์"
                description={
                  query.size
                    ? "ลองเปลี่ยนหรือล้างตัวกรอง"
                    : "ยืมอุปกรณ์ได้จากใบเบิก (เลือกอุปกรณ์ในส่วน “อุปกรณ์ที่ยืม”)"
                }
              />
            }
          />
          <Pagination
            basePath="/loans"
            params={Object.fromEntries(query)}
            page={result.page}
            totalPages={result.totalPages}
            total={result.total}
            pageSize={result.pageSize}
          />
        </div>
        <aside className="no-print flex min-w-0 flex-col gap-4 xl:sticky xl:top-20">
          {picked && !compact && (
            <Inspector
              eyebrow={picked.docNo}
              title="รายละเอียดการยืม"
              badge={
                <StatusBadge map={LOAN_STATUS} value={picked.displayStatus} />
              }
            >
              <Facts
                items={[
                  ["ผู้ยืม", names.get(picked.borrowerId)],
                  ["จำนวนอุปกรณ์", `${picked.items.length} รายการ`],
                  ["วันที่ยืม", fmtDateTime(picked.loanedAt)],
                  [
                    "กำหนดคืน",
                    <span
                      key="due"
                      className={
                        picked.displayStatus === "OVERDUE"
                          ? "text-danger"
                          : undefined
                      }
                    >
                      {fmtDateTime(picked.dueAt)}
                    </span>,
                  ],
                ]}
              />
              <ul className="divide-y divide-line/70 rounded border border-line text-[13px]">
                {picked.items.map((i) => (
                  <li
                    key={i.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {i.equipment.name}
                      </span>
                      <span className="block font-mono text-[11px] text-muted">
                        {i.equipment.code}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 text-xs font-medium",
                        i.returnedAt ? "text-success" : "text-info",
                      )}
                    >
                      {i.returnedAt ? "คืนแล้ว" : "ยังไม่คืน"}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href={docHref(picked)}
                  className={buttonClass("secondary")}
                >
                  ดูใบเบิก
                </Link>
                {canHandle &&
                (picked.status === "ON_LOAN" ||
                  picked.status === "PARTIALLY_RETURNED") ? (
                  <Link
                    href={`/loans/${picked.id}/return`}
                    className={buttonClass("primary")}
                  >
                    รับคืนอุปกรณ์
                  </Link>
                ) : (
                  <span />
                )}
              </div>
            </Inspector>
          )}
          <section className="card spot p-4 text-[12.5px] text-muted">
            <h2 className="mb-1 text-[13.5px] font-semibold text-fg">
              ขั้นตอนรับคืน
            </h2>
            ตรวจสภาพอุปกรณ์ก่อนรับคืน
            ถ้าคืนสภาพชำรุดควรเปิดใบแจ้งซ่อมต่อที่เมนูแจ้งซ่อมและบำรุงรักษา
          </section>
        </aside>
      </div>
      {top.length > 0 && (
        <div className="mt-4">
          <Panel
            icon="report"
            title="อุปกรณ์ที่ถูกยืมบ่อยเดือนนี้"
            subtitle={fmtMonth(p.year, p.month)}
          >
            <ol className="grid gap-3 md:grid-cols-3">
              {top.map((t, i) => (
                <li
                  key={t.equipmentId}
                  className="rounded-lg border border-line bg-surface p-3 text-[13px]"
                >
                  <span className="flex justify-between gap-2 font-medium">
                    <span className="min-w-0 truncate">
                      {i + 1}. {topNames.get(t.equipmentId)?.name}
                    </span>
                    <span className="shrink-0 font-mono text-brand-ink">
                      {fmtNumber(t._count)} ครั้ง
                    </span>
                  </span>
                  <span
                    className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-line"
                    aria-hidden="true"
                  >
                    <span
                      className="block h-full rounded-full bg-brand"
                      style={{ width: `${(t._count / top[0]._count) * 100}%` }}
                    />
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      )}
    </>
  );
}
