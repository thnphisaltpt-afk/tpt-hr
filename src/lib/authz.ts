import type { Permission } from "./permissions";
import { forbidden } from "./errors";

/** The authenticated user as seen by services. Built from the DB on every request. */
export interface Actor {
  id: string;
  username: string;
  fullName: string;
  departmentId: string | null;
  roles: string[];
  permissions: ReadonlySet<string>;
  /** Hashed id of the session this request came in on (absent for actors loaded outside a request). */
  sessionId?: string;
  /** Temporary password issued by an admin: only changing the password (or signing out) is allowed. */
  mustChangePassword?: boolean;
  ip?: string | null;
  userAgent?: string | null;
}

export function can(actor: Actor, permission: Permission): boolean {
  return actor.permissions.has(permission);
}

/** Services call this themselves, so a permission check never depends on the UI hiding a button. */
export function assertCan(actor: Actor, permission: Permission, what?: string): void {
  if (!can(actor, permission)) throw forbidden(what);
}

/** Owner-or-permission check for "own documents" rules (employees see/act on their own). */
export function assertOwnerOr(actor: Actor, ownerId: string, permission: Permission, what?: string): void {
  if (actor.id !== ownerId && !can(actor, permission)) throw forbidden(what);
}
