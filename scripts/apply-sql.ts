import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

/** Apply prisma/sql/constraints.sql. Statements are separated by ";" at end of line. */
export async function applyConstraints(prisma: PrismaClient) {
  await assertUtf8(prisma);
  const sql = readFileSync(path.join(__dirname, "..", "prisma", "sql", "constraints.sql"), "utf8");
  const statements = sql
    .split(/;\s*\r?\n/)
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
    .filter(Boolean);
  for (const stmt of statements) await prisma.$executeRawUnsafe(stmt);
}

/** The database must be UTF8; a locale code page (e.g. WIN874) silently limits what text can be stored. */
export async function assertUtf8(prisma: PrismaClient) {
  const [row] = await prisma.$queryRaw<{ enc: string }[]>`SELECT pg_encoding_to_char(encoding) AS enc FROM pg_database WHERE datname = current_database()`;
  if (row?.enc !== "UTF8") {
    throw new Error(
      `Database encoding is ${row?.enc}, expected UTF8. Recreate it with: CREATE DATABASE <name> ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;`,
    );
  }
}

if (typeof require !== "undefined" && require.main === module) {
  const prisma = new PrismaClient();
  applyConstraints(prisma)
    .then(() => console.log("constraints applied"))
    .finally(() => prisma.$disconnect());
}
