import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { seedBase } from "../prisma/seed-base";
import { hashPassword, passwordPolicyError } from "../src/lib/auth/password";

/**
 * Production bootstrap: reference data + one administrator.
 * Usage: ADMIN_USERNAME=... ADMIN_PASSWORD=... ADMIN_FULLNAME=... npx tsx scripts/create-admin.ts
 */
async function main() {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  const fullName = process.env.ADMIN_FULLNAME ?? "ผู้ดูแลระบบ";
  if (!username || !password) throw new Error("Set ADMIN_USERNAME and ADMIN_PASSWORD");
  const policy = passwordPolicyError(password);
  if (policy) throw new Error(policy);

  const prisma = new PrismaClient();
  try {
    await seedBase(prisma);
    const role = await prisma.role.findUniqueOrThrow({ where: { code: "ADMIN" } });
    const user = await prisma.user.create({ data: { username, fullName, passwordHash: await hashPassword(password) } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    console.log(`Administrator "${username}" created.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
