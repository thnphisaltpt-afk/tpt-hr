import type { Metadata } from "next";
import Link from "next/link";
import { ColumnChart, type Series } from "@/components/charts";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Kpi, Panel } from "@/components/ui/command";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { fmtMoney, fmtNumber } from "@/lib/format";
import { param, type SearchParams } from "@/lib/search-params";
import { dayLabel, shiftWeek, weekLabel, WEEKDAY } from "@/lib/week";
import { delta, loadWeekly } from "@/services/weekly-view";

export const metadata: Metadata = { title: "สรุปประจำสัปดาห์" };

const SERIES: Series[] = [
  { label: "จัดซื้อ", color: "rgb(var(--series-1))" },
  { label: "ซ่อมบำรุง", color: "rgb(var(--series-2))" },
  { label: "น้ำมัน", color: "rgb(var(--series-3))" },
  { label: "ค่าใช้จ่ายงาน", color: "rgb(var(--series-4))" },
];

/** "▲ 12.0%" / "▼ 3" against last week, coloured by whether the change is good. */
function Change({
  now,
  before,
  goodWhenUp,
  unit = "",
}: {
  now: number;
  before: number;
  goodWhenUp: boolean;
  unit?: string;
}) {
  const d = delta(now, before, goodWhenUp);
  if (d.diff === 0)
    return <span className="font-mono text-muted">= เท่าสัปดาห์ก่อน</span>;
  return (
    <span
      className={cn(
        "font-mono font-semibold",
        d.tone === "good" ? "text-success" : "text-brand-ink",
      )}
    >
      {d.diff > 0 ? "▲" : "▼"}{" "}
      {d.pct != null
        ? `${fmtNumber(Math.abs(d.pct), 1)}%`
        : `${fmtNumber(Math.abs(d.diff))}${unit}`}
    </span>
  );
}

export default async function WeeklyPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("report:read");
  const sp = await searchParams;
  const { w, prev, cur, before, detail, open, isCurrent, money, jobs } =
    await loadWeekly(actor, param(sp, "week"));
  const next = shiftWeek(w, 1);
  const weekQs = `week=${w.key}`;
  const openTotal = open.reduce((n, o) => n + o.count, 0);
  const maxIssued = detail.issued.top[0]?.qty ?? 0;
  const typesTotal = detail.maintenance.types.reduce((n, t) => n + t.count, 0);

  return (
    <>
      <PageHeader
        title="สรุปประจำสัปดาห์"
        description="ภาพรวมทุกระบบของสัปดาห์ (จันทร์–อาทิตย์) เทียบกับสัปดาห์ก่อน คำนวณจากข้อมูลจริงทุกครั้งที่เปิด"
        help="ถ้ามีการแก้เอกสารย้อนหลัง ตัวเลขของสัปดาห์เก่าจะเปลี่ยนตาม ต้องการตัวเลขตายตัวให้กดพิมพ์ A4 เก็บไว้ทุกสัปดาห์"
        actions={
          <>
            <Link
              href={`/print/weekly?${weekQs}`}
              className={buttonClass("secondary")}
            >
              <Icon name="printer" size={16} /> พิมพ์ A4
            </Link>
            {can(actor, "report:export") && (
              <a
                href={`/api/weekly/export?${weekQs}`}
                className={buttonClass("secondary")}
              >
                <Icon name="download" size={16} /> ส่งออก CSV
              </a>
            )}
          </>
        }
      />

      <nav
        aria-label="เลือกสัปดาห์"
        className="card spot mb-4 flex flex-wrap items-center justify-between gap-3 p-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/weekly?week=${prev.key}`}
            className={buttonClass("secondary", "sm")}
          >
            ◀ สัปดาห์ก่อน
          </Link>
          <span className="px-2 text-center">
            <span className="block text-[15px] font-bold text-fg">
              {weekLabel(w)}
            </span>
            <span className="block text-xs text-muted">
              สัปดาห์ที่ {w.no} ของปี {w.year} · จันทร์–อาทิตย์
            </span>
          </span>
          {isCurrent ? (
            <span
              className={buttonClass(
                "secondary",
                "sm",
                "pointer-events-none opacity-50",
              )}
              aria-disabled="true"
            >
              สัปดาห์ถัดไป ▶
            </span>
          ) : (
            <Link
              href={`/weekly?week=${next.key}`}
              className={buttonClass("secondary", "sm")}
            >
              สัปดาห์ถัดไป ▶
            </Link>
          )}
          {!isCurrent && (
            <Link href="/weekly" className={buttonClass("primary", "sm")}>
              สัปดาห์นี้
            </Link>
          )}
        </div>
        <span className="text-xs text-muted">
          เทียบกับ {weekLabel(prev)}
          {isCurrent && " · สัปดาห์นี้ยังไม่จบ ตัวเลขจะเพิ่มขึ้นจนถึงวันอาทิตย์"}
        </span>
      </nav>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {money && (
          <Kpi
            featured
            compact
            label="ค่าใช้จ่ายสัปดาห์นี้"
            value={fmtMoney(cur.expense.total)}
            unit="บาท"
            icon="expense"
            hint={
              <span className="block w-full">
                <span
                  className="flex h-1.5 overflow-hidden rounded-full bg-line"
                  aria-hidden="true"
                >
                  {SERIES.map((s, i) => (
                    <span
                      key={s.label}
                      style={{
                        width: `${cur.expense.total ? (cur.expense.daily.reduce((n, d) => n + d.parts[i], 0) / cur.expense.total) * 100 : 0}%`,
                        background: s.color,
                      }}
                    />
                  ))}
                </span>
                <span className="mt-1.5 block">
                  <Change
                    now={cur.expense.total}
                    before={before.expense.total}
                    goodWhenUp={false}
                  />{" "}
                  จากสัปดาห์ก่อน
                </span>
              </span>
            }
          />
        )}
        <Kpi
          compact
          href="/requisitions"
          label="ใบเบิก"
          value={fmtNumber(cur.requisitions)}
          unit="ใบ"
          icon="requisition"
          tone="info"
          hint={`จ่ายแล้ว ${fmtNumber(cur.issuedReqs)} ใบ`}
          aside={
            <Change
              now={cur.requisitions}
              before={before.requisitions}
              goodWhenUp
              unit=" ใบ"
            />
          }
        />
        <Kpi
          compact
          href="/maintenance"
          label="งานซ่อม: ปิดได้"
          value={fmtNumber(cur.repairsClosed)}
          unit="งาน"
          icon="maintenance"
          tone="success"
          hint={`เปิดใหม่ ${fmtNumber(cur.repairsNew)} งาน`}
          aside={
            <Change
              now={cur.repairsClosed}
              before={before.repairsClosed}
              goodWhenUp
              unit=" งาน"
            />
          }
        />
        <Kpi
          compact
          href="/materials?stockStatus=LOW"
          label="วัสดุใกล้หมด (ตอนนี้)"
          value={fmtNumber(detail.purchasing.lowStock)}
          unit="รายการ"
          icon="materials"
          tone="danger"
          accent={detail.purchasing.lowStock ? "danger" : "none"}
          colorValue
          hint="ถึงหรือต่ำกว่าจำนวนขั้นต่ำ"
        />
        <Kpi
          compact
          label="รายการค้างที่ต้องติดตาม"
          value={fmtNumber(openTotal)}
          unit="รายการ"
          icon="bell"
          tone="warning"
          accent={openTotal ? "warning" : "none"}
          colorValue
          hint="ณ ตอนนี้ ดูรายละเอียดด้านล่าง"
        />
      </div>

      <div className="mb-4 grid gap-4 xl:grid-cols-12">
        {money && (
          <Panel
            className="xl:col-span-8"
            icon="report"
            title="ค่าใช้จ่ายรายวัน 7 วัน (บาท)"
            subtitle="แยกตามหมวด · ชี้ที่แท่งเพื่อดูตัวเลข"
          >
            <ColumnChart
              kind="money"
              height={250}
              series={SERIES}
              ariaLabel="กราฟค่าใช้จ่ายรายวันของสัปดาห์ แยก 4 หมวด"
              data={cur.expense.daily.map((d, i) => ({
                label: WEEKDAY[i],
                fullLabel: dayLabel(d.key, i),
                value: d.total,
                parts: d.parts,
              }))}
            />
            <p className="mt-3 flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-xs text-muted">
              <span>
                รวม{" "}
                <strong className="font-mono text-fg">
                  {fmtMoney(cur.expense.total)} บาท
                </strong>{" "}
                · สัปดาห์ก่อน{" "}
                <span className="font-mono">
                  {fmtMoney(before.expense.total)} บาท
                </span>
              </span>
              <Link
                href={`/expenses`}
                className="font-medium text-brand-ink hover:underline"
              >
                ดูค่าใช้จ่ายประจำเดือน
              </Link>
            </p>
          </Panel>
        )}
        <Panel
          className={money ? "xl:col-span-4" : "xl:col-span-12"}
          icon="bell"
          tone="warning"
          title="ต้องทำต่อ"
          subtitle="รายการค้าง ณ ตอนนี้"
          aside={<Badge>{openTotal} ค้าง</Badge>}
        >
          <ul className="space-y-2">
            {open.map((o) => (
              <li key={o.key}>
                <Link
                  href={o.href}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] transition-colors hover:border-brand/40",
                    o.late && o.count
                      ? "border-danger/30 bg-danger/[0.05]"
                      : "border-line bg-surface",
                  )}
                >
                  <Icon
                    name={o.icon}
                    size={16}
                    className={o.late && o.count ? "text-danger" : "text-muted"}
                  />
                  <span className="flex-1 font-medium">{o.label}</span>
                  <span
                    className={cn(
                      "font-mono font-semibold",
                      o.late && o.count ? "text-danger" : "text-fg",
                    )}
                  >
                    {fmtNumber(o.count)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="mb-4 grid gap-4 xl:grid-cols-3">
        <Panel icon="requisition" title="เบิกจ่ายวัสดุ" subtitle="จ่ายมากสุด 5 อันดับ">
          {detail.issued.top.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">
              ไม่มีการจ่ายวัสดุในสัปดาห์นี้
            </p>
          ) : (
            <ol className="space-y-2.5">
              {detail.issued.top.map((m, i) => (
                <li key={m.name} className="text-[13px]">
                  <span className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">
                      {i + 1}. {m.name}
                    </span>
                    <span className="shrink-0 font-mono font-semibold">
                      {fmtNumber(m.qty)} {m.unit}
                    </span>
                  </span>
                  <span
                    className="mt-1 block h-1.5 overflow-hidden rounded-full bg-line"
                    aria-hidden="true"
                  >
                    <span
                      className="block h-full rounded-full bg-brand"
                      style={{ width: `${(m.qty / maxIssued) * 100}%` }}
                    />
                  </span>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-3 border-t border-line pt-3 text-xs text-muted">
            {money && (
              <>
                มูลค่าที่จ่าย{" "}
                <strong className="font-mono text-fg">
                  {fmtMoney(detail.issued.value)} บาท
                </strong>{" "}
                ·{" "}
              </>
            )}
            คืนวัสดุ (ตรวจรับแล้ว) {fmtNumber(detail.issued.returns)} ใบ
          </p>
        </Panel>

        <Panel icon="maintenance" tone="info" title="อุปกรณ์และงานซ่อม">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ["แจ้งใหม่", `${fmtNumber(cur.repairsNew)} งาน`],
              ["ปิดงาน", `${fmtNumber(cur.repairsClosed)} งาน`],
              [
                "เวลาเฉลี่ย",
                cur.repairHours != null
                  ? `${fmtNumber(cur.repairHours, 1)} ชม.`
                  : "-",
              ],
            ].map(([k, v]) => (
              <div
                key={k}
                className="rounded-lg border border-line bg-surface px-2 py-2"
              >
                <p className="text-[11px] text-muted">{k}</p>
                <p className="font-mono text-[15px] font-semibold">{v}</p>
              </div>
            ))}
          </div>
          <h3 className="mb-1.5 mt-3 text-xs font-semibold text-muted">
            ประเภทการซ่อมที่พบบ่อย
          </h3>
          {detail.maintenance.types.length === 0 ? (
            <p className="text-sm text-muted">ไม่มีการแจ้งซ่อมในสัปดาห์นี้</p>
          ) : (
            <ol className="space-y-2">
              {detail.maintenance.types.map((t, i) => (
                <li key={t.name} className="text-[13px]">
                  <span className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">
                      {i + 1}. {t.name}
                    </span>
                    <span className="font-mono text-xs font-semibold">
                      {fmtNumber((t.count / typesTotal) * 100, 0)}%
                    </span>
                  </span>
                  <span
                    className="mt-1 block h-1.5 overflow-hidden rounded-full bg-line"
                    aria-hidden="true"
                  >
                    <span
                      className="block h-full rounded-full bg-info"
                      style={{ width: `${(t.count / typesTotal) * 100}%` }}
                    />
                  </span>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-3 border-t border-line pt-3 text-xs text-muted">
            ยืมออก {fmtNumber(detail.maintenance.loanedOut)} ชิ้น · คืน{" "}
            {fmtNumber(detail.maintenance.loanReturned)} ชิ้น · ยังไม่คืน{" "}
            {fmtNumber(detail.maintenance.stillOut)} ชิ้น
          </p>
        </Panel>

        <Panel icon="purchase" tone="success" title="คลังและจัดซื้อ">
          <dl className="divide-y divide-line/70 text-[13px]">
            {[
              [
                "รับสินค้าเข้าคลัง",
                `${fmtNumber(detail.purchasing.receipts)} ครั้ง${money ? ` (${fmtMoney(detail.purchasing.receiptValue)} บาท)` : ""}`,
                false,
              ],
              ["ใบสั่งซื้อใหม่", `${fmtNumber(detail.purchasing.newPos)} ใบ`, false],
              [
                "ต่ำกว่าขั้นต่ำ (ตอนนี้)",
                `${fmtNumber(detail.purchasing.lowStock)} รายการ`,
                detail.purchasing.lowStock > 0,
              ],
            ].map(([k, v, bad]) => (
              <div
                key={k as string}
                className="flex justify-between gap-2 py-2"
              >
                <dt className="text-muted">{k}</dt>
                <dd
                  className={cn(
                    "font-mono font-semibold",
                    bad && "text-danger",
                  )}
                >
                  {v}
                </dd>
              </div>
            ))}
            <div className="flex justify-between gap-2 py-2">
              <dt className="text-muted">ผลตรวจนับล่าสุด</dt>
              <dd>
                {detail.purchasing.stocktake ? (
                  <Badge
                    tone={
                      detail.purchasing.stocktake.matchPct >= 95
                        ? "success"
                        : "warning"
                    }
                  >
                    ตรงกัน {fmtNumber(detail.purchasing.stocktake.matchPct, 1)}%
                  </Badge>
                ) : (
                  <span className="text-muted">ยังไม่มี</span>
                )}
              </dd>
            </div>
          </dl>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel icon="vehicle" tone="info" title="รถและน้ำมัน">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["จำนวนเที่ยว", fmtNumber(detail.fleet.trips), "เที่ยว"],
              ["ระยะทาง", fmtNumber(detail.fleet.km), "กม."],
              ["น้ำมัน", fmtNumber(detail.fleet.litres, 1), "ลิตร"],
              [
                "เฉลี่ย",
                detail.fleet.kmPerLitre != null
                  ? fmtNumber(detail.fleet.kmPerLitre, 1)
                  : "-",
                "กม./ลิตร",
              ],
            ].map(([k, v, u]) => (
              <div
                key={k}
                className="rounded-lg border border-line bg-surface px-3 py-2"
              >
                <p className="text-[11px] text-muted">{k}</p>
                <p className="font-mono text-lg font-bold">
                  {v}{" "}
                  <span className="font-sans text-[11px] font-medium text-muted">
                    {u}
                  </span>
                </p>
              </div>
            ))}
          </div>
          <h3 className="mb-1.5 mt-3 text-xs font-semibold text-muted">
            รถที่ใช้งานมากสุด
          </h3>
          {detail.fleet.top.length === 0 ? (
            <p className="text-sm text-muted">ไม่มีการเบิกรถในสัปดาห์นี้</p>
          ) : (
            <ol className="divide-y divide-line/70 text-[13px]">
              {detail.fleet.top.map((c, i) => (
                <li
                  key={c.plateNo}
                  className="flex justify-between gap-2 py-1.5"
                >
                  <span>
                    {i + 1}. <span className="font-mono">{c.plateNo}</span>{" "}
                    {c.type && <span className="text-muted">({c.type})</span>}
                  </span>
                  <span className="font-mono text-xs">
                    {fmtNumber(c.km)} กม. / {fmtNumber(c.trips)} เที่ยว
                  </span>
                </li>
              ))}
            </ol>
          )}
          {money && (
            <p className="mt-3 border-t border-line pt-3 text-xs text-muted">
              ค่าน้ำมันรวม{" "}
              <strong className="font-mono text-fg">
                {fmtMoney(detail.fleet.fuelCost)} บาท
              </strong>
            </p>
          )}
        </Panel>

        {jobs && (
          <Panel
            flush
            icon="job"
            title="สรุปงาน"
            subtitle="งานที่เปิดอยู่ หรือเริ่ม/ปิดในสัปดาห์นี้"
          >
            {detail.jobs.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted">
                ไม่มีงานในช่วงนี้
              </p>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-surface text-left text-[11.5px] font-semibold text-muted">
                    <th className="px-4 py-2">เลขที่งาน</th>
                    <th className="px-3 py-2">ชื่องาน</th>
                    <th className="px-3 py-2">สถานะ</th>
                    {money && (
                      <th className="px-4 py-2 text-right">ค่าใช้จ่ายรวมของงาน</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {detail.jobs.map((j) => (
                    <tr
                      key={j.id}
                      className="border-b border-line/70 last:border-0 hover:bg-surface-2"
                    >
                      <td className="whitespace-nowrap px-4 py-2">
                        <Link
                          href={`/jobs/${j.id}`}
                          className="font-mono text-xs font-semibold text-brand-ink hover:underline"
                        >
                          {j.docNo}
                        </Link>
                      </td>
                      <td className="max-w-[14rem] truncate px-3 py-2">
                        {j.name}
                      </td>
                      <td className="px-3 py-2">
                        {j.status === "OPEN" ? (
                          <Badge tone="warning">เปิดอยู่</Badge>
                        ) : (
                          <Badge tone="success">ปิดแล้ว</Badge>
                        )}
                      </td>
                      {money && (
                        <td className="px-4 py-2 text-right font-mono">
                          {fmtMoney(j.cost)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                {money && (
                  <tfoot>
                    <tr className="border-t border-line bg-surface font-semibold">
                      <td colSpan={3} className="px-4 py-2 text-right text-xs">
                        รวมค่าใช้จ่ายของงานที่แสดง (ตั้งแต่เปิดงาน)
                      </td>
                      <td className="px-4 py-2 text-right font-mono">
                        {fmtMoney(detail.jobs.reduce((n, j) => n + j.cost, 0))}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            )}
          </Panel>
        )}
      </div>

      <p className="mt-4 flex flex-wrap justify-between gap-2 rounded-lg border border-line bg-surface-2 px-4 py-3 text-xs text-muted">
        <span>
          ตัวเลขคำนวณจากข้อมูลจริงทุกครั้งที่เปิด ถ้าต้องการเก็บตัวเลขตายตัวให้กดพิมพ์ A4 ทุกสัปดาห์
        </span>
        <span>ระบบแจ้งเตือนที่กระดิ่งทุกเช้าวันจันทร์เมื่อสรุปสัปดาห์ก่อนพร้อม</span>
      </p>
    </>
  );
}
