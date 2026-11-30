import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { assertCan, type Actor } from "@/lib/authz";
import { inTransaction, prisma } from "@/lib/db";
import { invalid, notFound } from "@/lib/errors";
import { accumulated, bookValue, chargeInMonth, depStatus, elapsedMonths, endOfMonth, monthlyCharge, planEnd, totalMonths, type DepInput, type DepStatus } from "@/lib/vehicle-depreciation";

const optionalDate = z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.date({ errorMap: () => ({ message: "วันที่ไม่ถูกต้อง" }) }).nullable());

export const depreciationSchema = z.object({
  purchasePrice: z.coerce.number({ invalid_type_error: "กรุณาระบุราคาทุน" }).positive("ราคาทุนต้องมากกว่า 0").max(999_999_999_999),
  inServiceAt: z.coerce.date({ errorMap: () => ({ message: "กรุณาระบุวันที่เริ่มใช้งาน" }) }),
  usefulLifeYears: z.coerce.number({ invalid_type_error: "กรุณาระบุอายุการใช้งาน" }).int("อายุการใช้งานต้องเป็นจำนวนเต็มปี").min(1, "อายุการใช้งานต้องอย่างน้อย 1 ปี").max(50),
  salvageValue: z.coerce.number({ invalid_type_error: "กรุณาระบุมูลค่าซาก" }).min(0, "มูลค่าซากต้องไม่ติดลบ"),
  disposedAt: optionalDate,
});

export async function updateDepreciation(actor: Actor, id: string, input: unknown) {
  assertCan(actor, "vehicle:manage", "แก้ไขข้อมูลค่าเสื่อมรถ");
  const d = depreciationSchema.parse(input);
  if (d.salvageValue >= d.purchasePrice) throw invalid("มูลค่าซากต้องน้อยกว่าราคาทุน");
  if (d.disposedAt && d.disposedAt < d.inServiceAt) throw invalid("วันที่ขายหรือเลิกใช้ต้องไม่ก่อนวันที่เริ่มใช้งาน");
  return inTransaction(async (tx) => {
    const before = await tx.vehicle.findUnique({ where: { id } });
    if (!before) throw notFound("รถยนต์");
    const after = await tx.vehicle.update({ where: { id }, data: { ...d, updatedById: actor.id } });
    const pick = (v: typeof before) => ({ purchasePrice: v.purchasePrice, inServiceAt: v.inServiceAt, usefulLifeYears: v.usefulLifeYears, salvageValue: v.salvageValue, disposedAt: v.disposedAt });
    await writeAudit(tx, actor, { action: "UPDATE", module: "vehicle", refId: id, refDocNo: after.plateNo, oldValue: pick(before), newValue: pick(after), note: "ข้อมูลค่าเสื่อมรถ" });
    return { id: after.id };
  });
}

type VehicleFields = { purchasePrice: unknown; inServiceAt: Date | null; usefulLifeYears: number | null; salvageValue: unknown; disposedAt: Date | null };

export function depInput(v: VehicleFields): DepInput | null {
  if (v.purchasePrice == null || v.inServiceAt == null || v.usefulLifeYears == null || v.salvageValue == null) return null;
  return { cost: Number(v.purchasePrice), salvage: Number(v.salvageValue), years: v.usefulLifeYears, start: v.inServiceAt, disposedAt: v.disposedAt };
}

export interface DepreciationRow {
  id: string;
  plateNo: string;
  brand: string | null;
  model: string | null;
  photoId: string | null;
  status: DepStatus;
  input: DepInput | null;
  monthlyPlan: number;
  charge: number;
  accumulated: number;
  book: number;
  elapsed: number;
  months: number;
  end: Date | null;
}

/** Every vehicle as of the end of one month, plus totals, 12-month trend and counts. Deactivated cars with no data are left out. */
export async function depreciationOverview({ year, month, q, status }: { year: number; month: number; q?: string; status?: string }) {
  const asOf = endOfMonth(year, month);
  const vehicles = await prisma.vehicle.findMany({ where: { OR: [{ isActive: true }, { purchasePrice: { not: null } }] }, orderBy: { plateNo: "asc" } });
  const photos = await prisma.attachment.findMany({ where: { module: "vehicle", kind: "image", refId: { in: vehicles.map((v) => v.id) } }, orderBy: { createdAt: "asc" }, select: { id: true, refId: true } });
  const cover = new Map<string, string>();
  for (const p of photos) if (p.refId && !cover.has(p.refId)) cover.set(p.refId, p.id);

  const all: DepreciationRow[] = vehicles.map((v) => {
    const input = depInput(v);
    return {
      id: v.id,
      plateNo: v.plateNo,
      brand: v.brand,
      model: v.model,
      photoId: cover.get(v.id) ?? null,
      status: depStatus(input, asOf),
      input,
      monthlyPlan: input ? monthlyCharge(input) : 0,
      charge: input ? chargeInMonth(input, year, month) : 0,
      accumulated: input ? accumulated(input, asOf) : 0,
      book: input ? bookValue(input, asOf) : 0,
      elapsed: input ? elapsedMonths(input, asOf) : 0,
      months: input ? totalMonths(input) : 0,
      end: input ? planEnd(input) : null,
    };
  });

  // On the books at this month end: cars in service and not yet sold. A month's charge still counts for a car sold that month.
  const booked = all.filter((r) => r.status === "ACTIVE" || r.status === "FULLY_DEPRECIATED");
  const sum = (ns: number[]) => Math.round(ns.reduce((a, b) => a + b, 0) * 100) / 100;
  const inputs = all.flatMap((r) => (r.input ? [r.input] : []));
  const trend = Array.from({ length: 12 }, (_, i) => {
    const at = new Date(Date.UTC(year, month - 12 + i, 1));
    const y = at.getUTCFullYear(), m = at.getUTCMonth() + 1;
    return { year: y, month: m, value: sum(inputs.map((d) => chargeInMonth(d, y, m))) };
  });
  const ytd = sum(inputs.map((d) => accumulated(d, asOf) - accumulated(d, endOfMonth(year, 0))));
  const counts: Record<DepStatus, number> = { ACTIVE: 0, FULLY_DEPRECIATED: 0, INCOMPLETE: 0, DISPOSED: 0, NOT_STARTED: 0 };
  for (const r of all) counts[r.status]++;

  const needle = q?.trim().toLowerCase();
  const rows = all.filter((r) => (!status || r.status === status) && (!needle || `${r.plateNo} ${r.brand ?? ""} ${r.model ?? ""}`.toLowerCase().includes(needle)));
  return {
    asOf,
    rows,
    all,
    counts,
    trend,
    ytd,
    total: {
      cost: sum(booked.map((r) => r.input!.cost)),
      charge: sum(all.map((r) => r.charge)),
      accumulated: sum(booked.map((r) => r.accumulated)),
      book: sum(booked.map((r) => r.book)),
      vehicles: booked.length,
      charging: all.filter((r) => r.charge > 0).length,
    },
  };
}
