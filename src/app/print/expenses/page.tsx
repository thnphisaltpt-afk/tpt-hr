import type { Metadata } from "next";
import { ExpenseCards } from "@/components/expense-cards";
import { PeriodLedger } from "@/components/period-ledger";
import { PrintDocument } from "@/components/print-document";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtMonth, fmtMoney, fmtNumber } from "@/lib/format";
import { param, selectedMonth, type SearchParams } from "@/lib/search-params";
import { monthRange } from "@/lib/time";
import { dayKey, WEEKDAY } from "@/lib/week";
import { EXPENSE_TYPE_LABEL, monthlyExpenseReport, type ExpenseLine, type ExpenseType } from "@/services/expense";
import { periodLedger } from "@/services/weekly-ledger";

export const metadata: Metadata = { title: "พิมพ์รายงานค่าใช้จ่ายประจำเดือน" };

const TYPES: { type: ExpenseType; label: string; color: string }[] = [
  { type: "PURCHASE", label: "จัดซื้อ", color: "#F97316" },
  { type: "MAINTENANCE", label: "ซ่อมบำรุง", color: "#2A78D6" },
  { type: "FUEL", label: "น้ำมัน", color: "#1BAF7A" },
  { type: "JOB", label: "ค่าใช้จ่ายงาน", color: "#6250D6" },
];
const MONTH_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

const Dot = ({ color }: { color: string }) => <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: color }} />;
const h = "mb-2 border-b border-gray-400 pb-1 text-[13px] font-bold";
const th = "border border-gray-500 bg-gray-100 px-1.5 py-1 text-[10.5px] font-semibold";
const td = "border border-gray-400 px-1.5 py-1";
const num = `${td} text-right tabular-nums whitespace-nowrap`;

const amount = (lines: ExpenseLine[]) => lines.reduce((n, l) => n + Number(l.amount), 0);
const dayName = (key: string) => {
  const wd = (new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7;
  return `${WEEKDAY[wd]} ${+key.slice(8, 10)} ${MONTH_SHORT[+key.slice(5, 7) - 1]}`;
};

/** Difference against last month: orange when spending went up, green when it went down. */
function Diff({ now, before }: { now: number; before: number }) {
  const d = now - before;
  if (Math.abs(d) < 0.005) return <span className="text-gray-500">เท่าเดิม</span>;
  const pct = before ? ` (${fmtNumber(Math.abs((d / before) * 100), 1)}%)` : "";
  return (
    <span className={d > 0 ? "text-orange-700" : "text-green-700"}>
      {d > 0 ? "▲" : "▼"} {fmtMoney(Math.abs(d))}
      {pct}
    </span>
  );
}

/**
 * A4 monthly expense report (SRS 12.6), as detailed as the weekly summary: cards, spending per day and category,
 * the change from last month, who was paid, then every line behind the figures and the month's stock, requisitions,
 * loans, repairs, trips and orders, so each amount can be traced to its documents. Same data and filters as /expenses.
 */
export default async function PrintExpensesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("expense:read");
  const sp = await searchParams;
  const { year, month } = selectedMonth(sp);
  const departmentId = param(sp, "departmentId");
  const expenseType = param(sp, "expenseType") as ExpenseType | undefined;
  const qs = new URLSearchParams({
    year: String(year),
    month: String(month),
    ...(departmentId ? { departmentId } : {}),
    ...(expenseType ? { expenseType } : {}),
  });
  const prevIdx = year * 12 + month - 2;
  const prev = { year: Math.floor(prevIdx / 12), month: (prevIdx % 12) + 1 };
  const filter = { departmentId, type: expenseType ?? null };
  const [summary, before, dept, ledger] = await Promise.all([
    monthlyExpenseReport({ year, month, ...filter }),
    monthlyExpenseReport({ ...prev, ...filter }),
    departmentId ? prisma.department.findUnique({ where: { id: departmentId } }) : null,
    periodLedger(monthRange(year, month), actor),
  ]);
  const monthLabel = fmtMonth(year, month);
  const filters = [dept && `แผนก: ${dept.name}`, expenseType && `ประเภท: ${EXPENSE_TYPE_LABEL[expenseType]}`].filter(Boolean).join(" · ");
  const types = TYPES.filter((t) => !expenseType || t.type === expenseType);

  // 1. Per day and category (only days with spending, so the table stays short).
  const days = [...new Set(summary.lines.map((l) => dayKey(l.date)))].sort();
  const daily = days.map((key) => {
    const own = summary.lines.filter((l) => dayKey(l.date) === key);
    return { key, parts: types.map((t) => amount(own.filter((l) => l.type === t.type))), total: amount(own), count: own.length };
  });
  const total = Number(summary.total);

  // 3. Who was paid: per category and payee, largest first.
  const payees = types.flatMap((t) => {
    const by = new Map<string, { count: number; amount: number; docs: string[] }>();
    for (const l of summary.lines.filter((l) => l.type === t.type)) {
      const p = by.get(l.party) ?? { count: 0, amount: 0, docs: [] };
      p.count++;
      p.amount += Number(l.amount);
      if (l.docNo !== "-") p.docs.push(l.docNo);
      by.set(l.party, p);
    }
    return [...by.entries()].sort((a, b) => b[1].amount - a[1].amount).map(([party, p]) => ({ t, party, ...p }));
  });

  return (
    <PrintDocument
      title="รายงานค่าใช้จ่ายประจำเดือน"
      subtitle={
        <>
          ประจำเดือน <b>{monthLabel}</b> เทียบกับ {fmtMonth(prev.year, prev.month)} · คำนวณ ณ {fmtDateTime(new Date())}
          {filters && <span className="block text-[11px]">{filters}</span>}
        </>
      }
      preparedBy={actor.fullName}
      backHref={`/expenses?${qs}`}
    >
      <div className="space-y-5 text-[11px]">
        <ExpenseCards s={summary} monthLabel={monthLabel} variant="print" />

        <div className="space-y-5">
          <section className="break-inside-avoid-page">
            <p className={h}>1. ค่าใช้จ่ายรายวันแยกตามหมวด (บาท)</p>
            {daily.length === 0 ? (
              <p className="border border-gray-300 p-3 text-center text-gray-500">ไม่มีค่าใช้จ่ายในเดือนนี้</p>
            ) : (
              <table className="print-table w-full border-collapse">
                <thead>
                  <tr className="text-right">
                    <th className={`${th} text-left`}>วัน</th>
                    {types.map((t) => (
                      <th key={t.type} className={th}>
                        <Dot color={t.color} />
                        {t.label}
                      </th>
                    ))}
                    <th className={th}>รวม</th>
                    <th className={th}>รายการ</th>
                  </tr>
                </thead>
                <tbody>
                  {daily.map((d) => (
                    <tr key={d.key} className="break-inside-avoid">
                      <td className={`${td} whitespace-nowrap`}>{dayName(d.key)}</td>
                      {d.parts.map((p, j) => (
                        <td key={j} className={num}>
                          {p ? fmtMoney(p) : "-"}
                        </td>
                      ))}
                      <td className={`${num} font-semibold`}>{fmtMoney(d.total)}</td>
                      <td className={num}>{fmtNumber(d.count)}</td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <td className={td}>รวมทั้งเดือน ({fmtNumber(daily.length)} วันที่มีค่าใช้จ่าย)</td>
                    {types.map((t, j) => (
                      <td key={j} className={num}>
                        {fmtMoney(daily.reduce((n, d) => n + d.parts[j], 0))}
                      </td>
                    ))}
                    <td className={num}>{fmtMoney(total)}</td>
                    <td className={num}>{fmtNumber(summary.lines.length)}</td>
                  </tr>
                </tbody>
              </table>
            )}
            <p className="mt-1 text-[10.5px] text-gray-700">แสดงเฉพาะวันที่มีค่าใช้จ่าย · ยอดรวมตรงกับการ์ดด้านบนและตาราง “ค่าใช้จ่ายทุกรายการ” ในหน้ารายละเอียด</p>
          </section>

          <section className="break-inside-avoid-page">
            <p className={h}>2. เทียบกับเดือนก่อน (บาท)</p>
            <table className="w-full border-collapse">
              <thead>
                <tr className="text-right">
                  <th className={`${th} text-left`}>หมวด</th>
                  <th className={th}>{fmtMonth(year, month)}</th>
                  <th className={th}>{fmtMonth(prev.year, prev.month)}</th>
                  <th className={th}>เปลี่ยนแปลง</th>
                </tr>
              </thead>
              <tbody>
                {types.map((t) => {
                  const now = amount(summary.lines.filter((l) => l.type === t.type));
                  const was = amount(before.lines.filter((l) => l.type === t.type));
                  return (
                    <tr key={t.type}>
                      <td className={td}>
                        <Dot color={t.color} />
                        {t.label}
                      </td>
                      <td className={num}>{fmtMoney(now)}</td>
                      <td className={num}>{fmtMoney(was)}</td>
                      <td className={num}>
                        <Diff now={now} before={was} />
                      </td>
                    </tr>
                  );
                })}
                <tr className="font-bold">
                  <td className={td}>รวม</td>
                  <td className={num}>{fmtMoney(total)}</td>
                  <td className={num}>{fmtMoney(before.total)}</td>
                  <td className={num}>
                    <Diff now={total} before={Number(before.total)} />
                  </td>
                </tr>
              </tbody>
            </table>
            <p className="mt-1.5 text-[10.5px] text-gray-700">
              ใบสั่งซื้อรอรับสินค้า (ภาระผูกพัน ณ วันพิมพ์ ไม่นับเป็นค่าใช้จ่าย): {fmtNumber(summary.pending.count)} ใบ · {fmtMoney(summary.pending.amount)} บาท
            </p>
          </section>
        </div>

        <section className="break-inside-avoid-page">
          <p className={h}>3. จ่ายให้ใคร เท่าไร (แยกตามหมวดและผู้รับเงิน / ผู้เกี่ยวข้อง)</p>
          {payees.length === 0 ? (
            <p className="text-gray-500">ไม่มีค่าใช้จ่ายในเดือนนี้</p>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={`${th} text-left`}>หมวด</th>
                  <th className={`${th} text-left`}>จ่ายให้ / ผู้เกี่ยวข้อง</th>
                  <th className={`${th} text-left`}>เอกสาร</th>
                  <th className={`${th} text-right`}>รายการ</th>
                  <th className={`${th} text-right`}>บาท</th>
                  <th className={`${th} text-right`}>% ของเดือน</th>
                </tr>
              </thead>
              <tbody>
                {payees.map((p, i) => (
                  <tr key={i} className="break-inside-avoid">
                    <td className={`${td} whitespace-nowrap`}>
                      <Dot color={p.t.color} />
                      {p.t.label}
                    </td>
                    <td className={td}>{p.party}</td>
                    <td className={`${td} font-mono text-[9.5px]`}>{p.docs.length ? p.docs.join(", ") : "-"}</td>
                    <td className={num}>{fmtNumber(p.count)}</td>
                    <td className={num}>{fmtMoney(p.amount)}</td>
                    <td className={num}>{total ? `${fmtNumber((p.amount / total) * 100, 1)}%` : "-"}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td className={td} colSpan={3}>
                    รวม
                  </td>
                  <td className={num}>{fmtNumber(summary.lines.length)}</td>
                  <td className={num}>{fmtMoney(total)}</td>
                  <td className={num}>{total ? "100%" : "-"}</td>
                </tr>
              </tbody>
            </table>
          )}
        </section>

        <p className="text-[10.5px] leading-snug text-gray-700">
          หลักเกณฑ์: จัดซื้อนับตามมูลค่าที่รับจริงในวันที่รับสินค้า (รวมภาษีและค่าขนส่งที่ปันส่วนตามมูลค่า) · ค่าซ่อมนับงานที่ซ่อมเสร็จหรือซ่อมไม่ได้ตามวันที่ปิดงาน
          (ไม่รวมอะไหล่ที่เบิกจากคลัง ซึ่งนับตอนซื้อแล้ว) · การเบิกวัสดุจากคลังไม่นับซ้ำ · ใบสั่งซื้อรอรับสินค้าเป็นภาระผูกพัน ไม่นับเป็นค่าใช้จ่าย ·
          ตัวเลขคำนวณจากข้อมูลในระบบ ณ เวลาที่พิมพ์
        </p>

        <PeriodLedger
          ledger={ledger}
          lines={summary.lines}
          money
          period="เดือน"
          heading="รายละเอียดประกอบรายงานค่าใช้จ่ายประจำเดือน"
          scopeNote={filters ? `ตาราง “ค่าใช้จ่ายทุกรายการ” แสดงตามตัวกรอง (${filters}) · ส่วนอื่นแสดงทั้งบริษัท` : undefined}
        />
      </div>
    </PrintDocument>
  );
}
