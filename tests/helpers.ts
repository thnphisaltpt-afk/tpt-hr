import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { loadActor } from "@/lib/auth/session";
import type { Actor } from "@/lib/authz";
import { seedBase } from "../prisma/seed-base";
import { postStockMovement } from "@/services/stock";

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
  const names = ["admin", "manager", "warehouse", "warehouse2", "purchasing", "employee", "auditor"] as const;
  const list = await Promise.all(names.map((n) => actor(n)));
  return Object.fromEntries(names.map((n, i) => [n, list[i]])) as Record<(typeof names)[number], Actor>;
}

let seq = 0;
/** Create a material, optionally with an opening balance posted through the ledger. */
export async function makeMaterial(opts: { onHand?: number; min?: number; unitPrice?: number; by?: Actor; openedAt?: Date } = {}) {
  const cat = await prisma.materialCategory.findFirstOrThrow();
  const unit = await prisma.unit.findFirstOrThrow();
  seq += 1;
  const m = await prisma.material.create({
    data: {
      code: `T-${Date.now()}-${seq}`,
      name: `วัสดุทดสอบ ${seq}`,
      categoryId: cat.id,
      unitId: unit.id,
      minQuantity: opts.min ?? 0,
      unitPrice: opts.unitPrice ?? 10,
    },
  });
  if (opts.onHand) {
    const by = opts.by ?? (await actor("admin"));
    await prisma.$transaction((tx) =>
      postStockMovement(tx, {
        materialId: m.id,
        type: "ADJUSTMENT",
        qtyChange: opts.onHand!,
        refModule: "manual",
        refId: m.id,
        refDocNo: "OPENING",
        performedById: by.id,
        occurredAt: opts.openedAt,
        note: "ยอดยกมา (ทดสอบ)",
      }),
    );
  }
  return m;
}

/** Stock of a material's reusable twin ("…(ใช้ซ้ำ)"), "0" when it has none yet. */
export async function twinOnHand(materialId: string) {
  return (await prisma.material.findUnique({ where: { reuseOfId: materialId } }))?.quantityOnHand.toString() ?? "0";
}

export async function onHand(materialId: string): Promise<string> {
  const m = await prisma.material.findUniqueOrThrow({ where: { id: materialId } });
  return m.quantityOnHand.toString();
}

export const ledger = (materialId: string) =>
  prisma.stockTransaction.findMany({ where: { materialId }, orderBy: { txNo: "asc" } });

export const dec = (v: Prisma.Decimal | null | undefined) => (v == null ? null : v.toString());
