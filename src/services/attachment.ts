import { z } from "zod";
import { inTransaction, prisma } from "@/lib/db";
import { assertCan, can, type Actor } from "@/lib/authz";
import { forbidden, invalid, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { deleteStoredFile, saveFile } from "@/lib/storage";

/**
 * Which modules accept files, what kinds, and who may add/see them.
 * Employee photos are visible to anyone who may see the employee list; ID card copies, house registrations and other
 * personal documents need employee:read_sensitive — an employee always sees their own.
 */
const RULES = {
  employee: { kinds: ["photo", "id_card", "house_reg", "application", "document"], write: "employee:write", read: "employee:read_sensitive" },
  org_node: { kinds: ["photo"], write: "org:write", read: "org:read" },
  training: { kinds: ["certificate"], write: "training:write", read: "training:read" },
  warning: { kinds: ["document"], write: "warning:write", read: "warning:read" },
  // The company logo appears on every printed report, so any signed-in user may view it.
  company: { kinds: ["logo", "site_logo"], write: "settings:manage", read: null },
} as const;
type Module = keyof typeof RULES;

export const uploadMetaSchema = z.object({
  module: z.enum(["employee", "org_node", "training", "warning", "company"]),
  refId: z.string().min(1),
  kind: z.string(),
});

async function assertWriteAccess(actor: Actor, module: Module, refId: string) {
  assertCan(actor, RULES[module].write, "แนบไฟล์");
  const exists = {
    employee: () => prisma.employee.findUnique({ where: { id: refId }, select: { id: true } }),
    org_node: () => prisma.orgNode.findUnique({ where: { id: refId }, select: { id: true } }),
    training: () => prisma.trainingRecord.findUnique({ where: { id: refId }, select: { id: true } }),
    warning: () => prisma.warningLetter.findUnique({ where: { id: refId }, select: { id: true } }),
    company: async () => ({ id: refId }),
  }[module];
  if (!(await exists())) throw notFound("รายการที่แนบไฟล์");
}

export async function uploadAttachment(actor: Actor, meta: z.input<typeof uploadMetaSchema>, file: { name: string; bytes: Buffer }) {
  const { module, refId, kind } = uploadMetaSchema.parse(meta);
  if (!(RULES[module].kinds as readonly string[]).includes(kind)) throw invalid("ประเภทไฟล์แนบไม่ถูกต้อง");
  await assertWriteAccess(actor, module, refId);
  const stored = await saveFile(file.bytes, { imagesOnly: ["photo", "logo", "site_logo"].includes(kind) }); // documents may be photos or PDF scans
  try {
    return await inTransaction(async (tx) => {
      const att = await tx.attachment.create({
        data: { module, refId, kind, fileName: file.name.slice(0, 200) || "file", createdById: actor.id, ...stored },
      });
      if (module === "employee" && kind === "photo") await tx.employee.update({ where: { id: refId }, data: { photoId: att.id } });
      if (module === "org_node" && kind === "photo") await tx.orgNode.update({ where: { id: refId }, data: { photoId: att.id } });
      if (module === "training" && kind === "certificate") await tx.trainingRecord.update({ where: { id: refId }, data: { certificateId: att.id } });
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
    // Employee photos also appear in the org chart, so anyone who may see the chart may see them.
    const employeePhoto = att.module === "employee" && att.kind === "photo" && (can(actor, "employee:read") || can(actor, "org:read"));
    const own = att.module === "employee" && !!(await prisma.employee.findFirst({ where: { id: att.refId ?? "", userId: actor.id }, select: { id: true } }));
    if (!employeePhoto && !own) throw forbidden("ดูไฟล์นี้");
  }
  return att;
}

export async function deleteAttachment(actor: Actor, id: string) {
  const att = await prisma.attachment.findUnique({ where: { id } });
  if (!att) throw notFound("ไฟล์แนบ");
  await assertWriteAccess(actor, att.module as Module, att.refId ?? "");
  // Photos stay correctable on every document, whatever its status; the audit log keeps what was removed.
  await inTransaction(async (tx) => {
    await tx.employee.updateMany({ where: { photoId: id }, data: { photoId: null } });
    await tx.orgNode.updateMany({ where: { photoId: id }, data: { photoId: null } });
    await tx.trainingRecord.updateMany({ where: { certificateId: id }, data: { certificateId: null } });
    await tx.attachment.delete({ where: { id } });
    await writeAudit(tx, actor, { action: "DELETE", module: "attachment", refId: id, note: `${att.module}:${att.refId} ${att.fileName}` });
  });
  await deleteStoredFile(att.storageKey);
}
