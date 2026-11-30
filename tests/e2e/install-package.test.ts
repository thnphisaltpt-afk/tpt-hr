import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Client } from "./client";

/** Names in a ZIP's central directory (enough to check what the package contains). */
function zipNames(buf: Buffer) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    const n = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30);
    const comment = buf.readUInt16LE(p + 32);
    names.push(buf.subarray(p + 46, p + 46 + n).toString("utf8"));
    p += 46 + n + extra + comment;
  }
  return names;
}

describe("install package for moving the main server", () => {
  it("only administrators can download it; it holds the program, the setup scripts and a fresh backup — no secrets or caches", async () => {
    const [admin, employee] = await Promise.all([Client.login("admin"), Client.login("employee")]);
    expect((await employee.raw("/api/install-package")).status).toBe(403);

    const res = await admin.raw("/api/install-package");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toMatch(/EquipManage-install-\d{8}\.zip/);
    const buf = Buffer.from(await res.arrayBuffer());
    const names = zipNames(buf);
    for (const must of ["EquipManage/package.json", "EquipManage/ติดตั้งครั้งแรก.bat", "EquipManage/เปิดระบบ.bat", "EquipManage/ปิดระบบ.bat", "EquipManage/prisma/schema.prisma", "EquipManage/scripts/create-shortcuts.ps1"]) {
      expect(names, must).toContain(must);
    }
    expect(names.filter((n) => /^EquipManage\/ข้อมูลสำรอง\/backup-.*\.json\.gz$/.test(n))).toHaveLength(1);
    expect(names.some((n) => /node_modules|\/\.next|\/\.pgdata|^EquipManage\/\.env$|\/backups\//.test(n))).toBe(false);
    if (process.env.SCREENSHOT_DIR) writeFileSync(path.join(process.env.SCREENSHOT_DIR, "install-package.zip"), buf);
  }, 120_000);
});
