import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { fmtDay, fmtNumber } from "@/lib/format";
import { param, type SearchParams } from "@/lib/search-params";
import { STOCKTAKE_STATUS } from "@/lib/status-labels";
import { getStocktakeDetail } from "@/services/stocktake";

export const metadata: Metadata = { title: "พิมพ์ใบตรวจนับ" };

/**
 * A4 count sheet built from the stocktake's snapshot of what is in stock (system quantity at creation).
 * Rows are grouped by storage location so counters can walk the store in order.
 * `?blind=1` hides the system quantity so counters record what they see without bias.
 * Counts already recorded are printed; otherwise the "นับได้" column is left blank for handwriting.
 */
export default async function PrintStocktakePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("stocktake:read");
  const { id } = await params;
  const sp = await searchParams;
  const blind = param(sp, "blind") === "1";
  const s = await getStocktakeDetail(id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const isEq = s.kind === "EQUIPMENT";

  const locationIds = [
    ...new Set(
      s.items
        .map((i) => i.material?.locationId ?? i.equipment?.locationId)
        .filter((x): x is string => !!x),
    ),
  ];
  const locations = new Map(
    (
      await prisma.location.findMany({ where: { id: { in: locationIds } } })
    ).map((l) => [l.id, `${l.code} · ${l.name}`]),
  );
  const NONE = "ไม่ระบุจุดจัดเก็บ";
  const rows = s.items.map((i) => {
    const locId = i.material?.locationId ?? i.equipment?.locationId ?? null;
    return {
      id: i.id,
      code: i.material?.code ?? i.equipment?.code ?? "",
      name: i.material?.name ?? i.equipment?.name ?? "",
      unit: i.material?.unit.name ?? "ชิ้น",
      location: (locId && locations.get(locId)) || NONE,
      systemQty: i.systemQty,
      countedQty: i.countedQty,
      variance: i.variance,
      reason: i.varianceReason,
    };
  });
  const groups = new Map<string, typeof rows>();
  for (const r of rows.sort(
    (a, b) =>
      (a.location === NONE
        ? 1
        : b.location === NONE
          ? -1
          : a.location.localeCompare(b.location)) ||
      a.code.localeCompare(b.code),
  )) {
    groups.set(r.location, [...(groups.get(r.location) ?? []), r]);
  }
  const showSystem = !blind;
  const cols = showSystem ? 8 : 6;
  let n = 0;

  return (
    <PrintDocument
      title={`ใบตรวจนับ${isEq ? "อุปกรณ์" : "วัสดุ"}`}
      subtitle={
        <>
          เลขที่ <b className="font-mono">{s.docNo}</b> · วันที่ตรวจนับ{" "}
          {fmtDay(s.countDate)}
          <span className="block text-[11px]">
            สถานที่:{" "}
            {s.location
              ? `${s.location.code} ${s.location.name}`
              : "ทุกสถานที่"}{" "}
            · {rows.length} รายการ · สถานะ{" "}
            {STOCKTAKE_STATUS[s.status]?.label ?? s.status}
          </span>
        </>
      }
      preparedBy={actor.fullName}
      backHref={`/stocktakes/${s.id}`}
      signatures={["ผู้ตรวจนับ", "ผู้ตรวจสอบ", "ผู้อนุมัติ"]}
    >
      <p className="no-print mb-3 text-[12px]">
        {blind ? (
          <Link
            href={`/print/stocktakes/${s.id}`}
            className="text-blue-700 underline"
          >
            แสดงยอดในระบบ
          </Link>
        ) : (
          <Link
            href={`/print/stocktakes/${s.id}?blind=1`}
            className="text-blue-700 underline"
          >
            ซ่อนยอดในระบบ (นับแบบไม่เห็นยอด)
          </Link>
        )}
      </p>
      <p className="mb-2 text-[11px]">
        {showSystem ? "ยอดในระบบ ณ เวลาที่สร้างใบตรวจนับ · " : ""}
        {isEq
          ? "ช่อง “นับได้” ใส่ 1 = พบ, 0 = ไม่พบ"
          : "กรอกจำนวนที่นับได้จริง หากมีผลต่างให้ระบุสาเหตุในช่องหมายเหตุ"}
      </p>
      {rows.length === 0 ? (
        <p className="border border-black p-4 text-center">
          ไม่มีรายการในใบตรวจนับนี้
        </p>
      ) : (
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="[&>th]:border [&>th]:border-black [&>th]:px-1.5 [&>th]:py-1 [&>th]:font-semibold">
              <th className="w-8">ที่</th>
              <th className="w-28 text-left">รหัส</th>
              <th className="text-left">รายการ</th>
              <th className="w-12">หน่วย</th>
              {showSystem && <th className="w-16 text-right">ยอดในระบบ</th>}
              <th className="w-16">นับได้</th>
              {showSystem && <th className="w-14 text-right">ผลต่าง</th>}
              <th className="w-36 text-left">หมายเหตุ / สาเหตุ</th>
            </tr>
          </thead>
          <tbody>
            {[...groups].map(([loc, items]) => (
              <GroupRows key={loc} loc={loc} cols={cols}>
                {items.map((r) => (
                  <tr
                    key={r.id}
                    className="break-inside-avoid [&>td]:border [&>td]:border-black [&>td]:px-1.5 [&>td]:py-1.5"
                  >
                    <td className="text-center">{++n}</td>
                    <td className="font-mono">{r.code}</td>
                    <td>{r.name}</td>
                    <td className="text-center">{r.unit}</td>
                    {showSystem && (
                      <td className="text-right tabular-nums">
                        {fmtNumber(r.systemQty)}
                      </td>
                    )}
                    <td className="text-right tabular-nums">
                      {r.countedQty !== null ? fmtNumber(r.countedQty) : ""}
                    </td>
                    {showSystem && (
                      <td className="text-right tabular-nums">
                        {r.variance && !r.variance.isZero()
                          ? fmtNumber(r.variance)
                          : ""}
                      </td>
                    )}
                    <td>{r.reason ?? ""}</td>
                  </tr>
                ))}
              </GroupRows>
            ))}
          </tbody>
        </table>
      )}
      {s.note && <p className="mt-3 text-[11px]">หมายเหตุ: {s.note}</p>}
    </PrintDocument>
  );
}

function GroupRows({
  loc,
  cols,
  children,
}: {
  loc: string;
  cols: number;
  children: React.ReactNode;
}) {
  return (
    <>
      <tr className="break-after-avoid">
        <td
          colSpan={cols}
          className="border border-black bg-gray-100 px-1.5 py-1 font-semibold print:bg-gray-100"
        >
          จุดจัดเก็บ: {loc}
        </td>
      </tr>
      {children}
    </>
  );
}
