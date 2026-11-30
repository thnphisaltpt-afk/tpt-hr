import type { Metadata } from "next";
import Link from "next/link";
import { ColumnChart } from "@/components/charts";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Kpi, Panel } from "@/components/ui/command";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FilterBar,
  FilterInput,
  FilterSelect,
  MonthYearFilter,
} from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { Notice, PageHeader } from "@/components/ui/page-header";
import { Thumb } from "@/components/ui/thumb";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { fmtDay, fmtMoney, fmtMonth } from "@/lib/format";
import { param, yearOptions, type SearchParams } from "@/lib/search-params";
import { DEPRECIATION_STATUS } from "@/lib/status-labels";
import { tzParts } from "@/lib/time";
import { schedule } from "@/lib/vehicle-depreciation";
import {
  depreciationOverview,
  type DepreciationRow,
} from "@/services/vehicle-depreciation";
import { DepreciationDialog, type DepCar } from "./depreciation-dialog";

export const metadata: Metadata = { title: "ค่าเสื่อมรถยนต์" };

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
const STATUS_ORDER = [
  "ACTIVE",
  "FULLY_DEPRECIATED",
  "NOT_STARTED",
  "INCOMPLETE",
  "DISPOSED",
] as const;
const DOT: Record<string, string> = {
  ACTIVE: "bg-success",
  FULLY_DEPRECIATED: "bg-idle",
  NOT_STARTED: "bg-info",
  INCOMPLETE: "bg-warning",
  DISPOSED: "bg-line-strong",
};
const iso = (d: Date | null | undefined) =>
  d ? d.toISOString().slice(0, 10) : "";
const carOf = (r: DepreciationRow): DepCar => ({
  id: r.id,
  plateNo: r.plateNo,
  purchasePrice: r.input ? String(r.input.cost) : "",
  inServiceAt: iso(r.input?.start),
  usefulLifeYears: r.input ? String(r.input.years) : "",
  salvageValue: r.input ? String(r.input.salvage) : "",
  disposedAt: iso(r.input?.disposedAt),
});

export default async function VehicleDepreciationPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("expense:read");
  const sp = await searchParams;
  const now = tzParts(new Date());
  const year = Number(param(sp, "year")) || now.year;
  const month = Number(param(sp, "month")) || now.month;
  const q = param(sp, "q");
  const status = param(sp, "status");
  const open = param(sp, "open");
  const data = await depreciationOverview({ year, month, q, status });
  const { total, counts, rows, all, trend, ytd } = data;
  const canEdit = can(actor, "vehicle:manage");

  const query = new URLSearchParams({
    year: String(year),
    month: String(month),
    ...(q ? { q } : {}),
    ...(status ? { status } : {}),
  });
  const link = (extra: Record<string, string> = {}) =>
    `/vehicle-depreciation?${new URLSearchParams({ ...Object.fromEntries(query), ...extra })}`;
  const monthLabel = fmtMonth(year, month);
  const pct = total.cost
    ? ((total.accumulated / total.cost) * 100).toFixed(1)
    : "0";
  const incomplete = all.filter((r) => r.status === "INCOMPLETE");
  const ready = all.length - counts.INCOMPLETE;

  return (
    <>
      <PageHeader
        title="ค่าเสื่อมรถยนต์"
        description="มูลค่ารถแต่ละคัน และค่าเสื่อมตามอายุการใช้งาน คำนวณแบบเส้นตรง (Straight-Line)"
        help="เป็นตัวเลขเพื่อการบริหาร ไม่ใช่เงินที่จ่ายจริง จึงไม่รวมในค่าใช้จ่ายประจำเดือนและสรุปงาน ตัวเลขทางบัญชีและภาษีให้ยึดตามฝ่ายบัญชี"
        actions={
          <>
            <Link
              href={`/print/reports/vehicle-depreciation?${query}`}
              className={buttonClass("secondary")}
            >
              <Icon name="printer" size={16} /> พิมพ์ A4
            </Link>
            {can(actor, "report:export") && (
              <a
                href={`/api/reports/vehicle-depreciation/export?${query}`}
                className={buttonClass("secondary")}
              >
                <Icon name="download" size={16} /> ส่งออก CSV
              </a>
            )}
            {canEdit && (
              <DepreciationDialog cars={all.map(carOf)} label="ตั้งค่าค่าเสื่อมรถ" />
            )}
          </>
        }
      />

      {incomplete.length > 0 && (
        <div className="mb-4">
          <Notice tone="warning">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>มีรถ {incomplete.length} คันยังกรอกข้อมูลไม่ครบ</strong>{" "}
                จึงยังไม่นับรวมในยอดด้านล่าง
              </span>
              <Link
                href={link({ status: "INCOMPLETE" })}
                className="font-semibold underline underline-offset-2"
              >
                ดูรายการ
              </Link>
            </span>
          </Notice>
        </div>
      )}

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          featured
          label="ค่าเสื่อมเดือนนี้"
          value={fmtMoney(total.charge)}
          unit="บาท"
          icon="calendar"
          hint={monthLabel}
          aside={`นับ ${total.charging} คัน`}
        />
        <Kpi
          label="ราคาทุนรวม (Cost)"
          value={fmtMoney(total.cost)}
          unit="บาท"
          icon="expense"
          tone="info"
          hint="คำนวณจากรถที่มีข้อมูล"
          aside={`รถ ${total.vehicles} คัน`}
        />
        <Kpi
          label="ค่าเสื่อมสะสม"
          value={fmtMoney(total.accumulated)}
          unit="บาท"
          icon="history"
          tone="steel"
          hint="สัดส่วนการตัดค่าเสื่อม"
          aside={`${pct}% ของราคาทุน`}
        />
        <Kpi
          label="มูลค่าคงเหลือ (Book Value)"
          value={fmtMoney(total.book)}
          unit="บาท"
          icon="depreciation"
          tone="success"
          accent="success"
          colorValue
          hint="สถานะทางบัญชี"
          aside={`ณ ${fmtDay(data.asOf)}`}
        />
      </div>

      <FilterBar basePath="/vehicle-depreciation">
        <FilterInput
          label="ทะเบียน ยี่ห้อ หรือรุ่น"
          name="q"
          defaultValue={q}
          placeholder="ค้นหาทะเบียน ยี่ห้อ หรือรุ่น"
        />
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
        <FilterSelect
          label="สถานะ"
          name="status"
          defaultValue={status}
          options={Object.entries(DEPRECIATION_STATUS).map(([value, s]) => ({
            value,
            label: s.label,
          }))}
        />
      </FilterBar>

      <div className="mb-4 grid gap-4 xl:grid-cols-12">
        <Panel
          className="xl:col-span-8"
          icon="report"
          title="ค่าเสื่อมรายเดือน (บาท)"
          subtitle={`12 เดือนถึง ${monthLabel}`}
          aside={
            <Badge tone="brand">
              ค่าเสื่อมเดือนที่เลือก {fmtMoney(total.charge)} บาท
            </Badge>
          }
        >
          <ColumnChart
            kind="money"
            height={230}
            ariaLabel="กราฟค่าเสื่อมรถยนต์รายเดือน 12 เดือน"
            highlight={11}
            data={trend.map((t) => ({
              label: SHORT[t.month - 1],
              fullLabel: fmtMonth(t.year, t.month),
              value: t.value,
            }))}
          />
          <p className="mt-3 flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-xs text-muted">
            <span className="flex items-center gap-1.5">
              <Icon name="check" size={13} className="text-success" />{" "}
              หักแบบเส้นตรง เดือนแรกและเดือนสุดท้ายคิดตามจำนวนวัน
            </span>
            <span>
              ยอดรวมทั้งปี {year}:{" "}
              <strong className="font-mono text-fg">{fmtMoney(ytd)} บาท</strong>
            </span>
          </p>
        </Panel>

        <Panel
          className="xl:col-span-4"
          icon="vehicle"
          tone="info"
          title="สถานะรถ"
          subtitle="กดเพื่อกรองตารางตามสถานะ"
          aside={<Badge>{all.length} คัน</Badge>}
        >
          <ul className="space-y-2">
            {STATUS_ORDER.filter(
              (s) => counts[s] > 0 || s !== "NOT_STARTED",
            ).map((s) => (
              <li key={s}>
                <Link
                  href={
                    status === s ? link({ status: "" }) : link({ status: s })
                  }
                  aria-current={status === s ? "true" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition-colors hover:bg-surface-2",
                    status === s
                      ? "border-brand/50 bg-brand-soft"
                      : "border-line bg-surface",
                    s === "INCOMPLETE" &&
                      counts[s] > 0 &&
                      status !== s &&
                      "border-warning/40 bg-warning/[0.08]",
                  )}
                >
                  <span
                    className={cn("h-2 w-2 shrink-0 rounded-full", DOT[s])}
                    aria-hidden="true"
                  />
                  <span className="flex-1 font-medium text-fg">
                    {DEPRECIATION_STATUS[s].label}
                  </span>
                  <span className="font-mono text-[13px] font-semibold">
                    {counts[s]} คัน
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex justify-between border-t border-line pt-3 text-xs text-muted">
            <span>พร้อมคำนวณ</span>
            <span className="font-mono font-semibold text-fg">
              {ready} / {all.length} คัน
            </span>
          </p>
        </Panel>
      </div>

      <Panel
        flush
        icon="report"
        title={`รายการรถและค่าเสื่อม (${rows.length} คัน)`}
      >
        {rows.length === 0 ? (
          <EmptyState
            icon="vehicle"
            title={all.length ? "ไม่พบรถที่ตรงกับตัวกรอง" : "ยังไม่มีรถในทะเบียน"}
            description={
              all.length
                ? "ลองเปลี่ยนหรือล้างตัวกรอง"
                : "เพิ่มรถที่เมนูทะเบียนรถยนต์ก่อน แล้วค่อยกรอกข้อมูลค่าเสื่อม"
            }
          />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[920px] text-sm">
              <thead>
                <tr className="border-b border-line bg-surface text-left text-[11.5px] font-semibold text-muted">
                  <th className="px-4 py-2.5">รถและยี่ห้อ</th>
                  <th className="px-3 py-2.5 text-right">ราคาทุน (บาท)</th>
                  <th className="whitespace-nowrap px-3 py-2.5">เริ่มใช้งาน</th>
                  <th className="px-3 py-2.5">อายุ</th>
                  <th className="px-3 py-2.5 text-right">ค่าเสื่อม/เดือน</th>
                  <th className="px-3 py-2.5 text-right">สะสมยกยอด</th>
                  <th className="px-3 py-2.5 text-right">มูลค่าคงเหลือ</th>
                  <th className="px-3 py-2.5">สถานะ</th>
                  <th className="px-4 py-2.5 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const off = !r.input;
                  const isOpen = open === r.id && !!r.input;
                  return (
                    <RowGroup
                      key={r.id}
                      row={r}
                      off={off}
                      isOpen={isOpen}
                      canEdit={canEdit}
                      toggle={
                        isOpen ? link() : `${link({ open: r.id })}#car-${r.id}`
                      }
                      year={year}
                      monthLabel={monthLabel}
                    />
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-line bg-surface font-semibold">
                  <td className="px-4 py-3">รวมทั้งสิ้น</td>
                  <td className="px-3 py-3 text-right font-mono">
                    {fmtMoney(total.cost)}
                  </td>
                  <td
                    className="px-3 py-3 text-xs font-normal text-muted"
                    colSpan={2}
                  >
                    นับรถ {total.vehicles} คัน
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-brand-ink">
                    {fmtMoney(total.charge)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono">
                    {fmtMoney(total.accumulated)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-success">
                    {fmtMoney(total.book)}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}

function RowGroup({
  row: r,
  off,
  isOpen,
  canEdit,
  toggle,
  year,
  monthLabel,
}: {
  row: DepreciationRow;
  off: boolean;
  isOpen: boolean;
  canEdit: boolean;
  toggle: string;
  year: number;
  monthLabel: string;
}) {
  const progress = r.months ? Math.min(100, (r.elapsed / r.months) * 100) : 0;
  const onBooks = r.status === "ACTIVE" || r.status === "FULLY_DEPRECIATED";
  return (
    <>
      <tr
        id={`car-${r.id}`}
        className={cn(
          "scroll-mt-24 border-b border-line/70 transition-colors hover:bg-surface-2",
          off && "bg-warning/[0.06]",
          isOpen && "bg-brand-soft",
        )}
      >
        <td className="px-4 py-2.5">
          <span className="flex items-center gap-3">
            <Thumb
              attachmentId={r.photoId}
              alt={r.plateNo}
              size={40}
              icon="vehicle"
            />
            <span className="min-w-0">
              <Link
                href={`/vehicles/${r.id}`}
                className="block font-mono font-semibold text-fg hover:text-brand-ink"
              >
                {r.plateNo}
              </Link>
              <span className="block truncate text-xs text-muted">
                {[r.brand, r.model].filter(Boolean).join(" ") || "-"}
              </span>
            </span>
          </span>
        </td>
        <td className="px-3 py-2.5 text-right font-mono">
          {off ? "-" : fmtMoney(r.input!.cost)}
        </td>
        <td className="whitespace-nowrap px-3 py-2.5 text-xs">
          {off ? "-" : fmtDay(r.input!.start)}
        </td>
        <td className="whitespace-nowrap px-3 py-2.5 text-xs">
          {off ? "-" : `${r.input!.years} ปี`}
        </td>
        <td className="px-3 py-2.5 text-right font-mono font-semibold text-brand-ink">
          {off ? "-" : fmtMoney(r.charge)}
        </td>
        <td className="px-3 py-2.5 text-right font-mono">
          {off ? "-" : fmtMoney(r.accumulated)}
        </td>
        <td className="px-3 py-2.5 text-right font-mono font-semibold">
          {off || !onBooks ? "-" : fmtMoney(r.book)}
        </td>
        <td className="whitespace-nowrap px-3 py-2.5">
          <StatusBadge map={DEPRECIATION_STATUS} value={r.status} />
        </td>
        <td className="whitespace-nowrap px-4 py-2.5 text-right">
          {off ? (
            canEdit ? (
              <DepreciationDialog
                cars={[carOf(r)]}
                label="กรอกข้อมูล"
                size="sm"
                icon="edit"
              />
            ) : (
              <span className="text-xs text-muted">รอกรอกข้อมูล</span>
            )
          ) : (
            <Link
              href={toggle}
              scroll={false}
              aria-expanded={isOpen}
              className="inline-flex items-center gap-1 text-sm font-medium text-brand-ink hover:underline"
            >
              {isOpen ? "ซ่อน" : "ดูรายละเอียด"}{" "}
              <Icon
                name="chevronDown"
                size={14}
                className={cn("transition-transform", isOpen && "rotate-180")}
              />
            </Link>
          )}
        </td>
      </tr>
      {isOpen && r.input && (
        <tr className="border-b border-line">
          <td colSpan={9} className="bg-surface/60 p-4">
            <div className="rounded-lg border border-line bg-panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
                  {r.plateNo} · สรุปการตัดค่าเสื่อม
                  <Badge tone="success">
                    เดือน {Math.floor(r.elapsed)} / {r.months}
                  </Badge>
                </h3>
                {canEdit && (
                  <DepreciationDialog
                    cars={[carOf(r)]}
                    label="แก้ไขข้อมูล"
                    variant="secondary"
                    size="sm"
                    icon="edit"
                  />
                )}
              </div>
              <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
                <div className="min-w-0">
                  <div className="flex flex-wrap justify-between gap-2 text-xs font-medium">
                    <span className="text-muted">ความคืบหน้าค่าเสื่อม</span>
                    <span className="font-mono text-brand-ink">
                      {progress.toFixed(1)}% · เหลือ{" "}
                      {Math.max(0, Math.ceil(r.months - r.elapsed))} เดือน
                    </span>
                  </div>
                  <div
                    className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-line"
                    role="progressbar"
                    aria-valuenow={Math.round(progress)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="ความคืบหน้าค่าเสื่อม"
                  >
                    <span
                      className="anim-grow-x block h-full rounded-full bg-brand"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex justify-between text-xs text-muted">
                    <span>เริ่ม {fmtDay(r.input.start)}</span>
                    <span>สิ้นสุดตามแผน {fmtDay(r.end)}</span>
                  </div>
                  <p className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand/20 bg-brand-soft px-3 py-2 font-mono text-[13px]">
                    <span className="text-fg/80">
                      ({fmtMoney(r.input.cost)} − {fmtMoney(r.input.salvage)}) ÷{" "}
                      {r.months} เดือน
                    </span>
                    <strong className="text-brand-ink">
                      = {fmtMoney(r.monthlyPlan)} บาท/เดือน
                    </strong>
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-surface p-3">
                  <p className="text-xs font-semibold text-muted">
                    มูลค่าสุทธิตามบัญชี (Book Value)
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-success">
                    {fmtMoney(r.book)} ฿
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    ณ สิ้นเดือน{monthLabel}
                  </p>
                  <p className="mt-2 flex justify-between border-t border-line pt-2 text-xs">
                    <span className="text-muted">มูลค่าซาก</span>
                    <span className="font-mono font-semibold">
                      {fmtMoney(r.input.salvage)} บาท
                    </span>
                  </p>
                </div>
              </div>
              <div className="scroll-thin mt-4 overflow-x-auto">
                <table className="w-full min-w-[560px] text-[13px]">
                  <thead>
                    <tr className="border-b border-line bg-surface text-left text-[11.5px] font-semibold text-muted">
                      <th className="px-3 py-2">ปี</th>
                      <th className="px-3 py-2 text-right">ยอดต้นปี</th>
                      <th className="px-3 py-2 text-right">ค่าเสื่อมทั้งปี</th>
                      <th className="px-3 py-2 text-right">สะสมสิ้นปี</th>
                      <th className="px-3 py-2 text-right">มูลค่าปลายปี</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedule(r.input).map((s) => (
                      <tr
                        key={s.year}
                        className={cn(
                          "border-b border-line/60 last:border-0",
                          s.year === year && "bg-brand-soft font-medium",
                        )}
                      >
                        <td className="px-3 py-2 font-mono">
                          {s.year}
                          {s.year === year && (
                            <span className="ml-2 rounded bg-brand px-1.5 py-px font-sans text-[10.5px] font-semibold text-white">
                              ปีนี้
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {fmtMoney(s.opening)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {fmtMoney(s.charge)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {fmtMoney(s.accumulated)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {fmtMoney(s.closing)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
