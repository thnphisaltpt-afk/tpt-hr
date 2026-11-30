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
  console.log(`PostgreSQL running: postgresql://postgres:postgres@localhost:${port}/${process.env.LOCAL_PG_DB ?? "tpthr"}  (Ctrl+C to stop)`);
  const stop = async () => {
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
  const { initdb } = (await import(winPkg)) as { initdb: string };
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
