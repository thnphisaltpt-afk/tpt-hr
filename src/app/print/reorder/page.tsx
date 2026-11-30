import type { Metadata } from "next";
import { PrintDocument } from "@/components/print-document";
import { PT } from "@/components/print-parts";
import { requireActor } from "@/lib/auth/current";
import { fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { reorderSuggestions, VAT_RATE } from "@/services/reorder";

export const metadata: Metadata = { title: "พิมพ์แบบแจ้งรายการของหมด" };

const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * แบบแจ้งรายการของหมด: every material at or below its minimum with the suggested quantity and last price, in the
 * same columns as the company's paper/Excel form, for approval before ordering.
 */
export default async function PrintReorderPage() {
  const actor = await requireActor("po:read");
  const lines = (await reorderSuggestions()).filter((l) => l.suggested > 0);
  const rows = lines.map((l) => {
    const total = r2(l.suggested * l.unitPrice);
    return { ...l, total, withVat: r2(total * (1 + VAT_RATE)) };
  });
  const sum = rows.reduce((s, r) => s + r.total, 0);
  const sumVat = rows.reduce((s, r) => s + r.withVat, 0);
  return (
    <PrintDocument
      title="แบบแจ้งรายการของหมด"
      subtitle={`วัสดุสิ้นเปลือง · วันที่ ${fmtDay(new Date())} · ${rows.length} รายการ`}
      preparedBy={actor.fullName}
      backHref="/purchase-orders/reorder"
      signatures={["ผู้แจ้ง (เจ้าหน้าที่คลัง)", "ผู้ตรวจสอบ", "ผู้อนุมัติสั่งซื้อ"]}
    >
      <table className={PT.table}>
        <thead>
          <tr>
            <th className={`${PT.th} w-8 text-center`}>ลำดับ</th>
            <th className={`${PT.th} text-left`}>
              ชื่อวัสดุ-อุปกรณ์<span className={PT.sub}>รหัส</span>
            </th>
            <th className={`${PT.th} w-[15mm] text-right`}>คงเหลือ</th>
            <th className={`${PT.th} w-[15mm] text-right`}>สั่งซื้อ</th>
            <th className={`${PT.th} w-[12mm] text-center`}>หน่วย</th>
            <th className={`${PT.th} w-[19mm] text-right`}>
              ราคา/หน่วย<span className={PT.sub}>ไม่รวม VAT</span>
            </th>
            <th className={`${PT.th} w-[21mm] text-right`}>ราคารวม</th>
            <th className={`${PT.th} w-[21mm] text-right`}>รวม VAT 7%</th>
            <th className={`${PT.th} w-[34mm] text-left`}>
              ร้าน<span className={PT.sub}>หมายเหตุ</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={9} className={`${PT.td} py-4 text-center`}>
                ไม่มีวัสดุที่ต้องสั่งเพิ่ม
              </td>
            </tr>
          )}
          {rows.map((r, i) => (
            <tr key={r.materialId} className="break-inside-avoid">
              <td className={`${PT.td} text-center`}>{i + 1}</td>
              <td className={PT.td}>
                {r.name}
                <span className={`${PT.sub} font-mono`}>{r.code}</span>
              </td>
              <td className={PT.num}>{fmtNumber(r.onHand)}</td>
              <td className={`${PT.num} font-bold`}>{fmtNumber(r.suggested)}</td>
              <td className={`${PT.td} text-center`}>{r.unit}</td>
              <td className={PT.num}>{fmtMoney(r.unitPrice)}</td>
              <td className={PT.num}>{fmtMoney(r.total)}</td>
              <td className={PT.num}>{fmtMoney(r.withVat)}</td>
              <td className={PT.td}>
                {r.supplierName ?? "-"}
                <span className={PT.sub}>
                  {[
                    r.outOfStock ? "หมดแล้ว" : `ขั้นต่ำ ${fmtNumber(r.min)}`,
                    r.onOrder > 0 ? `สั่งไว้แล้ว ${fmtNumber(r.onOrder)} (${r.onOrderDocs.join(", ")})` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="break-inside-avoid">
            <td colSpan={6} className={`${PT.foot} text-right`}>
              รวมทั้งสิ้น
            </td>
            <td className={`${PT.foot} text-right tabular-nums`}>{fmtMoney(sum)}</td>
            <td className={`${PT.foot} text-right tabular-nums`}>{fmtMoney(sumVat)}</td>
            <td className={PT.foot} />
          </tr>
        </tfoot>
      </table>
      <p className="mt-2 text-[10.5px] leading-snug text-gray-700">
        จำนวนที่สั่งซื้อ = จำนวนที่แนะนำ (เติมให้ถึง 2 เท่าของขั้นต่ำ หักของที่สั่งไว้แล้วแต่ยังไม่ได้รับ)
        · ราคา = ราคาซื้อครั้งล่าสุด หรือราคาในทะเบียนวัสดุ · แก้จำนวนและราคาจริงได้ในหน้า
        “สั่งซื้อจากรายการวัสดุใกล้หมด”
      </p>
    </PrintDocument>
  );
}
