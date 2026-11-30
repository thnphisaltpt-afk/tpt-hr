import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { assertCan, type Actor } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { zipFiles } from "@/lib/zip";
import { backupDir, createBackup } from "./backup";

/**
 * Install package for moving the main server to another PC: the program sources + a fresh backup in "ข้อมูลสำรอง",
 * which ติดตั้งครั้งแรก.bat restores. Contains company data and password hashes, so only backup:manage may download it.
 */
const SKIP_DIRS = new Set(["node_modules", ".next", ".next-e2e", ".next-verify", ".next-debug", ".pgdata", "backups", "uploads", ".claude", ".git", "ข้อมูลสำรอง", "demo"]);
const SKIP_FILES = new Set([".env", "tsconfig.tsbuildinfo", "tsconfig.typecheck.tsbuildinfo", "autostart.log"]);

async function collect(root: string, rel = ""): Promise<{ name: string; data: Buffer; modified: Date }[]> {
  const out: { name: string; data: Buffer; modified: Date }[] = [];
  for (const e of await readdir(path.join(root, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name) && !e.name.startsWith(".pgdata") && !e.name.startsWith(".next")) out.push(...(await collect(root, r)));
    } else if (e.isFile() && !SKIP_FILES.has(e.name)) {
      const full = path.join(root, r);
      out.push({ name: `EquipManage/${r}`, data: await readFile(full), modified: (await stat(full)).mtime });
    }
  }
  return out;
}

export async function buildInstallPackage(actor: Actor) {
  assertCan(actor, "backup:manage");
  const backup = await createBackup(actor);
  const root = process.cwd();
  const files = (await collect(root)).filter((f) => !/^EquipManage\/งานค้าง/.test(f.name));
  const bytes = await readFile(path.join(backupDir(), backup.fileName));
  files.push({ name: `EquipManage/ข้อมูลสำรอง/${backup.fileName}`, data: bytes, modified: new Date() });
  const zip = zipFiles(files);
  const stamp = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");
  const fileName = `EquipManage-install-${stamp}.zip`;
  await prisma.$transaction((tx) =>
    writeAudit(tx, actor, { action: "EXPORT", module: "backup", refDocNo: fileName, note: `ดาวน์โหลดไฟล์ติดตั้ง (${files.length} ไฟล์, ข้อมูล ${backup.fileName})` }),
  );
  return { fileName, zip };
}
