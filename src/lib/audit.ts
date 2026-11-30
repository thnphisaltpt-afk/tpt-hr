import type { Prisma } from "@prisma/client";
import type { Tx } from "./db";
import type { Actor } from "./authz";

export type AuditAction =
  | "LOGIN"
  | "LOGIN_FAILED"
  | "LOGOUT"
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "CANCEL"
  | "SUBMIT"
  | "APPROVE"
  | "REJECT"
  | "CLOCK"
  | "SCAN"
  | "STATUS_CHANGE"
  | "PERMISSION_CHANGE"
  | "EXPORT"
  | "BACKUP"
  | "RESTORE"
  | "IMPORT";

interface AuditInput {
  action: AuditAction;
  module: string;
  refId?: string | null;
  refDocNo?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  note?: string | null;
}

const toJson = (v: unknown) => (v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));

/** Written inside the caller's transaction, so a rolled-back change leaves no audit entry. */
/** Who did it: a signed-in user, or something without a user account (a registered QR scanner, an import script). */
export type AuditActor = Pick<Actor, "fullName"> & { id: string | null; ip?: string | null; userAgent?: string | null };

export async function writeAudit(tx: Tx, actor: AuditActor | null, input: AuditInput) {
  await tx.auditLog.create({
    data: {
      actorId: actor?.id ?? null,
      actorName: actor?.fullName ?? null,
      action: input.action,
      module: input.module,
      refId: input.refId ?? null,
      refDocNo: input.refDocNo ?? null,
      oldValue: toJson(input.oldValue),
      newValue: toJson(input.newValue),
      note: input.note ?? null,
      ip: actor?.ip ?? null,
      userAgent: actor?.userAgent ?? null,
    },
  });
}

export async function recordStatus(
  tx: Tx,
  actor: Pick<Actor, "id">,
  module: string,
  refId: string,
  fromStatus: string | null,
  toStatus: string,
  note?: string | null,
) {
  await tx.statusHistory.create({
    data: { module, refId, fromStatus, toStatus, actorId: actor.id, note: note ?? null },
  });
}
