import EmbeddedPostgres from "embedded-postgres";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { applyConstraints } from "../scripts/apply-sql";

/**
 * Tests run against a real, throw-away PostgreSQL (not a mock), so row locks, CHECK constraints
 * and transactions behave exactly as in production. Set TEST_DATABASE_URL to use an existing server instead.
 */
export default async function setup() {
  let pg: EmbeddedPostgres | undefined;
  let dir: string | undefined;
  let url = process.env.TEST_DATABASE_URL;

  if (!url) {
    dir = mkdtempSync(path.join(os.tmpdir(), "empg-"));
    const port = 55000 + Math.floor(Math.random() * 1000);
    pg = new EmbeddedPostgres({
      databaseDir: dir,
      user: "postgres",
      password: "postgres",
      port,
      persistent: false,
      initdbFlags: ["--encoding=UTF8", "--locale=C"], // same as production; see scripts/local-postgres.ts
      onLog: () => {},
    });
    await pg.initialise();
    await pg.start();
    await pg.createDatabase("equipmanage_test");
    url = `postgresql://postgres:postgres@localhost:${port}/equipmanage_test?connection_limit=10`;
  }
  process.env.DATABASE_URL = url;

  execSync("npx prisma db push --skip-generate --accept-data-loss", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url } });
  const prisma = new PrismaClient({ datasourceUrl: url });
  await applyConstraints(prisma);
  await prisma.$disconnect();

  return async () => {
    if (pg) await pg.stop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  };
}
