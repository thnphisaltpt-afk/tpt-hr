import { spawn, execSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { seedBase } from "../../prisma/seed-base";
import dbSetup from "../global-setup";

export const E2E_PASSWORD = "E2e-Pass1234";
const DIST = ".next-e2e";

/**
 * 1. throw-away PostgreSQL with the real schema + constraints (shared with the unit tests)
 * 2. reference data and one user per role
 * 3. production build (reused if present; E2E_REBUILD=1 forces a fresh one)
 * 4. `next start` on a free port; tests read E2E_BASE_URL
 */
export default async function setup() {
  const stopDb = await dbSetup();
  const url = process.env.DATABASE_URL!;
  const prisma = new PrismaClient({ datasourceUrl: url });
  await seedBase(prisma, { users: { password: E2E_PASSWORD } });
  await prisma.$disconnect();

  const root = path.resolve(__dirname, "../..");
  if (process.env.E2E_REBUILD === "1" || !existsSync(path.join(root, DIST, "BUILD_ID"))) {
    execSync("npx next build", { cwd: root, stdio: "pipe", env: { ...process.env, NEXT_DIST_DIR: DIST, NODE_ENV: "production" } as NodeJS.ProcessEnv });
  }

  const files = mkdtempSync(path.join(os.tmpdir(), "em-e2e-"));
  const port = 56000 + Math.floor(Math.random() * 1000);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NEXT_DIST_DIR: DIST,
    DATABASE_URL: url,
    UPLOAD_DIR: path.join(files, "uploads"),
    BACKUP_DIR: path.join(files, "backups"),
    NODE_ENV: "production",
    PORT: String(port),
  };
  const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
  const server: ChildProcess = spawn(process.execPath, [nextBin, "start", "-p", String(port)], { cwd: root, env, stdio: "pipe" });
  let log = "";
  server.stdout?.on("data", (d) => (log += d));
  server.stderr?.on("data", (d) => (log += d));

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 90_000;
  for (;;) {
    try {
      if ((await fetch(`${base}/login`)).ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline) throw new Error(`next start did not come up:\n${log}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  process.env.E2E_BASE_URL = base;
  process.env.E2E_PASSWORD = E2E_PASSWORD;
  process.env.E2E_BACKUP_DIR = env.BACKUP_DIR;

  return async () => {
    server.kill();
    rmSync(files, { recursive: true, force: true });
    await stopDb?.();
  };
}
