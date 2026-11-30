import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { assertCan, type Actor } from "@/lib/authz";
import { inTransaction, prisma } from "@/lib/db";
import { qty } from "@/lib/decimal";
import { invalid, notFound } from "@/lib/errors";
import type { Pack } from "@/lib/pack";

export const packUnitsSchema = z.object({
  packs: z
    .array(
      z.object({
        name: z.string().trim().min(1, "กรุณาระบุชื่อหน่วยบรรจุ").max(30, "ชื่อหน่วยยาวเกิน 30 ตัวอักษร"),
        factor: z.coerce.number({ invalid_type_error: "กรุณาระบุจำนวนต่อหน่วยบรรจุ" }).positive("จำนวนต่อหน่วยบรรจุต้องมากกว่า 0").max(1_000_000),
      }),
    )
    .max(10, "ตั้งได้ไม่เกิน 10 หน่วยบรรจุ"),
});

/** Pack units of many materials, keyed by material id (for forms and lists). */
export async function packsOf(materialIds: string[]): Promise<Map<string, Pack[]>> {
  const out = new Map<string, Pack[]>();
  if (!materialIds.length) return out;
  const rows = await prisma.materialPackUnit.findMany({ where: { materialId: { in: materialIds } }, orderBy: { factor: "asc" } });
  for (const r of rows) out.set(r.materialId, [...(out.get(r.materialId) ?? []), { name: r.name, factor: Number(r.factor) }]);
  return out;
}

/** Replace a material's pack units. Purchase-order lines keep the factor they were ordered with, so old orders never change. */
export async function setPackUnits(actor: Actor, materialId: string, input: z.input<typeof packUnitsSchema>) {
  assertCan(actor, "material:write");
  const { packs } = packUnitsSchema.parse(input);
  return inTransaction(async (tx) => {
    const m = await tx.material.findUnique({ where: { id: materialId }, include: { unit: true, packUnits: true } });
    if (!m) throw notFound("วัสดุ");
    const names = packs.map((p) => p.name);
    if (new Set(names).size !== names.length) throw invalid("มีชื่อหน่วยบรรจุซ้ำกัน");
    if (names.includes(m.unit.name)) throw invalid(`“${m.unit.name}” เป็นหน่วยหลักของวัสดุนี้อยู่แล้ว`);
    if (packs.some((p) => p.factor === 1)) throw invalid("หน่วยบรรจุต้องมีจำนวนมากกว่า 1 หน่วยหลัก (หรือน้อยกว่า 1 เช่น 0.5)");
    await tx.materialPackUnit.deleteMany({ where: { materialId } });
    for (const p of packs) await tx.materialPackUnit.create({ data: { materialId, name: p.name, factor: qty(p.factor) } });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: "material",
      refId: materialId,
      refDocNo: m.code,
      oldValue: { packUnits: m.packUnits.map((p) => `${p.name}=${p.factor.toString()}`) },
      newValue: { packUnits: packs.map((p) => `${p.name}=${p.factor}`) },
      note: "หน่วยบรรจุ",
    });
    return { count: packs.length };
  });
}
