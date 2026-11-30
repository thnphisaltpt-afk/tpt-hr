import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { assertCan, type Actor } from "@/lib/authz";
import { inTransaction, prisma } from "@/lib/db";
import { invalid } from "@/lib/errors";
import {
  accumulated,
  bookValue,
  chargeInMonth,
  depStatus,
  endOfMonth,
  type DepInput,
  type DepStatus,
} from "@/lib/vehicle-depreciation";

/**
 * Equipment depreciation (v1.35): straight line, the same arithmetic as the vehicles (lib/vehicle-depreciation.ts).
 * Cost = purchase price; start = purchase date (or the registration date); useful life = the category's
 * "อายุการใช้งาน (ปี)"; salvage = 1 baht (kept on the books until the item is retired); a retired item stops on
 * the day it was retired. Management figures only — the tax books stay with the accounting team.
 */
export const SALVAGE = 1;

export interface EquipmentDepRow {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  category: string;
  status: DepStatus;
  /** Why the figures are missing: no price, or the category has no useful life. */
  missing?: "price" | "life";
  cost: number;
  charge: number;
  accumulated: number;
  book: number;
  start: Date;
  years: number | null;
}

export async function equipmentDepreciation({ year, month, categoryId }: { year: number; month: number; categoryId?: string }) {
  const asOf = endOfMonth(year, month);
  const [items, categories] = await Promise.all([
    prisma.equipment.findMany({
      where: categoryId ? { categoryId } : {},
      orderBy: { code: "asc" },
      include: { category: { select: { name: true, usefulLifeYears: true } } },
    }),
    prisma.equipmentCategory.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, usefulLifeYears: true, isActive: true } }),
  ]);
  const retired = items.filter((e) => e.status === "RETIRED").map((e) => e.id);
  const retiredAt = new Map(
    (retired.length
      ? await prisma.statusHistory.findMany({
          where: { module: "equipment", refId: { in: retired }, toStatus: "RETIRED" },
          orderBy: { createdAt: "asc" },
          select: { refId: true, createdAt: true },
        })
      : []
    ).map((h) => [h.refId, h.createdAt]),
  );
  const day = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

  const rows: EquipmentDepRow[] = items
    .filter((e) => e.status !== "RETIRED" || e.purchasePrice != null)
    .map((e) => {
      const cost = e.purchasePrice == null ? 0 : Number(e.purchasePrice);
      const years = e.category.usefulLifeYears;
      const start = e.purchasedAt ?? e.registeredAt;
      const off = retiredAt.get(e.id);
      const input: DepInput | null =
        cost > SALVAGE && years
          ? { cost, salvage: SALVAGE, years, start, disposedAt: e.status === "RETIRED" && off ? day(off) : null }
          : null;
      return {
        id: e.id,
        code: e.code,
        name: e.name,
        categoryId: e.categoryId,
        category: e.category.name,
        status: depStatus(input, asOf),
        missing: input ? undefined : cost > SALVAGE ? ("life" as const) : ("price" as const),
        cost,
        charge: input ? chargeInMonth(input, year, month) : 0,
        accumulated: input ? accumulated(input, asOf) : 0,
        book: input ? bookValue(input, asOf) : cost,
        start,
        years,
      };
    })
    // Not yet bought by the end of the chosen month: not on the books yet.
    .filter((r) => r.start <= asOf);

  const done = rows.filter((r) => r.status !== "INCOMPLETE");
  const sum = (k: "cost" | "charge" | "accumulated" | "book") => Math.round(done.reduce((n, r) => n + r[k], 0) * 100) / 100;
  return {
    asOf,
    rows,
    categories,
    totals: { cost: sum("cost"), charge: sum("charge"), accumulated: sum("accumulated"), book: sum("book") },
    incomplete: { price: rows.filter((r) => r.missing === "price").length, life: rows.filter((r) => r.missing === "life").length },
  };
}

export const usefulLifeSchema = z.object({
  items: z
    .array(
      z.object({
        categoryId: z.string().min(1),
        years: z.preprocess(
          (v) => (v === "" || v == null ? null : v),
          z.coerce.number().int("อายุการใช้งานต้องเป็นจำนวนเต็มปี").min(1, "อายุการใช้งานอย่างน้อย 1 ปี").max(50, "อายุการใช้งานไม่เกิน 50 ปี").nullable(),
        ),
      }),
    )
    .min(1),
});

/** Set the useful life of equipment categories (empty = not depreciated). */
export async function setUsefulLife(actor: Actor, input: z.input<typeof usefulLifeSchema>) {
  assertCan(actor, "settings:manage", "ตั้งอายุการใช้งานของประเภทอุปกรณ์");
  const { items } = usefulLifeSchema.parse(input);
  return inTransaction(async (tx) => {
    const before = new Map(
      (await tx.equipmentCategory.findMany({ where: { id: { in: items.map((i) => i.categoryId) } } })).map((c) => [c.id, c]),
    );
    if (before.size !== new Set(items.map((i) => i.categoryId)).size) throw invalid("มีประเภทอุปกรณ์ที่ไม่พบในระบบ");
    let changed = 0;
    for (const i of items) {
      const b = before.get(i.categoryId)!;
      if (b.usefulLifeYears === i.years) continue;
      await tx.equipmentCategory.update({ where: { id: b.id }, data: { usefulLifeYears: i.years } });
      await writeAudit(tx, actor, {
        action: "UPDATE",
        module: "equipment-category",
        refId: b.id,
        refDocNo: b.name,
        oldValue: { usefulLifeYears: b.usefulLifeYears },
        newValue: { usefulLifeYears: i.years },
        note: "อายุการใช้งานเพื่อคิดค่าเสื่อม",
      });
      changed++;
    }
    return { changed };
  });
}
