import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../db";
import type { Actor } from "../authz";
import { AppError } from "../errors";
import { writeAudit } from "../audit";
import { checkPassword, getDummyHash, hashPassword, passwordPolicyError } from "./password";

/** A second copy of the app on the same host (the demo site) sets its own name so the two sign-ins never overwrite each other. */
export const SESSION_COOKIE = process.env.SESSION_COOKIE_NAME || "hr_session";
const ttlHours = () => Number(process.env.SESSION_TTL_HOURS ?? 12);

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

// Simple in-process throttle; put a reverse-proxy rate limit in front for multi-instance deployments.
const failures = new Map<string, { count: number; until: number }>();
const MAX_FAILURES = 5;
const LOCK_MS = 5 * 60_000;

export async function login(username: string, password: string, meta: { ip?: string | null; userAgent?: string | null }) {
  const key = `${username.toLowerCase()}|${meta.ip ?? ""}`;
  const f = failures.get(key);
  if (f && f.count >= MAX_FAILURES && f.until > Date.now()) {
    throw new AppError("TOO_MANY_ATTEMPTS", "เข้าสู่ระบบผิดหลายครั้ง กรุณาลองใหม่ในอีก 5 นาที", 429);
  }

  const user = await prisma.user.findUnique({ where: { username } });
  const { ok, upgrade } = await checkPassword(password, user ?? { passwordHash: getDummyHash(), legacyPasswordHash: null });
  if (!user || !ok || !user.isActive) {
    failures.set(key, { count: (f?.count ?? 0) + 1, until: Date.now() + LOCK_MS });
    await prisma.$transaction((tx) =>
      writeAudit(tx, null, { action: "LOGIN_FAILED", module: "auth", note: `username=${username}` }),
    );
    throw new AppError("INVALID_CREDENTIALS", "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง", 401);
  }
  failures.delete(key);

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + ttlHours() * 3600_000);
  await prisma.$transaction(async (tx) => {
    await tx.session.create({
      data: { id: hashToken(token), userId: user.id, expiresAt, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null },
    });
    await tx.user.update({
      where: { id: user.id },
      // First sign-in of an account from the old HR app: its old unsalted hash is replaced by bcrypt and dropped.
      data: { lastLoginAt: new Date(), ...(upgrade ? { passwordHash: upgrade, legacyPasswordHash: null } : {}) },
    });
    await writeAudit(tx, { id: user.id, fullName: user.fullName, ...meta }, { action: "LOGIN", module: "auth", refId: user.id, note: upgrade ? "เข้าสู่ระบบครั้งแรกด้วยรหัสผ่านจากระบบเดิม (เปลี่ยนวิธีเก็บรหัสผ่านเป็น bcrypt แล้ว)" : null });
  });
  return { token, expiresAt, fullName: user.fullName };
}

export async function logout(token: string, actor: Actor | null) {
  await prisma.$transaction(async (tx) => {
    await tx.session.deleteMany({ where: { id: hashToken(token) } });
    if (actor) await writeAudit(tx, actor, { action: "LOGOUT", module: "auth", refId: actor.id });
  });
}

/** Resolve a cookie token to an Actor, re-reading roles and permissions from the DB each time. */
export async function actorFromToken(token: string | undefined | null, meta: { ip?: string | null; userAgent?: string | null } = {}): Promise<Actor | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { id: hashToken(token) },
    include: {
      user: { include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } } },
    },
  });
  if (!session || session.expiresAt < new Date() || !session.user.isActive) return null;
  return { ...toActor(session.user, meta), sessionId: session.id };
}

export async function loadActor(userId: string, meta: { ip?: string | null; userAgent?: string | null } = {}): Promise<Actor> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } },
  });
  return toActor(user, meta);
}

type UserWithRoles = {
  id: string;
  username: string;
  fullName: string;
  departmentId: string | null;
  mustChangePassword: boolean;
  roles: { role: { code: string; permissions: { permission: { code: string } }[] } }[];
};

function toActor(user: UserWithRoles, meta: { ip?: string | null; userAgent?: string | null }): Actor {
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    departmentId: user.departmentId,
    mustChangePassword: user.mustChangePassword,
    roles: user.roles.map((r) => r.role.code),
    permissions: new Set(user.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.code))),
    ip: meta.ip ?? null,
    userAgent: meta.userAgent ?? null,
  };
}

/**
 * Change own password (SRS 16.1). Verifies the current password, enforces the policy,
 * and signs out every other session of the user.
 */
export async function changePassword(actor: Actor, currentPassword: string, newPassword: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
  if (!(await checkPassword(currentPassword, user)).ok) {
    throw new AppError("INVALID_CREDENTIALS", "รหัสผ่านปัจจุบันไม่ถูกต้อง", 400, [{ path: "currentPassword", message: "รหัสผ่านปัจจุบันไม่ถูกต้อง" }]);
  }
  const policy = passwordPolicyError(newPassword);
  if (policy) throw new AppError("VALIDATION_ERROR", policy, 400, [{ path: "newPassword", message: policy }]);
  if ((await checkPassword(newPassword, user)).ok) {
    throw new AppError("VALIDATION_ERROR", "รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม", 400, [{ path: "newPassword", message: "รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม" }]);
  }
  const hash = await hashPassword(newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: actor.id }, data: { passwordHash: hash, legacyPasswordHash: null, mustChangePassword: false } });
    await tx.session.deleteMany({ where: { userId: actor.id, ...(actor.sessionId ? { id: { not: actor.sessionId } } : {}) } });
    await writeAudit(tx, actor, { action: "UPDATE", module: "auth", refId: actor.id, note: "เปลี่ยนรหัสผ่าน" });
  });
}

export function sessionCookie(token: string, expiresAt: Date) {
  // COOKIE_SECURE=false lets other PCs sign in over plain http on the office LAN (no HTTPS set up).
  const secure = process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure}`;
}
export const clearSessionCookie = () => `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
