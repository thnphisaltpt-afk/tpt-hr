import { prisma, type Tx } from "./db";
import { forbidden } from "./errors";

/**
 * Separation of duties (SRS 16): by default nobody approves, rejects or inspects a document they created.
 * A company run by a single administrator can turn this off in Settings → Company
 * ("ผู้ดูแลคนเดียว: อนุมัติเอกสารของตนเองได้"); the approval is still recorded with who did it.
 */
export async function selfApprovalAllowed(db: Tx | typeof prisma = prisma) {
  return (await db.companySetting.findUnique({ where: { id: 1 }, select: { allowSelfApproval: true } }))?.allowSelfApproval ?? false;
}

/** Throws unless the actor is someone other than the owner, or self-approval is allowed. */
export async function assertNotOwnDocument(tx: Tx, actorId: string, ownerId: string | null, what: string) {
  if (ownerId === actorId && !(await selfApprovalAllowed(tx))) throw forbidden(what);
}
