import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { assertCan, can, type Actor } from "@/lib/authz";
import { inTransaction, prisma } from "@/lib/db";
import { qty } from "@/lib/decimal";
import { forbidden, invalid, notFound } from "@/lib/errors";

/**
 * Requisition templates (ชุดเบิกประจำ), e.g. "ชุดงานติดตั้งไฟ" or "ชุด PPE ช่างใหม่". Anyone who can make a requisition
 * keeps their own; an approver may share one with everybody. Picking a template adds its materials to the
 * requisition being written; nothing about stock changes until the requisition is approved and issued as usual.
 */
export const templateSchema = z.object({
  name: z.string().trim().min(1, "กรุณาตั้งชื่อชุดเบิก").max(100),
  shared: z.boolean().default(false),
  items: z
    .array(
      z.object({
        materialId: z.string().min(1),
        qty: z.coerce.number().positive("จำนวนต้องมากกว่า 0").max(9_999_999),
      }),
    )
    .min(1, "ชุดเบิกต้องมีวัสดุอย่างน้อย 1 รายการ")
    .max(100, "ชุดเบิกมีได้ไม่เกิน 100 รายการ"),
});

/** Templates this user may use: their own and the shared ones, with items still active. */
export async function listTemplates(actor: Actor) {
  assertCan(actor, "requisition:create");
  const rows = await prisma.requisitionTemplate.findMany({
    where: { OR: [{ ownerId: actor.id }, { shared: true }] },
    orderBy: [{ shared: "desc" }, { name: "asc" }],
    include: {
      owner: { select: { fullName: true } },
      items: {
        orderBy: { sort: "asc" },
        include: {
          material: {
            select: {
              id: true,
              code: true,
              name: true,
              status: true,
              unit: { select: { name: true } },
            },
          },
        },
      },
    },
  });
  return rows.map((t) => ({
    id: t.id,
    name: t.name,
    shared: t.shared,
    ownerName: t.owner.fullName,
    mine: t.ownerId === actor.id,
    canEdit:
      t.ownerId === actor.id || (t.shared && can(actor, "requisition:approve")),
    updatedAt: t.updatedAt,
    items: t.items
      .filter((i) => i.material.status === "ACTIVE")
      .map((i) => ({
        materialId: i.materialId,
        code: i.material.code,
        name: i.material.name,
        unit: i.material.unit.name,
        qty: i.qty.toString(),
      })),
  }));
}

function assertEditable(actor: Actor, t: { ownerId: string; shared: boolean }) {
  if (
    t.ownerId !== actor.id &&
    !(t.shared && can(actor, "requisition:approve"))
  )
    throw forbidden("แก้ไขชุดเบิกของผู้อื่น");
}

/** Save a template: a new one, or replace the items/name of an existing one (id). Sharing needs approver rights. */
export async function saveTemplate(
  actor: Actor,
  input: z.input<typeof templateSchema> & { id?: string },
) {
  assertCan(actor, "requisition:create");
  const data = templateSchema.parse(input);
  if (data.shared && !can(actor, "requisition:approve"))
    throw forbidden("แชร์ชุดเบิกให้ทุกคน");
  const merged = new Map<string, number>();
  for (const i of data.items)
    merged.set(i.materialId, (merged.get(i.materialId) ?? 0) + i.qty);
  return inTransaction(async (tx) => {
    const found = await tx.material.count({
      where: { id: { in: [...merged.keys()] }, status: "ACTIVE" },
    });
    if (found !== merged.size) throw invalid("มีวัสดุที่ไม่พบหรือปิดใช้งานแล้ว");
    const items = [...merged].map(([materialId, q], sort) => ({
      materialId,
      qty: qty(q),
      sort,
    }));
    if (input.id) {
      const before = await tx.requisitionTemplate.findUnique({
        where: { id: input.id },
      });
      if (!before) throw notFound("ชุดเบิก");
      assertEditable(actor, before);
      await tx.requisitionTemplateItem.deleteMany({
        where: { templateId: input.id },
      });
      const t = await tx.requisitionTemplate.update({
        where: { id: input.id },
        data: {
          name: data.name,
          shared: data.shared,
          items: { create: items },
        },
      });
      await writeAudit(tx, actor, {
        action: "UPDATE",
        module: "requisition_template",
        refId: t.id,
        refDocNo: t.name,
        newValue: { shared: t.shared, items: items.length },
      });
      return t;
    }
    const t = await tx.requisitionTemplate.create({
      data: {
        name: data.name,
        shared: data.shared,
        ownerId: actor.id,
        items: { create: items },
      },
    });
    await writeAudit(tx, actor, {
      action: "CREATE",
      module: "requisition_template",
      refId: t.id,
      refDocNo: t.name,
      newValue: { shared: t.shared, items: items.length },
    });
    return t;
  });
}

export async function deleteTemplate(actor: Actor, id: string) {
  assertCan(actor, "requisition:create");
  return inTransaction(async (tx) => {
    const t = await tx.requisitionTemplate.findUnique({ where: { id } });
    if (!t) throw notFound("ชุดเบิก");
    assertEditable(actor, t);
    await tx.requisitionTemplate.delete({ where: { id } });
    await writeAudit(tx, actor, {
      action: "DELETE",
      module: "requisition_template",
      refId: id,
      refDocNo: t.name,
    });
    return { deleted: true };
  });
}
