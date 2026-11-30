import { z } from "zod";
import { inTransaction, prisma } from "@/lib/db";
import { assertCan, assertOwnerOr, can, type Actor } from "@/lib/authz";
import { forbidden, invalid, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { deleteStoredFile, saveFile } from "@/lib/storage";
import { canWriteExpenseFiles } from "./requisition-expense";

/** A job's bill photos follow the requisition's read rule (owner, read_all, or loan handlers for documents with equipment). */
async function canReadExpenseFile(actor: Actor, expenseId: string) {
  const e = await prisma.requisitionExpense.findUnique({ where: { id: expenseId }, select: { requisition: { select: { requesterId: true, loanId: true } } } });
  if (!e) return false;
  const r = e.requisition;
  return r.requesterId === actor.id || can(actor, "requisition:read_all") || (!!r.loanId && (can(actor, "loan:read_all") || can(actor, "loan:handle")));
}

/** Which modules accept files, what kinds, and who may add/see them. */
const RULES = {
  equipment: { kinds: ["image", "document"], write: "equipment:write", read: "equipment:read" },
  // Photos of a consumable material (the first one is its cover in lists and on the detail page).
  material: { kinds: ["image"], write: "material:write", read: "material:read" },
  maintenance: { kinds: ["before", "after", "document"], write: "maintenance:create", read: "maintenance:read" },
  loan: { kinds: ["return", "document"], write: "loan:handle", read: "loan:read_all" },
  // Photos/scans of the supplier delivery note or tax invoice for one goods receipt.
  goods_receipt: { kinds: ["invoice"], write: "po:receive", read: "po:read" },
  // Vehicle photos/registration book; trip photos (odometer, receipts); fuel bill photos or PDF scans.
  vehicle: { kinds: ["image", "document"], write: "vehicle:manage", read: "vehicle:read" },
  vehicle_trip: { kinds: ["image", "document"], write: "vehicle:use", read: "vehicle:read" },
  fuel: { kinds: ["bill"], write: "vehicle:use", read: "vehicle:read" },
  // Photos/scans of the bills of a job (advance payments, emergency purchases); readable by whoever may open the requisition.
  requisition_expense: { kinds: ["bill"], write: "requisition:create", read: "requisition:read_all" },
  // The company logo appears on every printed report, so any signed-in user may view it.
  company: { kinds: ["logo", "site_logo"], write: "settings:manage", read: null },
} as const;
type Module = keyof typeof RULES;

export const uploadMetaSchema = z.object({
  module: z.enum(["equipment", "material", "maintenance", "loan", "company", "goods_receipt", "vehicle", "vehicle_trip", "fuel", "requisition_expense"]),
  refId: z.string().min(1),
  kind: z.string(),
});

async function assertWriteAccess(actor: Actor, module: Module, refId: string) {
  if (module === "equipment") {
    assertCan(actor, "equipment:write");
    if (!(await prisma.equipment.findUnique({ where: { id: refId } }))) throw notFound("อุปกรณ์");
    return;
  }
  if (module === "material") {
    assertCan(actor, "material:write", "เพิ่ม/เปลี่ยนรูปวัสดุ");
    if (!(await prisma.material.findUnique({ where: { id: refId } }))) throw notFound("วัสดุ");
    return;
  }
  if (module === "company") {
    assertCan(actor, "settings:manage", "เปลี่ยนโลโก้บริษัท");
    return;
  }
  if (module === "goods_receipt") {
    assertCan(actor, "po:receive", "แนบใบส่งของ/ใบกำกับภาษี");
    if (!(await prisma.goodsReceipt.findUnique({ where: { id: refId } }))) throw notFound("ใบรับสินค้า");
    return;
  }
  if (module === "vehicle") {
    assertCan(actor, "vehicle:manage", "แนบไฟล์ในทะเบียนรถ");
    if (!(await prisma.vehicle.findUnique({ where: { id: refId } }))) throw notFound("รถยนต์");
    return;
  }
  if (module === "vehicle_trip" || module === "fuel") {
    assertCan(actor, "vehicle:use", "แนบไฟล์ในใบเบิกรถ/บิลน้ำมัน");
    const row =
      module === "vehicle_trip"
        ? await prisma.vehicleTrip.findUnique({ where: { id: refId }, select: { requesterId: true } }).then((t) => t && { ownerId: t.requesterId })
        : await prisma.fuelRecord.findUnique({ where: { id: refId }, select: { createdById: true } }).then((x) => x && { ownerId: x.createdById });
    if (!row) throw notFound(module === "fuel" ? "บิลน้ำมัน" : "ใบเบิกรถ");
    assertOwnerOr(actor, row.ownerId, "vehicle:manage", "แนบไฟล์ในเอกสารของผู้อื่น");
    return;
  }
  if (module === "requisition_expense") {
    if (!(await canWriteExpenseFiles(actor, refId))) throw forbidden("แนบรูปบิลในใบเบิกนี้");
    return;
  }
  if (module === "loan") {
    assertCan(actor, "loan:handle", "แนบไฟล์ในใบยืม");
    if (!(await prisma.loan.findUnique({ where: { id: refId } }))) throw notFound("ใบยืม");
    return;
  }
  const order = await prisma.maintenanceOrder.findUnique({ where: { id: refId } });
  if (!order) throw notFound("ใบแจ้งซ่อม");
  // The reporter may attach "before" photos; technicians/approvers may attach anything.
  const isWorker = can(actor, "maintenance:work") || can(actor, "maintenance:approve");
  if (!isWorker && order.reporterId !== actor.id) throw forbidden("แนบไฟล์ในใบแจ้งซ่อมนี้");
}

export async function uploadAttachment(actor: Actor, meta: z.input<typeof uploadMetaSchema>, file: { name: string; bytes: Buffer }) {
  const { module, refId, kind } = uploadMetaSchema.parse(meta);
  if (!(RULES[module].kinds as readonly string[]).includes(kind)) throw invalid("ประเภทไฟล์แนบไม่ถูกต้อง");
  await assertWriteAccess(actor, module, refId);
  const stored = await saveFile(file.bytes, { imagesOnly: !["document", "invoice", "bill"].includes(kind) }); // bills may be photos or PDF scans
  try {
    return await inTransaction(async (tx) => {
      const att = await tx.attachment.create({
        data: { module, refId, kind, fileName: file.name.slice(0, 200) || "file", createdById: actor.id, ...stored },
      });
      if (module === "equipment" && kind === "image") {
        const count = await tx.equipmentImage.count({ where: { equipmentId: refId } });
        await tx.equipmentImage.create({ data: { equipmentId: refId, attachmentId: att.id, isPrimary: count === 0, sortOrder: count } });
      }
      await writeAudit(tx, actor, { action: "CREATE", module: "attachment", refId: att.id, note: `${module}:${refId} ${kind} ${att.fileName}` });
      return att;
    });
  } catch (e) {
    await deleteStoredFile(stored.storageKey); // no orphan files when the DB write fails
    throw e;
  }
}

/** Returns the attachment if the actor may see it. */
export async function getAttachmentForRead(actor: Actor, id: string) {
  const att = await prisma.attachment.findUnique({ where: { id } });
  if (!att) throw notFound("ไฟล์แนบ");
  const rule = RULES[att.module as Module];
  if (!rule) throw notFound("ไฟล์แนบ");
  if (rule.read && !can(actor, rule.read)) {
    const own =
      (att.module === "maintenance" && (await prisma.maintenanceOrder.findFirst({ where: { id: att.refId ?? "", reporterId: actor.id } }))) ||
      (att.module === "loan" && (await prisma.loan.findFirst({ where: { id: att.refId ?? "", borrowerId: actor.id } }))) ||
      (att.module === "requisition_expense" && (await canReadExpenseFile(actor, att.refId ?? "")));
    if (!own) throw forbidden("ดูไฟล์นี้");
  }
  return att;
}

export async function deleteAttachment(actor: Actor, id: string) {
  const att = await prisma.attachment.findUnique({ where: { id } });
  if (!att) throw notFound("ไฟล์แนบ");
  await assertWriteAccess(actor, att.module as Module, att.refId ?? "");
  // Photos stay correctable on every document, whatever its status; the audit log keeps what was removed.
  await inTransaction(async (tx) => {
    await tx.equipmentImage.deleteMany({ where: { attachmentId: id } });
    await tx.attachment.delete({ where: { id } });
    await writeAudit(tx, actor, { action: "DELETE", module: "attachment", refId: id, note: `${att.module}:${att.refId} ${att.fileName}` });
  });
  await deleteStoredFile(att.storageKey);
}
