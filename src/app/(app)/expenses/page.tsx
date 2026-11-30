import type { Metadata } from "next";
import { closedThrough } from "@/lib/period";
import { nextToClose } from "@/services/period";
import { PeriodClose } from "./period-close";
import { ColumnChart, type Series } from "@/components/charts";
import { Panel } from "@/components/ui/command";
import { ExpenseCards } from "@/components/expense-cards";
import { ReportTable } from "@/components/report-table";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FilterBar,
  FilterSelect,
  MonthYearFilter,
} from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { fmtMoney, fmtMonth } from "@/lib/format";
import { masterOptions } from "@/lib/options";
import {
  param,
  selectedMonth,
  yearOptions,
  type SearchParams,
} from "@/lib/search-params";
import {
  expenseTrend,
  EXPENSE_TYPE_LABEL,
  monthlyExpenseReport,
  type ExpenseType,
} from "@/services/expense";
import { findReport, parseReportFilters, totalsRow } from "@/services/reports";

export const metadata: Metadata = { title: "ค่าใช้จ่ายประจำเดือน" };

const SHORT = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
];
const SERIES: Series[] = [
  { label: "จัดซื้อ", color: "rgb(var(--series-1))" },
  { label: "ซ่อมบำรุง", color: "rgb(var(--series-2))" },
  { label: "น้ำมัน", color: "rgb(var(--series-3))" },
  { label: "ค่าใช้จ่ายงาน", color: "rgb(var(--series-4))" },
];

/** Monthly expense summary (SRS 12). Filters are in the URL and shared verbatim with print and CSV. */
export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("expense:read");
  const sp = await searchParams;
  const { year, month } = selectedMonth(sp);
  const closed = await closedThrough();
  const next = nextToClose(closed);
  const departmentId = param(sp, "departmentId");
  const expenseType = param(sp, "expenseType") as ExpenseType | undefined;
  const qs = new URLSearchParams({
    year: String(year),
    month: String(month),
    ...(departmentId ? { departmentId } : {}),
    ...(expenseType ? { expenseType } : {}),
  });

  const def = findReport("monthly-expense")!;
  const [summary, rows, opts, trend] = await Promise.all([
    monthlyExpenseReport({
      year,
      month,
      departmentId,
      type: expenseType ?? null,
    }),
    def.run(parseReportFilters(qs), 5000),
    masterOptions(),
    expenseTrend(6, new Date(Date.UTC(year, month - 1, 15))),
  ]);
  const monthLabel = fmtMonth(year, month);
  const shareTotal = Number(summary.total);
  const shares = [
    { ...SERIES[0], amount: Number(summary.received.amount) },
    { ...SERIES[1], amount: Number(summary.maintenance.amount) },
    { ...SERIES[2], amount: Number(summary.fuel.amount) },
    { ...SERIES[3], amount: Number(summary.job.amount) },
  ].sort((a, b) => b.amount - a.amount);

  return (
    <>
      <PageHeader
        title="ค่าใช้จ่ายประจำเดือน"
        description={`สรุปค่าใช้จ่ายเดือน ${monthLabel} สำหรับติดตามงบประมาณและรายงานผู้บริหาร`}
        actions={
          <>
            <a
              href={`/print/expenses?${qs}`}
              className={buttonClass("secondary", "sm")}
              target="_blank"
              rel="noreferrer"
            >
              <Icon name="printer" size={14} /> พิมพ์รายงาน
            </a>
            {can(actor, "report:export") && (
              <a
                href={`/api/reports/monthly-expense/export?${qs}`}
                className={buttonClass("secondary", "sm")}
              >
                <Icon name="download" size={14} /> ส่งออก CSV
              </a>
            )}
          </>
        }
      />
      <PeriodClose
        closedLabel={closed ? fmtMonth(closed.getUTCFullYear(), closed.getUTCMonth() + 1) : null}
        nextLabel={fmtMonth(next.year, next.month)}
        nextEnded={next.ended}
        manage={can(actor, "settings:manage")}
        viewedClosed={!!closed && new Date(Date.UTC(year, month, 0)) <= closed}
      />
      <FilterBar basePath="/expenses">
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
        <FilterSelect
          label="แผนก"
          name="departmentId"
          defaultValue={departmentId}
          options={opts.departments}
          allLabel="ทุกแผนก"
        />
        <FilterSelect
          label="ประเภทค่าใช้จ่าย"
          name="expenseType"
          defaultValue={expenseType}
          options={Object.entries(EXPENSE_TYPE_LABEL).map(([value, label]) => ({
            value,
            label,
          }))}
          allLabel="ทุกประเภท"
        />
      </FilterBar>
      {departmentId && (
        <p className="mb-3 flex items-start gap-2 rounded-md border border-info/30 bg-info/[0.05] px-3 py-2.5 text-sm text-info">
          <Icon name="info" size={16} className="mt-0.5 shrink-0" />
          เมื่อเลือกแผนก ระบบแสดงเฉพาะค่าซ่อมบำรุงของแผนกนั้น —
          ใบสั่งซื้อเป็นการจัดซื้อส่วนกลางที่ไม่ได้แบ่งตามแผนก
        </p>
      )}
      <ExpenseCards s={summary} monthLabel={monthLabel} />
      <div className="mt-4 grid gap-4 xl:grid-cols-12">
        <Panel
          className="xl:col-span-7"
          icon="report"
          title="แนวโน้มค่าใช้จ่ายย้อนหลัง 6 เดือน"
          subtitle={`ถึง ${monthLabel} · คลิกแท่งเพื่อเปิดเดือนนั้น`}
        >
          <ColumnChart
            kind="money"
            height={250}
            series={SERIES}
            highlight={5}
            ariaLabel="กราฟค่าใช้จ่าย 6 เดือน แยกจัดซื้อ ซ่อมบำรุง น้ำมัน และค่าใช้จ่ายงาน"
            data={trend.map((t) => ({
              label: SHORT[t.month - 1],
              fullLabel: fmtMonth(t.year, t.month),
              value: t.total,
              parts: [t.purchase, t.maintenance, t.fuel, t.job],
              href: `/expenses?year=${t.year}&month=${t.month}`,
            }))}
          />
        </Panel>
        <Panel
          className="xl:col-span-5"
          icon="expense"
          tone="info"
          title="สัดส่วนค่าใช้จ่ายรายหมวด"
          subtitle={monthLabel}
        >
          <div
            className="flex h-2.5 overflow-hidden rounded-full bg-line"
            aria-hidden="true"
          >
            {shares.map((c) => (
              <span
                key={c.label}
                style={{
                  width: `${shareTotal ? (c.amount / shareTotal) * 100 : 0}%`,
                  background: c.color,
                }}
              />
            ))}
          </div>
          <ol className="mt-4 space-y-2.5 text-[13px]">
            {shares.map((c, i) => (
              <li key={c.label} className="flex items-center gap-2.5">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: c.color }}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate">
                  {i + 1}. {c.label}
                </span>
                <span className="font-mono">{fmtMoney(c.amount)}</span>
                <span className="w-12 text-right font-mono text-xs font-semibold text-brand-ink">
                  {shareTotal
                    ? ((c.amount / shareTotal) * 100).toFixed(1)
                    : "0.0"}
                  %
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-4 border-t border-line pt-3 text-xs text-muted">
            ไม่รวมค่าเสื่อมรถ เพราะไม่ใช่เงินที่จ่ายจริง ดูแยกที่เมนูค่าเสื่อมรถยนต์
          </p>
        </Panel>
      </div>
      <h2 className="mb-3 mt-8 flex items-center gap-2 text-[15px] font-semibold text-fg">
        <span
          className="h-4 w-[3px] rounded-full bg-brand"
          aria-hidden="true"
        />
        รายละเอียดค่าใช้จ่าย
        <span className="rounded-full border border-line bg-surface px-2 py-px text-[11px] font-semibold tabular-nums text-muted">
          {rows.length} รายการ
        </span>
      </h2>
      {rows.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="expense"
            title={`ไม่พบค่าใช้จ่ายในเดือน ${monthLabel}`}
            description="ยังไม่มีการรับสินค้าหรือปิดงานซ่อมในเดือนนี้ตามตัวกรองที่เลือก"
          />
        </div>
      ) : (
        <ReportTable
          columns={def.columns}
          rows={rows}
          totals={totalsRow(def, rows)}
        />
      )}
    </>
  );
}
