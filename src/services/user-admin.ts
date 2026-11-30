import { randomInt } from "node:crypto";
import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { assertCan, type Actor } from "@/lib/authz";
import { conflict, invalid, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { hashPassword, passwordPolicyError } from "@/lib/auth/password";
import { ALL_PERMISSIONS, type Permission } from "@/lib/permissions";

/**
 * User and role administration (SRS 16). Guard rails:
 *  - there is always at least one active administrator; nobody can deactivate or de-admin themselves;
 *  - new users and password resets get a temporary password that must be changed at first use;
 *  - deactivating a user or resetting a password ends all of that user's sessions;
 *  - every role/permission change is audited as PERMISSION_CHANGE with before/after.
 */
const text = (max: number) => z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(max).nullable().optional());

export const userSchema = z.object({
  fullName: z.string().trim().min(1, "กรุณาระบุชื่อ-นามสกุล").max(200),
  email: z.preprocess((v) => (v === "" ? null : v), z.string().trim().email("อีเมลไม่ถูกต้อง").max(200).nullable().optional()),
  departmentId: text(50),
  roleCodes: z.array(z.string()).min(1, "กรุณาเลือกบทบาทอย่างน้อย 1 บทบาท"),
  isActive: z.boolean().default(true),
});

export const createUserSchema = userSchema.extend({
  username: z
    .string()
    .trim()
    .min(3, "ชื่อผู้ใช้อย่างน้อย 3 ตัวอักษร")
    .max(50)
    .regex(/^[a-zA-Z0-9._-]+$/, "ชื่อผู้ใช้ใช้ได้เฉพาะ a-z, 0-9, . _ -"),
  tempPassword: z.string().optional(),
});

/** 10-character temporary password with letters and digits (meets the policy), avoiding look-alike characters. */
export function generateTempPassword() {
  const letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const all = letters + digits;
  const chars = [letters[randomInt(letters.length)], digits[randomInt(digits.length)], ...Array.from({ length: 8 }, () => all[randomInt(all.length)])];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

async function rolesByCode(tx: Tx, codes: string[]) {
  const roles = await tx.role.findMany({ where: { code: { in: codes } } });
  if (roles.length !== new Set(codes).size) throw invalid("มีบทบาทที่ไม่พบในระบบ");
  return roles;
}

/** Refuse a change that would leave no active administrator. */
async function assertAdminRemains(tx: Tx, excludingUserId: string) {
  const others = await tx.user.count({ where: { id: { not: excludingUserId }, isActive: true, roles: { some: { role: { code: "ADMIN" } } } } });
  if (others === 0) throw conflict("LAST_ADMIN", "ต้องมีผู้ดูแลระบบที่ใช้งานอยู่อย่างน้อย 1 คน");
}

export async function createUser(actor: Actor, input: z.input<typeof createUserSchema>) {
  assertCan(actor, "user:manage");
  const data = createUserSchema.parse(input);
  const temp = data.tempPassword || generateTempPassword();
  const policy = passwordPolicyError(temp);
  if (policy) throw invalid(policy, [{ path: "tempPassword", message: policy }]);
  const hash = await hashPassword(temp);
  const user = await inTransaction(async (tx) => {
    const roles = await rolesByCode(tx, data.roleCodes);
    const u = await tx.user.create({
      data: {
        username: data.username,
        fullName: data.fullName,
        email: data.email ?? null,
        departmentId: data.departmentId ?? null,
        isActive: data.isActive,
        passwordHash: hash,
        mustChangePassword: true,
        roles: { create: roles.map((r) => ({ roleId: r.id })) },
      },
    });
    await writeAudit(tx, actor, { action: "CREATE", module: "user", refId: u.id, refDocNo: u.username, newValue: { fullName: u.fullName, roles: data.roleCodes } });
    await writeAudit(tx, actor, { action: "PERMISSION_CHANGE", module: "user", refId: u.id, refDocNo: u.username, oldValue: { roles: [] }, newValue: { roles: data.roleCodes } });
    return u;
  });
  // The temporary password is returned once so the admin can hand it over; it is never stored or logged in clear.
  return { id: user.id, username: user.username, tempPassword: temp };
}

export async function updateUser(actor: Actor, id: string, input: z.input<typeof userSchema>) {
  assertCan(actor, "user:manage");
  const data = userSchema.parse(input);
  return inTransaction(async (tx) => {
    const before = await tx.user.findUnique({ where: { id }, include: { roles: { include: { role: true } } } });
    if (!before) throw notFound("ผู้ใช้");
    const oldRoles = before.roles.map((r) => r.role.code).sort();
    const newRoles = [...new Set(data.roleCodes)].sort();
    const losesAdmin = oldRoles.includes("ADMIN") && (!newRoles.includes("ADMIN") || !data.isActive);
    if (id === actor.id && !data.isActive) throw conflict("SELF_DEACTIVATE", "ไม่สามารถปิดการใช้งานบัญชีของตนเองได้");
    if (id === actor.id && losesAdmin) throw conflict("SELF_DEMOTE", "ไม่สามารถถอดสิทธิ์ผู้ดูแลระบบของตนเองได้");
    if (losesAdmin && before.isActive) await assertAdminRemains(tx, id);

    const roles = await rolesByCode(tx, newRoles);
    await tx.user.update({
      where: { id },
      data: { fullName: data.fullName, email: data.email ?? null, departmentId: data.departmentId ?? null, isActive: data.isActive },
    });
    if (JSON.stringify(oldRoles) !== JSON.stringify(newRoles)) {
      await tx.userRole.deleteMany({ where: { userId: id } });
      await tx.userRole.createMany({ data: roles.map((r) => ({ userId: id, roleId: r.id })) });
      await writeAudit(tx, actor, { action: "PERMISSION_CHANGE", module: "user", refId: id, refDocNo: before.username, oldValue: { roles: oldRoles }, newValue: { roles: newRoles } });
    }
    if (before.isActive && !data.isActive) await tx.session.deleteMany({ where: { userId: id } }); // sign out everywhere
    const changed = (["fullName", "email", "departmentId", "isActive"] as const).filter((k) => (before[k] ?? null) !== (data[k] ?? null));
    if (changed.length) {
      await writeAudit(tx, actor, {
        action: "UPDATE",
        module: "user",
        refId: id,
        refDocNo: before.username,
        oldValue: Object.fromEntries(changed.map((k) => [k, before[k]])),
        newValue: Object.fromEntries(changed.map((k) => [k, data[k]])),
      });
    }
    return { id };
  });
}

/** Admin-issued temporary password (account recovery, SRS 16.1). Ends the user's sessions. */
export async function resetUserPassword(actor: Actor, id: string, tempPassword?: string) {
  assertCan(actor, "user:manage");
  const temp = tempPassword || generateTempPassword();
  const policy = passwordPolicyError(temp);
  if (policy) throw invalid(policy);
  const hash = await hashPassword(temp);
  await inTransaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id } });
    if (!user) throw notFound("ผู้ใช้");
    await tx.user.update({ where: { id }, data: { passwordHash: hash, legacyPasswordHash: null, mustChangePassword: true } });
    await tx.session.deleteMany({ where: { userId: id } });
    await writeAudit(tx, actor, { action: "UPDATE", module: "user", refId: id, refDocNo: user.username, note: "ออกรหัสผ่านชั่วคราว (ต้องเปลี่ยนเมื่อเข้าสู่ระบบ)" });
  });
  return { tempPassword: temp };
}

/**
 * Replace a role's permissions. ADMIN is fixed to all permissions so the system can never be left
 * without someone able to manage users.
 */
export async function updateRolePermissions(actor: Actor, roleCode: string, permissions: string[]) {
  assertCan(actor, "user:manage");
  if (roleCode === "ADMIN") throw conflict("ADMIN_FIXED", "บทบาทผู้ดูแลระบบมีสิทธิ์ครบทุกอย่างเสมอ แก้ไขไม่ได้");
  const unknown = permissions.filter((p) => !ALL_PERMISSIONS.includes(p as Permission));
  if (unknown.length) throw invalid(`ไม่รู้จักสิทธิ์: ${unknown.join(", ")}`);
  return inTransaction(async (tx) => {
    const role = await tx.role.findUnique({ where: { code: roleCode }, include: { permissions: { include: { permission: true } } } });
    if (!role) throw notFound("บทบาท");
    const before = role.permissions.map((p) => p.permission.code).sort();
    const after = [...new Set(permissions)].sort();
    if (JSON.stringify(before) === JSON.stringify(after)) return { changed: false };
    const ids = await tx.permission.findMany({ where: { code: { in: after } } });
    await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
    await tx.rolePermission.createMany({ data: ids.map((p) => ({ roleId: role.id, permissionId: p.id })) });
    await writeAudit(tx, actor, {
      action: "PERMISSION_CHANGE",
      module: "role",
      refId: role.id,
      refDocNo: role.code,
      oldValue: { removed: before.filter((p) => !after.includes(p)) },
      newValue: { added: after.filter((p) => !before.includes(p)) },
    });
    return { changed: true };
  });
}

export async function listUsers() {
  return prisma.user.findMany({
    orderBy: [{ isActive: "desc" }, { fullName: "asc" }],
    include: { department: true, roles: { include: { role: true } } },
  });
}
