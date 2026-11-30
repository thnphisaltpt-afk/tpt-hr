import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { assertCan, type Actor } from "@/lib/authz";
import { inTransaction, type Tx } from "@/lib/db";
import { money, qty } from "@/lib/decimal";
import { invalid } from "@/lib/errors";
import { addMonths } from "@/lib/equipment-pm";
import { todayDateOnly } from "@/lib/vehicle-reminders";

/**
 * Edit many records in one table (แก้ไขหลายรายการ): only the fields that are shown in the table, only the rows that
 * changed, all in one transaction with one audit entry per changed record. A field left out of a row is not touched;
 * an empty value clears it (except minimum and price, which become 0).
 */
const MAX_ROWS = 1000;
const id = z.string().min(1);
/** undefined = keep; "" or null = clear; otherwise an id. */
const ref = z.preprocess(
  (v) => (v === "" ? null : v),
  z.string().min(1).nullable().optional(),
);
const num = (label: string) =>
  z.preprocess(
    (v) => (v === "" || v === null ? 0 : v),
    z.coerce
      .number({ invalid_type_error: `${label}ต้องเป็นตัวเลข` })
      .min(0, `${label}ต้องไม่ติดลบ`)
      .max(999_999_999)
      .optional(),
  );

export const bulkMaterialsSchema = z.object({
  rows: z
    .array(
      z.object({
        id,
        minQuantity: num("ขั้นต่ำ"),
        unitPrice: num("ราคา"),
        mainSupplierId: ref,
        locationId: ref,
      }),
    )
    .min(1, "ไม่มีรายการที่แก้ไข")
    .max(MAX_ROWS, `แก้ได้ครั้งละไม่เกิน ${MAX_ROWS} รายการ`),
});

export const bulkEquipmentSchema = z.object({
  rows: z
    .array(
      z.object({
        id,
        locationId: ref,
        departmentId: ref,
        custodianId: ref,
        pmEveryMonths: z.preprocess(
          (v) => (v === "" ? null : v),
          z.coerce
            .number()
            .int("รอบบำรุงรักษาต้องเป็นจำนวนเดือนเต็ม")
            .min(1, "รอบอย่างน้อย 1 เดือน")
            .max(120, "รอบไม่เกิน 120 เดือน")
            .nullable()
            .optional(),
        ),
        nextPmAt: z.preprocess(
          (v) => (v === "" ? null : v),
          z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง")
            .nullable()
            .optional(),
        ),
      }),
    )
    .min(1, "ไม่มีรายการที่แก้ไข")
    .max(MAX_ROWS, `แก้ได้ครั้งละไม่เกิน ${MAX_ROWS} รายการ`),
});

async function assertIds(
  tx: Tx,
  table: "supplier" | "location" | "department" | "user",
  ids: (string | null | undefined)[],
  label: string,
) {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (!want.length) return;
  const found =
    table === "supplier"
      ? await tx.supplier.count({ where: { id: { in: want } } })
      : table === "location"
        ? await tx.location.count({ where: { id: { in: want } } })
        : table === "department"
          ? await tx.department.count({ where: { id: { in: want } } })
          : await tx.user.count({ where: { id: { in: want } } });
  if (found !== want.length) throw invalid(`มี${label}ที่ไม่พบในระบบ`);
}

function diff<T extends Record<string, unknown>>(before: T, patch: Partial<T>) {
  const keys = (Object.keys(patch) as (keyof T)[]).filter(
    (k) =>
      patch[k] !== undefined &&
      JSON.stringify(before[k]) !== JSON.stringify(patch[k]),
  );
  return {
    keys,
    old: Object.fromEntries(keys.map((k) => [k, before[k]])),
    new: Object.fromEntries(keys.map((k) => [k, patch[k]])),
  };
}

export async function bulkUpdateMaterials(
  actor: Actor,
  input: z.input<typeof bulkMaterialsSchema>,
) {
  assertCan(actor, "material:write");
  const { rows } = bulkMaterialsSchema.parse(input);
  if (new Set(rows.map((r) => r.id)).size !== rows.length)
    throw invalid("มีวัสดุซ้ำในรายการ");
  return inTransaction(async (tx) => {
    await assertIds(
      tx,
      "supplier",
      rows.map((r) => r.mainSupplierId),
      "ร้านค้า",
    );
    await assertIds(
      tx,
      "location",
      rows.map((r) => r.locationId),
      "จุดจัดเก็บ",
    );
    const before = new Map(
      (
        await tx.material.findMany({
          where: { id: { in: rows.map((r) => r.id) } },
        })
      ).map((m) => [m.id, m]),
    );
    if (before.size !== rows.length) throw invalid("มีวัสดุที่ไม่พบในระบบ");
    let updated = 0;
    for (const r of rows) {
      const b = before.get(r.id)!;
      const patch = {
        ...(r.minQuantity !== undefined
          ? { minQuantity: qty(r.minQuantity) }
          : {}),
        ...(r.unitPrice !== undefined ? { unitPrice: money(r.unitPrice) } : {}),
        ...(r.mainSupplierId !== undefined
          ? { mainSupplierId: r.mainSupplierId }
          : {}),
        ...(r.locationId !== undefined ? { locationId: r.locationId } : {}),
      };
      const d = diff(
        b as unknown as Record<string, unknown>,
        patch as Record<string, unknown>,
      );
      if (!d.keys.length) continue;
      await tx.material.update({
        where: { id: r.id },
        data: { ...patch, updatedById: actor.id },
      });
      await writeAudit(tx, actor, {
        action: "UPDATE",
        module: "material",
        refId: r.id,
        refDocNo: b.code,
        note: "แก้ไขหลายรายการ",
        oldValue: d.old,
        newValue: d.new,
      });
      updated++;
    }
    return { updated, unchanged: rows.length - updated };
  });
}

export async function bulkUpdateEquipment(
  actor: Actor,
  input: z.input<typeof bulkEquipmentSchema>,
) {
  assertCan(actor, "equipment:write");
  const { rows } = bulkEquipmentSchema.parse(input);
  if (new Set(rows.map((r) => r.id)).size !== rows.length)
    throw invalid("มีอุปกรณ์ซ้ำในรายการ");
  return inTransaction(async (tx) => {
    await assertIds(
      tx,
      "location",
      rows.map((r) => r.locationId),
      "จุดจัดเก็บ",
    );
    await assertIds(
      tx,
      "department",
      rows.map((r) => r.departmentId),
      "แผนก",
    );
    await assertIds(
      tx,
      "user",
      rows.map((r) => r.custodianId),
      "ผู้รับผิดชอบ",
    );
    const before = new Map(
      (
        await tx.equipment.findMany({
          where: { id: { in: rows.map((r) => r.id) } },
        })
      ).map((e) => [e.id, e]),
    );
    if (before.size !== rows.length) throw invalid("มีอุปกรณ์ที่ไม่พบในระบบ");
    let updated = 0;
    for (const r of rows) {
      const b = before.get(r.id)!;
      const every =
        r.pmEveryMonths !== undefined ? r.pmEveryMonths : b.pmEveryMonths;
      let nextPmAt =
        r.nextPmAt !== undefined
          ? r.nextPmAt
            ? new Date(`${r.nextPmAt}T00:00:00Z`)
            : null
          : undefined;
      // A new interval without a date starts counting from today, as on the equipment form.
      if (every && nextPmAt === null)
        nextPmAt = addMonths(todayDateOnly(), every);
      if (every && nextPmAt === undefined && !b.nextPmAt)
        nextPmAt = addMonths(todayDateOnly(), every);
      const patch = {
        ...(r.locationId !== undefined ? { locationId: r.locationId } : {}),
        ...(r.departmentId !== undefined
          ? { departmentId: r.departmentId }
          : {}),
        ...(r.custodianId !== undefined ? { custodianId: r.custodianId } : {}),
        ...(r.pmEveryMonths !== undefined
          ? { pmEveryMonths: r.pmEveryMonths }
          : {}),
        ...(nextPmAt !== undefined ? { nextPmAt } : {}),
      };
      const d = diff(
        b as unknown as Record<string, unknown>,
        patch as Record<string, unknown>,
      );
      if (!d.keys.length) continue;
      await tx.equipment.update({
        where: { id: r.id },
        data: { ...patch, updatedById: actor.id },
      });
      await writeAudit(tx, actor, {
        action: "UPDATE",
        module: "equipment",
        refId: r.id,
        refDocNo: b.code,
        note: "แก้ไขหลายรายการ",
        oldValue: d.old,
        newValue: d.new,
      });
      updated++;
    }
    return { updated, unchanged: rows.length - updated };
  });
}
