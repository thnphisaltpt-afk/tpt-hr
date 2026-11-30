import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { seedBase } from "./seed-base";

/**
 * Development seed: reference data + one user per role + sample materials.
 * Sample data is for development only (SRS 23.12) and the script refuses to run in production.
 */
async function main() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_SEED_IN_PRODUCTION !== "true") {
    throw new Error("Refusing to seed sample data in production. Use scripts/create-admin.ts instead.");
  }
  const prisma = new PrismaClient();
  try {
    const password = process.env.DEV_SEED_PASSWORD ?? "Passw0rd!";
    await seedBase(prisma, { users: { password } });

    const cat = await prisma.materialCategory.findUniqueOrThrow({ where: { code: "CONS" } });
    const pcs = await prisma.unit.findUniqueOrThrow({ where: { code: "PCS" } });
    const box = await prisma.unit.findUniqueOrThrow({ where: { code: "BOX" } });
    const loc = await prisma.location.findUniqueOrThrow({ where: { code: "WH-A" } });
    // Opening balances start at 0; receive stock through a PO so every unit has a ledger entry.
    const materials = [
      { code: "MAT-2026-0001", name: "ถุงมือผ้า", unitId: pcs.id, minQuantity: 50, unitPrice: 15 },
      { code: "MAT-2026-0002", name: "เทปพันสายไฟ", unitId: pcs.id, minQuantity: 20, unitPrice: 25 },
      { code: "MAT-2026-0003", name: "สกรูเกลียวปล่อย 1 นิ้ว", unitId: box.id, minQuantity: 10, unitPrice: 120 },
    ];
    for (const m of materials) {
      await prisma.material.upsert({
        where: { code: m.code },
        update: {},
        create: { ...m, categoryId: cat.id, locationId: loc.id },
      });
    }
    console.log(`Seeded. Dev users: admin, manager, asset, warehouse, warehouse2, purchasing, tech, employee, auditor (password: ${password})`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
