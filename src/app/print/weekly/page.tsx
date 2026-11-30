import type { Metadata } from "next";
import { PrintDocument } from "@/components/print-document";
import { requireActor } from "@/lib/auth/current";
import { fmtDateTime, fmtMoney, fmtNumber } from "@/lib/format";
import { dayLabel, weekLabel } from "@/lib/week";
import { delta, loadWeekly } from "@/services/weekly-view";
import { weekLedger } from "@/services/weekly-ledger";
import { PeriodLedger } from "@/components/period-ledger";

export const metadata: Metadata = { title: "พิมพ์สรุปประจำสัปดาห์" };

const TYPES = [
  { label: "จัดซื้อ", color: "#F97316" },
  { label: "ซ่อมบำรุง", color: "#2A78D6" },
  { label: "น้ำมัน", color: "#1BAF7A" },
  { label: "ค่าใช้จ่ายงาน", color: "#6250D6" },
];

const Dot = ({ color }: { color: string }) => <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: color }} />;

/** "▲ 11.9%": orange when the change is bad (more spending), green when good. */
function Change({ now, before, goodWhenUp, unit = "" }: { now: number; before: number; goodWhenUp: boolean; unit?: string }) {
  const d = delta(now, before, goodWhenUp);
  if (d.diff === 0) return <span className="text-gray-500">เท่าเดิม</span>;
  return (
    <span className={d.tone === "good" ? "text-green-700" : "text-orange-700"}>
      {d.diff > 0 ? "▲" : "▼"} {d.pct != null ? `${fmtNumber(Math.abs(d.pct), 1)}%` : `${fmtNumber(Math.abs(d.diff))}${unit}`}
    </span>
  );
}

const box = "break-inside-avoid rounded border border-gray-400 p-2.5";
const h = "mb-1.5 border-b border-gray-300 pb-0.5 text-[12px] font-bold";

/** One A4 portrait sheet: the week's figures, the daily expense table, each module, and two blank signature lines. */
export default async function PrintWeeklyPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const actor = await requireActor("report:read");
  const { week } = await searchParams;
  const { w, prev, cur, before, detail, open, money, jobs } = await loadWeekly(actor, week);
  const ledger = await weekLedger(w, actor);
  const totals = [0, 1, 2, 3].map((i) => cur.expense.daily.reduce((n, d) => n + d.parts[i], 0));

  return (
    <PrintDocument
      title={`รายงานสรุปประจำสัปดาห์ ${weekLabel(w)}`}
      subtitle={`เลขที่ RPT-${w.year}-W${String(w.no).padStart(2, "0")} · จันทร์–อาทิตย์ เทียบกับ ${weekLabel(prev)} · คำนวณ ณ ${fmtDateTime(new Date())}`}
      preparedBy={actor.fullName}
      backHref={`/weekly?week=${w.key}`}
      signatures={["ผู้จัดทำ", "ผู้ตรวจสอบและอนุมัติ"]}
    >
      <div className="space-y-3.5 text-[11.5px]">
        <div className="grid grid-cols-5 gap-2">
          {money && (
            <div className={box}>
              <p className="text-gray-600">ค่าใช้จ่ายรวม</p>
              <p className="tabular-nums text-[15px] font-bold">{fmtMoney(cur.expense.total)}</p>
              <Change now={cur.expense.total} before={before.expense.total} goodWhenUp={false} />
            </div>
          )}
          <div className={box}>
            <p className="text-gray-600">ใบเบิก</p>
            <p className="tabular-nums text-[15px] font-bold">{fmtNumber(cur.requisitions)} ใบ</p>
            จ่ายแล้ว {fmtNumber(cur.issuedReqs)} · <Change now={cur.requisitions} before={before.requisitions} goodWhenUp unit=" ใบ" />
          </div>
          <div className={box}>
            <p className="text-gray-600">งานซ่อม</p>
            <p className="tabular-nums text-[15px] font-bold">
              ปิด {fmtNumber(cur.repairsClosed)} / ใหม่ {fmtNumber(cur.repairsNew)}
            </p>
            {cur.repairHours != null ? `เฉลี่ย ${fmtNumber(cur.repairHours, 1)} ชม.` : "-"}
          </div>
          <div className={box}>
            <p className="text-gray-600">วัสดุใกล้หมด (ณ วันพิมพ์)</p>
            <p className="tabular-nums text-[15px] font-bold">{fmtNumber(detail.purchasing.lowStock)} รายการ</p>
          </div>
          <div className={box}>
            <p className="text-gray-600">รายการค้าง (ณ วันพิมพ์)</p>
            <p className="tabular-nums text-[15px] font-bold">{fmtNumber(open.reduce((n, o) => n + o.count, 0))} รายการ</p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {money && (
            <div className="col-span-2">
              <p className={h}>1. ค่าใช้จ่ายรายวันแยกตามหมวด (บาท)</p>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-gray-400 text-right">
                    <th className="py-1 text-left">วัน</th>
                    {TYPES.map((t) => (
                      <th key={t.label} className="py-1">
                        <Dot color={t.color} />
                        {t.label}
                      </th>
                    ))}
                    <th className="py-1">รวม</th>
                  </tr>
                </thead>
                <tbody>
                  {cur.expense.daily.map((d, i) => (
                    <tr key={d.key} className="border-b border-gray-200 text-right tabular-nums">
                      <td className="whitespace-nowrap py-0.5 text-left font-sans">{dayLabel(d.key, i)}</td>
                      {d.parts.map((p, j) => (
                        <td key={j}>{fmtMoney(p)}</td>
                      ))}
                      <td className="font-semibold">{fmtMoney(d.total)}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-gray-500 text-right tabular-nums font-bold">
                    <td className="py-1 text-left font-sans">รวม 7 วัน</td>
                    {totals.map((t, j) => (
                      <td key={j}>{fmtMoney(t)}</td>
                    ))}
                    <td>{fmtMoney(cur.expense.total)}</td>
                  </tr>
                </tbody>
              </table>
              <p className="mt-1 text-gray-600">
                สัปดาห์ก่อน {fmtMoney(before.expense.total)} บาท · ต่าง {fmtMoney(cur.expense.total - before.expense.total)} บาท
              </p>
            </div>
          )}
          <div className={money ? "" : "col-span-3"}>
            <p className={h}>2. รายการต้องทำต่อ (ณ วันพิมพ์)</p>
            <ul className="space-y-1">
              {open.map((o) => (
                <li key={o.key} className={`flex justify-between rounded border px-2 py-1 ${o.late && o.count ? "border-red-300 text-red-700" : "border-gray-300"}`}>
                  <span>{o.label}</span>
                  <span className="tabular-nums font-semibold">{fmtNumber(o.count)} รายการ</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className={box}>
            <p className={h}>3. เบิกจ่ายวัสดุ (5 อันดับ)</p>
            {detail.issued.top.length === 0 ? (
              <p className="text-gray-500">ไม่มีการจ่ายวัสดุ</p>
            ) : (
              <ol>
                {detail.issued.top.map((m, i) => (
                  <li key={m.name} className="flex justify-between gap-2">
                    <span className="truncate">
                      {i + 1}. {m.name}
                    </span>
                    <span className="tabular-nums">
                      {fmtNumber(m.qty)} {m.unit}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <p className="mt-1 text-gray-600">
              {money && `มูลค่าที่จ่าย ${fmtMoney(detail.issued.value)} บาท · `}คืนวัสดุ {fmtNumber(detail.issued.returns)} ใบ
            </p>
          </div>
          <div className={box}>
            <p className={h}>4. อุปกรณ์และงานซ่อม</p>
            <p>
              แจ้งใหม่ {fmtNumber(cur.repairsNew)} · ปิดงาน {fmtNumber(cur.repairsClosed)} · เฉลี่ย {cur.repairHours != null ? `${fmtNumber(cur.repairHours, 1)} ชม.` : "-"}
            </p>
            {detail.maintenance.types.map((t, i) => (
              <p key={t.name} className="flex justify-between">
                <span>
                  {i + 1}. {t.name}
                </span>
                <span className="tabular-nums">{fmtNumber(t.count)} งาน</span>
              </p>
            ))}
            <p className="mt-1 text-gray-600">
              ยืมออก {fmtNumber(detail.maintenance.loanedOut)} · คืน {fmtNumber(detail.maintenance.loanReturned)} · ยังไม่คืน {fmtNumber(detail.maintenance.stillOut)} ชิ้น
            </p>
          </div>
          <div className={box}>
            <p className={h}>5. คลังและจัดซื้อ</p>
            <p className="flex justify-between">
              <span>รับสินค้าเข้าคลัง</span>
              <span className="tabular-nums">
                {fmtNumber(detail.purchasing.receipts)} ครั้ง{money ? ` (${fmtMoney(detail.purchasing.receiptValue)})` : ""}
              </span>
            </p>
            <p className="flex justify-between">
              <span>ใบสั่งซื้อใหม่</span>
              <span className="tabular-nums">{fmtNumber(detail.purchasing.newPos)} ใบ</span>
            </p>
            <p className="flex justify-between">
              <span>ต่ำกว่าขั้นต่ำ</span>
              <span className="tabular-nums">{fmtNumber(detail.purchasing.lowStock)} รายการ</span>
            </p>
            <p className="flex justify-between">
              <span>ผลตรวจนับล่าสุด</span>
              <span className="tabular-nums">{detail.purchasing.stocktake ? `ตรงกัน ${fmtNumber(detail.purchasing.stocktake.matchPct, 1)}%` : "-"}</span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className={box}>
            <p className={h}>6. รถและน้ำมัน</p>
            <p>
              {fmtNumber(detail.fleet.trips)} เที่ยว · {fmtNumber(detail.fleet.km)} กม. · {fmtNumber(detail.fleet.litres, 1)} ลิตร · เฉลี่ย {detail.fleet.kmPerLitre != null ? fmtNumber(detail.fleet.kmPerLitre, 1) : "-"} กม./ลิตร
            </p>
            {detail.fleet.top.map((c, i) => (
              <p key={c.plateNo} className="flex justify-between">
                <span>
                  {i + 1}. {c.plateNo}
                  {c.type ? ` (${c.type})` : ""}
                </span>
                <span className="tabular-nums">
                  {fmtNumber(c.km)} กม. / {fmtNumber(c.trips)} เที่ยว
                </span>
              </p>
            ))}
            {money && <p className="mt-1 text-gray-600">ค่าน้ำมันรวม {fmtMoney(detail.fleet.fuelCost)} บาท</p>}
          </div>
          {jobs && (
            <div className={box}>
              <p className={h}>7. สรุปงาน</p>
              {detail.jobs.length === 0 ? (
                <p className="text-gray-500">ไม่มีงานในช่วงนี้</p>
              ) : (
                <table className="w-full">
                  <tbody>
                    {detail.jobs.map((j) => (
                      <tr key={j.id}>
                        <td className="font-mono text-[0.92em]">{j.docNo}</td>
                        <td className="max-w-[10rem] truncate">{j.name}</td>
                        <td>{j.status === "OPEN" ? "เปิดอยู่" : "ปิดแล้ว"}</td>
                        {money && <td className="text-right tabular-nums">{fmtMoney(j.cost)}</td>}
                      </tr>
                    ))}
                    {money && (
                      <tr className="border-t border-gray-400 font-semibold">
                        <td colSpan={3}>รวมค่าใช้จ่ายของงานที่แสดง (ตั้งแต่เปิดงาน)</td>
                        <td className="text-right tabular-nums">{fmtMoney(detail.jobs.reduce((n, j) => n + j.cost, 0))}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>

        <p className="text-[10px] text-gray-500">ตัวเลขคำนวณจากข้อมูลในระบบ ณ เวลาที่พิมพ์ ถ้ามีการแก้เอกสารย้อนหลังภายหลัง ตัวเลขในระบบอาจต่างจากเอกสารฉบับนี้</p>

        <PeriodLedger ledger={ledger} lines={cur.expense.lines} money={money} />
      </div>
    </PrintDocument>
  );
}
