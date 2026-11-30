import { z } from "zod";
import { assertCan, type Actor } from "@/lib/authz";
import { AppError } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { approvePurchaseOrder } from "./purchasing";
import { approveRequisition } from "./requisition";

/**
 * Approve several documents at once (อนุมัติหลายใบ). Each one goes through the normal approval (its own transaction,
 * the same checks: status, own-document rule, loan permission) at the full requested quantities; one that cannot be
 * approved is reported and skipped, the others still go through. Partial quantities stay on the document page.
 */
export const bulkApproveSchema = z.object({
  ids: z
    .array(z.string().min(1))
    .min(1, "กรุณาเลือกอย่างน้อย 1 ใบ")
    .max(100, "อนุมัติได้ครั้งละไม่เกิน 100 ใบ"),
  note: z.string().trim().max(1000).optional(),
});

export interface BulkResult {
  approved: string[];
  failed: { docNo: string; reason: string }[];
}

async function run(
  ids: string[],
  docNo: (id: string) => string,
  approve: (id: string) => Promise<unknown>,
): Promise<BulkResult> {
  const out: BulkResult = { approved: [], failed: [] };
  for (const id of [...new Set(ids)]) {
    try {
      await approve(id);
      out.approved.push(docNo(id));
    } catch (e) {
      out.failed.push({
        docNo: docNo(id),
        reason: e instanceof AppError ? e.message : "อนุมัติไม่สำเร็จ",
      });
    }
  }
  return out;
}

export async function bulkApproveRequisitions(
  actor: Actor,
  input: z.input<typeof bulkApproveSchema>,
) {
  assertCan(actor, "requisition:approve");
  const { ids, note } = bulkApproveSchema.parse(input);
  const docs = new Map(
    (
      await prisma.requisition.findMany({
        where: { id: { in: ids } },
        select: { id: true, docNo: true },
      })
    ).map((r) => [r.id, r.docNo]),
  );
  return run(
    ids,
    (id) => docs.get(id) ?? id,
    (id) => approveRequisition(actor, id, { note }),
  );
}

export async function bulkApprovePurchaseOrders(
  actor: Actor,
  input: z.input<typeof bulkApproveSchema>,
) {
  assertCan(actor, "po:approve");
  const { ids, note } = bulkApproveSchema.parse(input);
  const docs = new Map(
    (
      await prisma.purchaseOrder.findMany({
        where: { id: { in: ids } },
        select: { id: true, docNo: true },
      })
    ).map((r) => [r.id, r.docNo]),
  );
  return run(
    ids,
    (id) => docs.get(id) ?? id,
    (id) => approvePurchaseOrder(actor, id, note),
  );
}
