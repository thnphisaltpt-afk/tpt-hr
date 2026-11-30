import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { loadActor } from "@/lib/auth/session";
import type { Actor } from "@/lib/authz";
import { seedBase } from "../prisma/seed-base";

export const TEST_PASSWORD = "Test1234";

/** Wipe all data and re-seed reference data + one user per role. */
export async function resetDb() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  await seedBase(prisma, { users: { password: TEST_PASSWORD } });
}

export async function actor(username: string): Promise<Actor> {
  const u = await prisma.user.findUniqueOrThrow({ where: { username } });
  return loadActor(u.id);
}

export async function actors() {
  const names = ["admin", "hr", "supervisor", "accounting", "employee", "auditor"] as const;
  const list = await Promise.all(names.map((n) => actor(n)));
  return Object.fromEntries(names.map((n, i) => [n, list[i]])) as Record<(typeof names)[number], Actor>;
}

let seq = 0;
/** Create an employee (made-up data). */
export async function makeEmployee(opts: { payType?: "MONTHLY" | "DAILY"; payRate?: number; code?: string } = {}) {
  seq += 1;
  return prisma.employee.create({
    data: {
      code: opts.code ?? `T${Date.now().toString(36)}${seq}`,
      fullName: `พนักงานทดสอบ ${seq}`,
      payType: opts.payType ?? "DAILY",
      payRate: opts.payRate ?? 400,
      qrKey: `key${seq}`.padEnd(10, "x"),
    },
  });
}

export const dec = (v: Prisma.Decimal | null | undefined) => (v == null ? null : v.toString());
