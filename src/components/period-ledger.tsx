import type { ReactNode } from "react";
import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { fmtDate, fmtDateTime, fmtMoney, fmtNumber } from "@/lib/format";
import { EXPENSE_TYPE_LABEL, type ExpenseLine, type ExpenseType } from "@/services/expense";
import type { weekLedger } from "@/services/weekly-ledger";
import { CONDITION, MAINTENANCE_STATUS, PO_STATUS, REQUISITION_STATUS } from "@/lib/status-labels";

type Ledger = Awaited<ReturnType<typeof weekLedger>>;

const th = "border border-gray-500 bg-gray-100 px-1.5 py-1 text-left font-semibold";
const td = "border border-gray-400 px-1.5 py-0.5 align-top";
const num = `${td} text-right tabular-nums whitespace-nowrap`;
const short = (d: Date | null | undefined) => (d ? fmtDateTime(d).replace(/ \d{4}/, "") : "-");
const signed = (v: number) => (v > 0 ? `+${fmtNumber(v)}` : fmtNumber(v));

function Part({ no, title, note, children }: { no: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section className="mt-4 first:mt-0">
      <h3 className="mb-1.5 break-after-avoid border-b border-gray-300 pb-0.5 text-[12.5px] font-bold">
        {no}. {title}
      </h3>
      {note && <p className="mb-1 text-[10px] text-gray-700">{note}</p>}
      {children}
    </section>
  );
}
const Empty = ({ children }: { children: ReactNode }) => <p className="text-[10px] text-gray-500">{children}</p>;
const Mark = ({ on }: { on: boolean }) => (on ? <BackdatedBadge className="ml-1 px-1 py-0 text-[8.5px]" /> : null);

/**
 * Pages after the one-page weekly summary (and after the monthly expense report): every line behind each figure, so a reviewer can follow where each amount
 * and each material came from and went to. Totals here equal the summary's totals.
 */
export function PeriodLedger({
  ledger,
  lines,
  money,
  period = "สัปดาห์",
  heading = "รายละเอียดประกอบสรุปประจำสัปดาห์",
  scopeNote,
}: {
  ledger: Ledger;
  lines: ExpenseLine[];
  money: boolean;
  /** "สัปดาห์" or "เดือน": used in every section title. */
  period?: "สัปดาห์" | "เดือน";
  heading?: string;
  /** Shown under the heading, e.g. when the expense table is filtered but the other sections are company-wide. */
  scopeNote?: string;
}) {
  const types: ExpenseType[] = ["PURCHASE", "MAINTENANCE", "FUEL", "JOB"];
  const total = lines.reduce((s, l) => s + Number(l.amount), 0);
  let part = 0;
  const next = () => String.fromCharCode(0x0e01 + part++); // ก ข ค …

  return (
    <div className="ledger mt-6 space-y-1 text-[10.5px] leading-snug" style={{ breakBefore: "page" }}>
      <h2 className="border-b-2 border-gray-700 pb-1 text-[14px] font-bold">{heading} (ตรวจสอบที่มา-ที่ไป)</h2>
      <p className="text-[10px] text-gray-700">
        ทุกตัวเลขในหน้าสรุปมาจากรายการด้านล่าง เรียงตามวันเวลาที่เกิดขึ้นจริง · ป้ายสีเหลือง “ย้อนหลัง” = เอกสารที่บันทึกเข้าระบบภายหลังวันที่เกิดขึ้นจริง
      </p>
      {scopeNote && <p className="text-[10px] font-semibold text-gray-700">{scopeNote}</p>}

      {money && (
        <Part no={next()} title="ค่าใช้จ่ายทุกรายการ" note="ยอดรวมตรงกับตาราง “1. ค่าใช้จ่ายรายวันแยกตามหมวด” ในหน้าสรุป">
          {lines.length === 0 ? (
            <Empty>ไม่มีค่าใช้จ่ายใน{period}นี้</Empty>
          ) : (
            <table className="print-table w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>วันที่</th>
                  <th className={th}>หมวด</th>
                  <th className={th}>เลขที่</th>
                  <th className={th}>อ้างอิง</th>
                  <th className={th}>รายการ</th>
                  <th className={th}>จ่ายให้ / ผู้เกี่ยวข้อง</th>
                  <th className={`${th} text-right`}>บาท</th>
                </tr>
              </thead>
              <tbody>
                {types.flatMap((t) => {
                  const rows = lines.filter((l) => l.type === t);
                  if (!rows.length) return [];
                  return [
                    ...rows.map((l, i) => (
                      <tr key={t + i} className="break-inside-avoid">
                        <td className={`${td} whitespace-nowrap`}>{fmtDate(l.date)}</td>
                        <td className={td}>{EXPENSE_TYPE_LABEL[t]}</td>
                        <td className={`${td} font-mono`}>{l.docNo}</td>
                        <td className={`${td} font-mono`}>{l.refDocNo ?? "-"}</td>
                        <td className={td}>
                          {l.description}
                          {l.status && l.status !== "-" ? <span className="text-gray-500"> · {l.status}</span> : null}
                          {l.note ? <span className="text-gray-500"> · {l.note}</span> : null}
                        </td>
                        <td className={td}>{l.party}</td>
                        <td className={num}>{fmtMoney(l.amount)}</td>
                      </tr>
                    )),
                    <tr key={t + "sum"} className="bg-gray-50 font-semibold">
                      <td className={td} colSpan={6}>
                        รวม{EXPENSE_TYPE_LABEL[t]} ({rows.length} รายการ)
                      </td>
                      <td className={num}>{fmtMoney(rows.reduce((s, l) => s + Number(l.amount), 0))}</td>
                    </tr>,
                  ];
                })}
                <tr className="font-bold">
                  <td className={td} colSpan={6}>
                    รวมค่าใช้จ่ายทั้ง{period}
                  </td>
                  <td className={num}>{fmtMoney(total)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </Part>
      )}

      {ledger.seeMaterials && (
        <>
          <Part no={next()} title={`ยอดวัสดุต้น${period} – ปลาย${period} (เฉพาะวัสดุที่มีการเคลื่อนไหว)`} note="ยกมา + รับเข้า − จ่ายออก + รับคืน ± ปรับยอด = คงเหลือ">
            {ledger.materials.length === 0 ? (
              <Empty>ไม่มีการเคลื่อนไหวของวัสดุ</Empty>
            ) : (
              <table className="print-table w-full border-collapse">
                <thead>
                  <tr>
                    <th className={th}>วัสดุ</th>
                    <th className={th}>หน่วย</th>
                    {["ยกมา", "รับเข้า", "จ่ายออก", "รับคืน", "ปรับยอด", "คงเหลือ"].map((h) => (
                      <th key={h} className={`${th} text-right`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ledger.materials.map((m) => (
                    <tr key={m.material} className="break-inside-avoid">
                      <td className={td}>{m.material}</td>
                      <td className={td}>{m.unit}</td>
                      <td className={num}>{fmtNumber(m.opening)}</td>
                      <td className={num}>{m.receipt ? fmtNumber(m.receipt) : "-"}</td>
                      <td className={num}>{m.issue ? fmtNumber(m.issue) : "-"}</td>
                      <td className={num}>{m.ret ? fmtNumber(m.ret) : "-"}</td>
                      <td className={num}>{m.adjust ? signed(m.adjust) : "-"}</td>
                      <td className={`${num} font-bold`}>{fmtNumber(m.closing)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Part>

          <Part no={next()} title="ความเคลื่อนไหววัสดุทุกรายการ (มาจากไหน – ไปไหน)">
            {ledger.movements.length === 0 ? (
              <Empty>ไม่มีการรับ-จ่ายวัสดุ</Empty>
            ) : (
              <table className="print-table w-full border-collapse">
                <thead>
                  <tr>
                    <th className={th}>วันเวลา</th>
                    <th className={th}>ประเภท</th>
                    <th className={th}>วัสดุ</th>
                    <th className={`${th} text-right`}>ก่อน</th>
                    <th className={`${th} text-right`}>เปลี่ยน</th>
                    <th className={`${th} text-right`}>หลัง</th>
                    <th className={th}>เอกสาร</th>
                    <th className={th}>มาจาก / ไปที่</th>
                    <th className={th}>ผู้บันทึก</th>
                    {money && <th className={`${th} text-right`}>มูลค่า</th>}
                  </tr>
                </thead>
                <tbody>
                  {ledger.movements.map((m) => (
                    <tr key={m.id} className="break-inside-avoid">
                      <td className={`${td} whitespace-nowrap`}>{short(m.at)}</td>
                      <td className={`${td} whitespace-nowrap`}>{m.type}</td>
                      <td className={td}>
                        {m.material} <span className="text-gray-500">({m.unit})</span>
                      </td>
                      <td className={num}>{fmtNumber(m.before)}</td>
                      <td className={`${num} font-bold`}>{signed(m.change)}</td>
                      <td className={num}>{fmtNumber(m.after)}</td>
                      <td className={`${td} whitespace-nowrap font-mono`}>
                        {m.ref}
                        <Mark on={m.backdated} />
                      </td>
                      <td className={td}>{m.party}</td>
                      <td className={td}>{m.by}</td>
                      {money && <td className={num}>{m.value ? fmtMoney(m.value) : "-"}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Part>
        </>
      )}

      {ledger.seeAll && (
        <Part no={next()} title={`ใบเบิกของ${period} (${ledger.requisitions.length} ใบ)`} note="วัสดุแสดงเป็น จ่ายแล้ว/อนุมัติ (หรือที่ขอ)">
          {ledger.requisitions.length === 0 ? (
            <Empty>ไม่มีใบเบิก</Empty>
          ) : (
            <table className="print-table w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>เลขที่</th>
                  <th className={th}>วันที่ขอ</th>
                  <th className={th}>ผู้ขอ</th>
                  <th className={th}>งาน / วัตถุประสงค์</th>
                  <th className={th}>วัสดุ</th>
                  <th className={th}>อุปกรณ์</th>
                  <th className={th}>สถานะ</th>
                </tr>
              </thead>
              <tbody>
                {ledger.requisitions.map((r) => (
                  <tr key={r.id} className="break-inside-avoid">
                    <td className={`${td} whitespace-nowrap font-mono`}>
                      {r.docNo}
                      <Mark on={r.backdated} />
                    </td>
                    <td className={`${td} whitespace-nowrap`}>{short(r.at)}</td>
                    <td className={td}>{r.requester}</td>
                    <td className={td}>
                      {r.job && <span className="font-mono">{r.job} · </span>}
                      {r.purpose}
                    </td>
                    <td className={td}>{r.items.join(", ") || "-"}</td>
                    <td className={td}>{r.equipment.join(", ") || "-"}</td>
                    <td className={td}>{REQUISITION_STATUS[r.status]?.label ?? r.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Part>
      )}

      <Part no={next()} title={`อุปกรณ์ยืมออก / รับคืนใน${period}`}>
        {ledger.loans.length === 0 ? (
          <Empty>ไม่มีการยืม-คืนอุปกรณ์</Empty>
        ) : (
          <table className="print-table w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>อุปกรณ์</th>
                <th className={th}>เอกสาร</th>
                <th className={th}>ผู้ยืม</th>
                <th className={th}>ยืมออก</th>
                <th className={th}>กำหนดคืน</th>
                <th className={th}>คืนแล้ว</th>
                <th className={th}>สภาพตอนคืน</th>
              </tr>
            </thead>
            <tbody>
              {ledger.loans.map((l) => (
                <tr key={l.id} className="break-inside-avoid">
                  <td className={td}>{l.equipment}</td>
                  <td className={`${td} font-mono`}>{l.docNo}</td>
                  <td className={td}>{l.borrower}</td>
                  <td className={`${td} whitespace-nowrap`}>{short(l.loanedAt)}</td>
                  <td className={`${td} whitespace-nowrap`}>{short(l.dueAt)}</td>
                  <td className={`${td} whitespace-nowrap`}>{l.returnedAt ? short(l.returnedAt) : <b>ยังไม่คืน</b>}</td>
                  <td className={td}>{l.condition ? (CONDITION[l.condition]?.label ?? l.condition) : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Part>

      <Part no={next()} title={`งานซ่อมที่แจ้งหรือปิดใน${period}`}>
        {ledger.maintenance.length === 0 ? (
          <Empty>ไม่มีงานซ่อม</Empty>
        ) : (
          <table className="print-table w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>เลขที่</th>
                <th className={th}>อุปกรณ์</th>
                <th className={th}>อาการ</th>
                <th className={th}>แจ้ง</th>
                <th className={th}>ปิดงาน</th>
                <th className={th}>สถานะ</th>
                {money && <th className={`${th} text-right`}>ค่าซ่อม</th>}
              </tr>
            </thead>
            <tbody>
              {ledger.maintenance.map((m) => (
                <tr key={m.id} className="break-inside-avoid">
                  <td className={`${td} whitespace-nowrap font-mono`}>
                    {m.docNo}
                    <Mark on={m.backdated} />
                  </td>
                  <td className={td}>{m.equipment}</td>
                  <td className={td}>{m.symptom}</td>
                  <td className={`${td} whitespace-nowrap`}>{short(m.reportedAt)}</td>
                  <td className={`${td} whitespace-nowrap`}>{short(m.completedAt)}</td>
                  <td className={td}>{MAINTENANCE_STATUS[m.status]?.label ?? m.status}</td>
                  {money && <td className={num}>{fmtMoney(m.cost)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Part>

      <Part no={next()} title={`การใช้รถใน${period}`}>
        {ledger.vehicleTrips.length === 0 ? (
          <Empty>ไม่มีการเบิกรถ</Empty>
        ) : (
          <table className="print-table w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>เลขที่</th>
                <th className={th}>รถ</th>
                <th className={th}>คนขับ</th>
                <th className={th}>วัตถุประสงค์</th>
                <th className={th}>ออก</th>
                <th className={th}>คืน</th>
                <th className={`${th} text-right`}>กม.</th>
                <th className={`${th} text-right`}>ลิตร</th>
                {money && <th className={`${th} text-right`}>ค่าน้ำมัน</th>}
                {money && <th className={`${th} text-right`}>เงินสำรอง</th>}
              </tr>
            </thead>
            <tbody>
              {ledger.vehicleTrips.map((t) => (
                <tr key={t.id} className="break-inside-avoid">
                  <td className={`${td} whitespace-nowrap font-mono`}>
                    {t.docNo}
                    <Mark on={t.backdated} />
                  </td>
                  <td className={`${td} whitespace-nowrap`}>{t.plateNo}</td>
                  <td className={td}>{t.driver}</td>
                  <td className={td}>{t.purpose}</td>
                  <td className={`${td} whitespace-nowrap`}>{short(t.departAt)}</td>
                  <td className={`${td} whitespace-nowrap`}>{t.returnedAt ? short(t.returnedAt) : <b>ยังไม่คืน</b>}</td>
                  <td className={num}>{t.km != null ? fmtNumber(t.km) : "-"}</td>
                  <td className={num}>{t.litres ? fmtNumber(t.litres, 1) : "-"}</td>
                  {money && <td className={num}>{t.fuel ? fmtMoney(t.fuel) : "-"}</td>}
                  {money && <td className={num}>{t.advance ? fmtMoney(t.advance) : "-"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Part>

      {ledger.purchaseOrders.length > 0 && (
        <Part no={next()} title={`ใบสั่งซื้อที่ออกใน${period}`} note="ค่าใช้จ่ายจัดซื้อนับเมื่อรับสินค้า (อยู่ในตารางค่าใช้จ่าย) ไม่ใช่วันที่สั่งซื้อ">
          <table className="print-table w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>เลขที่</th>
                <th className={th}>วันที่สั่ง</th>
                <th className={th}>ผู้จำหน่าย</th>
                <th className={`${th} text-right`}>รายการ</th>
                <th className={th}>สถานะ</th>
                {money && <th className={`${th} text-right`}>ยอดรวม</th>}
              </tr>
            </thead>
            <tbody>
              {ledger.purchaseOrders.map((p) => (
                <tr key={p.id} className="break-inside-avoid">
                  <td className={`${td} font-mono`}>{p.docNo}</td>
                  <td className={td}>{fmtDate(p.at)}</td>
                  <td className={td}>{p.supplier}</td>
                  <td className={num}>{fmtNumber(p.items)}</td>
                  <td className={td}>{PO_STATUS[p.status]?.label ?? p.status}</td>
                  {money && <td className={num}>{fmtMoney(p.total)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </Part>
      )}
    </div>
  );
}
