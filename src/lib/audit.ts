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
  | "RECEIVE"
  | "ISSUE"
  | "RETURN"
  | "ADJUST"
  | "STATUS_CHANGE"
  | "PERMISSION_CHANGE"
  | "EXPORT"
  | "BACKUP"
  | "RESTORE";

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
export async function writeAudit(tx: Tx, actor: Pick<Actor, "id" | "fullName" | "ip" | "userAgent"> | null, input: AuditInput) {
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
