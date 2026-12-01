import EmbeddedPostgres from "embedded-postgres";
import path from "node:path";

/**
 * Starts a local PostgreSQL for development when Docker or a system install is not available.
 * Data lives in ./.pgdata. Connection: postgresql://postgres:postgres@localhost:5432/tpthr
 */
async function main() {
  const port = Number(process.env.LOCAL_PG_PORT ?? 5432);
  const pg = new EmbeddedPostgres({
    databaseDir: path.resolve(".pgdata"),
    user: "postgres",
    password: "postgres",
    port,
    persistent: true,
    // Without this, initdb inherits the Windows code page (WIN874 on Thai Windows) and rejects
    // any character outside it — symbols, non-Thai names, emoji.
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
  });
  const fs = await import("node:fs");
  // เปิดระบบ.bat waits for this file (port open AND database created) before starting the web server.
  const ready = process.env.HR_DB_READY_FILE;
  if (ready) fs.rmSync(ready, { force: true });
  if (!fs.existsSync(path.resolve(".pgdata", "PG_VERSION"))) {
    if (process.platform === "win32") await initdbWindows(fs);
    else await pg.initialise();
  }
  await pg.start();
  try {
    await pg.createDatabase(process.env.LOCAL_PG_DB ?? "tpthr");
  } catch {
    /* already exists */
  }
  if (ready) fs.writeFileSync(ready, new Date().toISOString());
  console.log(`PostgreSQL running: postgresql://postgres:postgres@localhost:${port}/${process.env.LOCAL_PG_DB ?? "tpthr"}  (Ctrl+C to stop)`);
  const stop = async () => {
    if (ready) fs.rmSync(ready, { force: true });
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

/**
 * pg.initialise() spawns initdb with an environment containing only LC_MESSAGES, which makes
 * "post-bootstrap initialization" fail on some Windows machines. Run initdb with the full env.
 */
async function initdbWindows(fs: typeof import("node:fs")) {
  // Windows-only optional package: imported by name so builds on other systems do not need it installed.
  const winPkg = "@embedded-postgres/windows-x64";
  // A CommonJS package loaded by name: its exports may arrive as named exports or under `default`.
  const mod = (await import(winPkg)) as { initdb?: string; default?: { initdb?: string } };
  const initdb = mod.initdb ?? mod.default?.initdb;
  if (!initdb || !fs.existsSync(initdb)) throw new Error(`ไม่พบโปรแกรม initdb ของ PostgreSQL (${initdb ?? "-"}) — ลองลบโฟลเดอร์ node_modules แล้วเปิดตัวติดตั้งใหม่`);
  // A first run that failed half-way leaves a folder without PG_VERSION; it holds no data, and initdb needs it empty.
  const dir = path.resolve(".pgdata");
  if (fs.existsSync(dir) && !fs.existsSync(path.join(dir, "PG_VERSION"))) fs.rmSync(dir, { recursive: true, force: true });
  const { spawnSync } = await import("node:child_process");
  const pwfile = path.resolve(".pgdata-pw");
  fs.writeFileSync(pwfile, "postgres\n");
  try {
    const r = spawnSync(
      initdb,
      [`--pgdata=${path.resolve(".pgdata")}`, "--auth=scram-sha-256", "--username=postgres", `--pwfile=${pwfile}`, "--encoding=UTF8", "--locale=C"],
      { stdio: "inherit" },
    );
    if (r.status !== 0) throw new Error(`initdb failed (exit ${r.status})`);
  } finally {
    fs.rmSync(pwfile, { force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
