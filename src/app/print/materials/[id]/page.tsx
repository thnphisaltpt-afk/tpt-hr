import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import { PT } from "@/components/print-parts";
import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { dateRange } from "@/lib/api";
import { requireActor } from "@/lib/auth/current";
import { backdatedAt } from "@/lib/backdated";
import { prisma } from "@/lib/db";
import { D, ZERO } from "@/lib/decimal";
import {
  fmtDateTime,
  fmtDay,
  fmtMoney,
  fmtMonth,
  fmtNumber,
} from "@/lib/format";
import { param, toQuery, type SearchParams } from "@/lib/search-params";
import { STOCK_TX_TYPE } from "@/lib/status-labels";

export const metadata: Metadata = { title: "พิมพ์บัตรคุมวัสดุ" };

/**
 * Stock card (บัตรคุมวัสดุ) of one material for a period: the balance brought forward, every movement in the order it
 * happened with a running balance, and the closing balance. The balance brought forward is worked back from the
 * quantity on hand, so it also holds for stock that was keyed in as an opening balance without a movement.
 * The running balance is recomputed here from the dates the movements happened, so entries keyed in later
 * (marked "ย้อนหลัง") land in their right place.
 */
export default async function PrintStockCardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("material:read");
  const { id } = await params;
  const sp = await searchParams;
  const material = await prisma.material.findUnique({
    where: { id },
    include: { category: true, unit: true },
  });
  if (!material) notFound();
  const money = true; // unit prices are shown on the material page to everyone who can see it

  const range = dateRange(toQuery(sp));
  const [txs, after, location] = await Promise.all([
    prisma.stockTransaction.findMany({
      where: { materialId: id, ...(range ? { occurredAt: range } : {}) },
      orderBy: [{ occurredAt: "asc" }, { txNo: "asc" }],
      take: 5000,
    }),
    // Every movement from the start of the period on: on hand minus these = balance brought forward.
    prisma.stockTransaction.aggregate({
      where: {
        materialId: id,
        ...(range ? { occurredAt: { gte: range.gte } } : {}),
      },
      _sum: { qtyChange: true },
    }),
    material.locationId
      ? prisma.location.findUnique({ where: { id: material.locationId } })
      : null,
  ]);
  const opening = D(material.quantityOnHand).minus(after._sum.qtyChange ?? 0);

  // Who the stock came from or went to, per source document.
  const ids = (m: string) => [
    ...new Set(txs.filter((t) => t.refModule === m).map((t) => t.refId)),
  ];
  const [reqs, receipts, returns, repairs] = await Promise.all([
    prisma.requisition.findMany({
      where: { id: { in: ids("requisition") } },
      select: { id: true, requesterId: true, purpose: true },
    }),
    prisma.goodsReceipt.findMany({
      where: { id: { in: ids("goods_receipt") } },
      select: {
        id: true,
        purchaseOrder: {
          select: { docNo: true, supplier: { select: { name: true } } },
        },
      },
    }),
    prisma.materialReturn.findMany({
      where: { id: { in: ids("material_return") } },
      select: { id: true, returnerId: true },
    }),
    prisma.maintenanceOrder.findMany({
      where: { id: { in: ids("maintenance") } },
      select: { id: true, technicianId: true, reporterId: true },
    }),
  ]);
  const userIds = [
    ...txs.map((t) => t.performedById),
    ...reqs.map((r) => r.requesterId),
    ...returns.map((r) => r.returnerId),
    ...repairs.flatMap((r) => [r.technicianId, r.reporterId]),
  ];
  const users = new Map(
    (
      await prisma.user.findMany({
        where: {
          id: { in: [...new Set(userIds.filter((x): x is string => !!x))] },
        },
        select: { id: true, fullName: true },
      })
    ).map((u) => [u.id, u.fullName]),
  );
  const name = (u: string | null | undefined) =>
    u ? (users.get(u) ?? null) : null;
  const party = new Map<string, string>();
  for (const r of reqs)
    party.set(
      r.id,
      [name(r.requesterId), r.purpose].filter(Boolean).join(" · "),
    );
  for (const r of receipts)
    party.set(
      r.id,
      [r.purchaseOrder.supplier.name, `PO ${r.purchaseOrder.docNo}`].join(
        " · ",
      ),
    );
  for (const r of returns)
    party.set(r.id, `คืนโดย ${name(r.returnerId) ?? "-"}`);
  for (const r of repairs)
    party.set(
      r.id,
      `งานซ่อม · ${name(r.technicianId) ?? name(r.reporterId) ?? "-"}`,
    );

  let bal = opening;
  let inQty = ZERO;
  let outQty = ZERO;
  let inVal = ZERO;
  let outVal = ZERO;
  const rows = txs.map((t) => {
    bal = bal.plus(t.qtyChange);
    const cost = t.unitCost ?? material.unitPrice;
    const value = D(t.qtyChange).abs().times(cost).toDecimalPlaces(2);
    if (t.qtyChange.isNegative()) {
      outQty = outQty.plus(t.qtyChange.abs());
      outVal = outVal.plus(value);
    } else {
      inQty = inQty.plus(t.qtyChange);
      inVal = inVal.plus(value);
    }
    return {
      t,
      bal,
      cost,
      value,
      backdated: backdatedAt(t.occurredAt, t.createdAt),
    };
  });
  const closing = bal;

  const year = Number(param(sp, "year"));
  const month = Number(param(sp, "month"));
  const from = param(sp, "from");
  const to = param(sp, "to");
  const period =
    year && month
      ? fmtMonth(year, month)
      : from || to
        ? `${from ? fmtDay(new Date(`${from}T00:00:00+07:00`)) : "เริ่มต้น"} – ${to ? fmtDay(new Date(`${to}T00:00:00+07:00`)) : "ปัจจุบัน"}`
        : "ทุกช่วงเวลา";
  const unit = material.unit.name;
  const back = `/materials/${id}${year && month ? `?year=${year}&month=${month}` : ""}`;

  return (
    <PrintDocument
      title="บัตรคุมวัสดุ (Stock Card)"
      subtitle={
        <>
          <b className="font-mono">{material.code}</b> {material.name} · ช่วงเวลา{" "}
          {period}
          <span className="block text-[11px]">
            ประเภท {material.category.name} · หน่วย {unit} · จุดจัดเก็บ{" "}
            {location ? `${location.code} ${location.name}` : "-"} · ขั้นต่ำ{" "}
            {fmtNumber(material.minQuantity)} {unit}
            {money && (
              <> · ราคาต่อหน่วยปัจจุบัน {fmtMoney(material.unitPrice)} บาท</>
            )}
          </span>
        </>
      }
      preparedBy={actor.fullName}
      backHref={back}
      signatures={["ผู้จัดทำ (เจ้าหน้าที่คลัง)", "ผู้ตรวจสอบ", "ผู้อนุมัติ"]}
    >
      <table className={`${PT.table} mb-4 text-[12px]`}>
        <thead>
          <tr>
            <th className={`${PT.th} text-center`}>ยอดยกมา</th>
            <th className={`${PT.th} text-center`}>รับเข้า</th>
            <th className={`${PT.th} text-center`}>จ่ายออก</th>
            <th className={`${PT.th} text-center`}>คงเหลือปลายงวด</th>
            <th className={`${PT.th} text-center`}>จำนวนรายการ</th>
          </tr>
        </thead>
        <tbody>
          <tr className="text-center tabular-nums">
            <td className={`${PT.td} py-2 text-center`}>
              {fmtNumber(opening)} {unit}
            </td>
            <td className={`${PT.td} py-2 text-center`}>
              +{fmtNumber(inQty)} {unit}
              {money && <span className={PT.sub}>{fmtMoney(inVal)} บาท</span>}
            </td>
            <td className={`${PT.td} py-2 text-center`}>
              −{fmtNumber(outQty)} {unit}
              {money && <span className={PT.sub}>{fmtMoney(outVal)} บาท</span>}
            </td>
            <td className={`${PT.td} py-2 text-center text-[13px] font-bold`}>
              {fmtNumber(closing)} {unit}
              {money && <span className={`${PT.sub} font-normal`}>≈ {fmtMoney(closing.times(material.unitPrice).toDecimalPlaces(2))} บาท</span>}
            </td>
            <td className={`${PT.td} py-2 text-center`}>{fmtNumber(rows.length)}</td>
          </tr>
        </tbody>
      </table>

      <table className={PT.table}>
        <thead>
          <tr>
            <th className={`${PT.th} w-7 text-center`}>ที่</th>
            <th className={`${PT.th} w-[29mm] text-left`}>
              วันที่และเวลา<span className={PT.sub}>เอกสารอ้างอิง</span>
            </th>
            <th className={`${PT.th} text-left`}>
              ประเภท · รับจาก / จ่ายให้<span className={PT.sub}>หมายเหตุ</span>
            </th>
            <th className={`${PT.th} w-[15mm] text-right`}>รับเข้า</th>
            <th className={`${PT.th} w-[15mm] text-right`}>จ่ายออก</th>
            <th className={`${PT.th} w-[16mm] text-right`}>คงเหลือ</th>
            {money && <th className={`${PT.th} w-[17mm] text-right`}>ราคา/หน่วย</th>}
            {money && <th className={`${PT.th} w-[20mm] text-right`}>มูลค่า</th>}
            <th className={`${PT.th} w-[24mm] text-left`}>ผู้บันทึก</th>
          </tr>
        </thead>
        <tbody>
          <tr className="break-inside-avoid font-semibold">
            <td className={`${PT.foot} font-semibold`} />
            <td className={`${PT.foot} font-semibold`}>{range && range.gte.getTime() > 0 ? fmtDay(range.gte) : "-"}</td>
            <td className={`${PT.foot} font-semibold`}>ยอดยกมา</td>
            <td className={PT.foot} />
            <td className={PT.foot} />
            <td className={`${PT.foot} text-right tabular-nums`}>{fmtNumber(opening)}</td>
            {money && <td className={PT.foot} />}
            {money && <td className={PT.foot} />}
            <td className={PT.foot} />
          </tr>
          {rows.length === 0 && (
            <tr>
              <td colSpan={money ? 9 : 7} className={`${PT.td} py-3 text-center`}>
                ไม่มีการเคลื่อนไหวในช่วงเวลานี้
              </td>
            </tr>
          )}
          {rows.map(({ t, bal: b, cost, value, backdated }, i) => {
            const out = t.qtyChange.isNegative();
            return (
              <tr key={t.id} className="break-inside-avoid">
                <td className={`${PT.td} text-center`}>{i + 1}</td>
                <td className={`${PT.td} whitespace-nowrap`}>
                  {fmtDateTime(t.occurredAt)}
                  {backdated && <BackdatedBadge className="ml-1 px-1 py-0 text-[8.5px]" />}
                  <span className={`${PT.sub} font-mono`}>{t.refDocNo}</span>
                </td>
                <td className={PT.td}>
                  <b className="font-semibold">{STOCK_TX_TYPE[t.type]?.label ?? t.type}</b> · {party.get(t.refId) ?? "-"}
                  {t.note && <span className={PT.sub}>{t.note}</span>}
                </td>
                <td className={PT.num}>{out ? "" : fmtNumber(t.qtyChange)}</td>
                <td className={PT.num}>{out ? fmtNumber(t.qtyChange.abs()) : ""}</td>
                <td className={`${PT.num} font-bold`}>{fmtNumber(b)}</td>
                {money && <td className={PT.num}>{fmtMoney(cost)}</td>}
                {money && <td className={PT.num}>{fmtMoney(value)}</td>}
                <td className={PT.td}>{name(t.performedById) ?? "-"}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="break-inside-avoid">
            <td className={PT.foot} />
            <td colSpan={2} className={PT.foot}>
              รวมช่วงเวลานี้ / คงเหลือปลายงวด
            </td>
            <td className={`${PT.foot} text-right tabular-nums`}>{fmtNumber(inQty)}</td>
            <td className={`${PT.foot} text-right tabular-nums`}>{fmtNumber(outQty)}</td>
            <td className={`${PT.foot} text-right tabular-nums`}>{fmtNumber(closing)}</td>
            {money && <td className={PT.foot} />}
            {money && <td className={PT.foot} />}
            <td className={PT.foot} />
          </tr>
        </tfoot>
      </table>
      <p className="mt-2 text-[10.5px] leading-snug text-gray-700">
        เรียงตามวันเวลาที่เกิดขึ้นจริง ยอดคงเหลือคำนวณต่อเนื่องจากยอดยกมา · ป้ายสีเหลือง
        “ย้อนหลัง” = รายการที่บันทึกเข้าระบบภายหลังวันที่เกิดขึ้นจริง
        {money && " · มูลค่าใช้ราคาต่อหน่วย ณ วันที่เคลื่อนไหว (ถ้าไม่มีใช้ราคาปัจจุบัน)"}
      </p>
    </PrintDocument>
  );
}
