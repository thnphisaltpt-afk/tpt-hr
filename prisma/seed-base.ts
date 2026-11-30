import type { Prisma, PrismaClient } from "@prisma/client";
import { DEFAULT_ROLES, PERMISSIONS } from "../src/lib/permissions";
import { hashPassword } from "../src/lib/auth/password";

/**
 * HR rules that are one value each, with the company's current settings as defaults (from the old HR app):
 * scan windows, pay-day hours, provident fund schedule and the weekly day off (0 = Sunday).
 */
export const DEFAULT_HR_SETTINGS: Record<string, Prisma.InputJsonValue> = {
  scanWindow: { enabled: true, inFrom: "05:00", inTo: "11:59", outFrom: "12:00", outTo: "23:59" },
  payDay: { start: "08:00", end: "17:00" },
  providentFund: { enabled: true, start: "2027-01-01", stepUp: "2031-10-01", rate1: 0.25, rate2: 0.5 },
  weeklyOff: [0],
};

/**
 * Reference data every installation needs (permissions, roles, company row, HR rules).
 * Safe to run repeatedly. Users are created only when `users` is given — production creates its
 * first admin with scripts/create-admin.ts instead of shared default passwords.
 */
export async function seedBase(prisma: PrismaClient, opts: { users?: { password: string } } = {}) {
  for (const [code, description] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({
      where: { code },
      update: { description },
      create: { code, module: code.split(":")[0], description },
    });
  }
  const perms = new Map((await prisma.permission.findMany()).map((p) => [p.code, p.id]));

  for (const [code, def] of Object.entries(DEFAULT_ROLES)) {
    const role = await prisma.role.upsert({
      where: { code },
      update: {},
      create: { code, name: def.name, isSystem: true },
    });
    await prisma.rolePermission.createMany({
      data: def.permissions.map((p) => ({ roleId: role.id, permissionId: perms.get(p)! })),
      skipDuplicates: true,
    });
  }

  await prisma.companySetting.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, name: "บริษัท ธนไพศาลเพาเวอร์ เทค จำกัด", siteName: "ระบบ HR TPT" },
  });
  for (const [key, value] of Object.entries(DEFAULT_HR_SETTINGS))
    await prisma.hrSetting.upsert({ where: { key }, update: {}, create: { key, value } });

  if (opts.users) {
    const hash = await hashPassword(opts.users.password);
    const users: { username: string; fullName: string; role: string }[] = [
      { username: "admin", fullName: "ผู้ดูแลระบบ", role: "ADMIN" },
      { username: "hr", fullName: "ฝ่ายบุคคล ทดสอบ", role: "HR" },
      { username: "supervisor", fullName: "หัวหน้างาน ทดสอบ", role: "SUPERVISOR" },
      { username: "accounting", fullName: "บัญชี ทดสอบ", role: "ACCOUNTING" },
      { username: "employee", fullName: "พนักงาน ทดสอบ", role: "EMPLOYEE" },
      { username: "auditor", fullName: "ผู้ตรวจสอบ ทดสอบ", role: "AUDITOR" },
    ];
    for (const u of users) {
      const role = await prisma.role.findUniqueOrThrow({ where: { code: u.role } });
      const user = await prisma.user.upsert({
        where: { username: u.username },
        update: {},
        create: { username: u.username, fullName: u.fullName, passwordHash: hash },
      });
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: role.id } },
        update: {},
        create: { userId: user.id, roleId: role.id },
      });
    }
  }
}
