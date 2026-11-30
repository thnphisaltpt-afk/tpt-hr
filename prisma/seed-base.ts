import type { PrismaClient } from "@prisma/client";
import { DEFAULT_ROLES, PERMISSIONS } from "../src/lib/permissions";
import { hashPassword } from "../src/lib/auth/password";

/**
 * Reference data every installation needs (permissions, roles, company row, basic master data).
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

  await prisma.companySetting.upsert({ where: { id: 1 }, update: {}, create: { id: 1, name: "บริษัทของคุณ จำกัด" } });

  for (const row of [
    { code: "ADM", name: "ฝ่ายบริหาร" },
    { code: "PRD", name: "ฝ่ายผลิต" },
    { code: "MNT", name: "ฝ่ายซ่อมบำรุง" },
    { code: "WH", name: "คลังสินค้า" },
    { code: "PUR", name: "จัดซื้อ" },
  ])
    await prisma.department.upsert({ where: { code: row.code }, update: {}, create: row });
  for (const row of [
    { code: "WH-A", name: "คลังหลัก A" },
    { code: "WH-B", name: "คลังย่อย B" },
    { code: "WS-1", name: "โรงซ่อม 1" },
  ])
    await prisma.location.upsert({ where: { code: row.code }, update: {}, create: row });
  for (const row of [
    { code: "PCS", name: "ชิ้น" },
    { code: "BOX", name: "กล่อง" },
    { code: "M", name: "เมตร" },
    { code: "L", name: "ลิตร" },
    { code: "KG", name: "กิโลกรัม" },
  ])
    await prisma.unit.upsert({ where: { code: row.code }, update: {}, create: row });
  for (const row of [
    { code: "CONS", name: "วัสดุสิ้นเปลือง" },
    { code: "ELEC", name: "วัสดุไฟฟ้า" },
    { code: "SAFE", name: "อุปกรณ์ความปลอดภัย" },
  ])
    await prisma.materialCategory.upsert({ where: { code: row.code }, update: {}, create: row });
  for (const row of [
    { code: "TOOL", name: "เครื่องมือช่าง" },
    { code: "IT", name: "อุปกรณ์ไอที" },
    { code: "MEAS", name: "เครื่องมือวัด" },
  ])
    await prisma.equipmentCategory.upsert({ where: { code: row.code }, update: {}, create: row });
  for (const row of [
    { code: "SUP-001", name: "บริษัท ไทยอินดัสเทรียลซัพพลาย จำกัด" },
    { code: "SUP-002", name: "หจก. เครื่องมือช่างสยาม" },
  ])
    await prisma.supplier.upsert({ where: { code: row.code }, update: {}, create: row });

  if (opts.users) {
    const hash = await hashPassword(opts.users.password);
    const dept = new Map((await prisma.department.findMany()).map((d) => [d.code, d.id]));
    const users: { username: string; fullName: string; role: string; dept: string }[] = [
      { username: "admin", fullName: "ผู้ดูแลระบบ", role: "ADMIN", dept: "ADM" },
      { username: "manager", fullName: "สมชาย ผู้จัดการ", role: "MANAGER", dept: "ADM" },
      { username: "asset", fullName: "สมหญิง ทะเบียน", role: "ASSET_OFFICER", dept: "ADM" },
      { username: "warehouse", fullName: "วิชัย คลังสินค้า", role: "WAREHOUSE", dept: "WH" },
      { username: "warehouse2", fullName: "วันดี คลังสินค้า", role: "WAREHOUSE", dept: "WH" },
      { username: "purchasing", fullName: "ปราณี จัดซื้อ", role: "PURCHASING", dept: "PUR" },
      { username: "tech", fullName: "ช่างเก่ง ซ่อมดี", role: "TECHNICIAN", dept: "MNT" },
      { username: "employee", fullName: "พนักงาน ทั่วไป", role: "EMPLOYEE", dept: "PRD" },
      { username: "auditor", fullName: "ผู้ตรวจสอบ ภายใน", role: "AUDITOR", dept: "ADM" },
    ];
    for (const u of users) {
      const role = await prisma.role.findUniqueOrThrow({ where: { code: u.role } });
      const user = await prisma.user.upsert({
        where: { username: u.username },
        update: {},
        create: { username: u.username, fullName: u.fullName, passwordHash: hash, departmentId: dept.get(u.dept) },
      });
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: role.id } },
        update: {},
        create: { userId: user.id, roleId: role.id },
      });
    }
  }
}
