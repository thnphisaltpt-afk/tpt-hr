import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { login } from "@/lib/auth/session";
import { importLegacy } from "../scripts/import-legacy";

/**
 * Import from the old single-file HR app, with a small made-up hr-data.json (no real person's data).
 * The real file is never part of the repository.
 */
const tmp = mkdtempSync(path.join(os.tmpdir(), "hr-import-"));
process.env.UPLOAD_DIR = path.join(tmp, "uploads");
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const oldHash = (pw: string) => createHash("sha256").update(`hr:${pw}`, "utf8").digest("hex");
const JPEG = "data:image/jpeg;base64," + Buffer.from("ffd8ffe000104a46494600010100000100010000ffd9", "hex").toString("base64");

function fixture() {
  const app = {
    emps: [
      { id: 2, code: "EMP002", name: "นางสาวทดสอบ หนึ่ง", pos: "Hr", dept: "ธุรการออฟฟิศ", type: "M", pay: 15000, allow: 0, dil: 0, site: "HQ", nid: "", bd: "1990-01-02", hire: "2024-02-13", tel: "", addr: "", img: { photo: JPEG }, imgm: { photo: { name: "me.jpg" } }, qk: "abcde12345", files: [{ id: 9, name: "app.jpg", data: JPEG, cat: "app" }], noSso: "" },
      { id: 3, code: "EMP003", name: "นายสมมติ สอง", pos: "ช่างเชื่อม", dept: "Site Construction", type: "D", pay: 600, allow: 0, dil: 0, site: "FA", nid: "", bd: "", hire: "", tel: "", addr: "", img: {}, imgm: {}, qk: "zzzzz99999", files: [], noSso: "ไม่เข้าประกันสังคม" },
    ],
    sites: {
      HQ: { n: "สำนักงานทดสอบ", r: 150, start: "08:00", end: "16:45", grace: 15, wt1650: 1, lat: 13.7, lng: 100.5 },
      FA: { n: "โรงงานทดสอบ", r: 300, start: "08:00", end: "16:45", grace: 15, wt1650: 1, lat: "", lng: "" },
    },
    logs: [
      { id: 1793613614917, eid: 3, t: "IN", d: "2026-11-02", time: "07:55", site: "โรงงานทดสอบ", scan: "QR Code", st: "ปกติ", lat: "", lng: "" },
      { id: 1793613614918, eid: 3, t: "OUT", d: "2026-11-02", time: "17:00", site: "ไซต์เก่า", scan: "GPS (แก้ไขโดย mintt)", st: "ปกติ", lat: 13.1, lng: 100.2, rg: 1.5 },
    ],
    leave: [{ id: 1793756974244, eid: 3, t: "ลาป่วย", from: "2026-11-04", to: "2026-11-04", days: 1, note: "" }],
    hol: [{ d: "2026-12-05", n: "วันพ่อแห่งชาติ" }],
    warns: [{ id: 1793675228346, no: "WRN-2026-0001", eid: 3, by: "หัวหน้า", date: "2026-11-03", type: "มาสาย", lvn: 1, lv: "ครั้งที่ 1", inc: "2026-11-03", det: "ทดสอบ", st: "ACK", ack: "2026-11-03" }],
    dh: [{ id: 1793957262644, no: "HR-2569-0007", t: "ใบสมัครงาน", eid: 0, name: "ผู้สมัคร ทดสอบ", date: "6 พฤศจิกายน 2569", snap: { nName: "ผู้สมัคร ทดสอบ" } }],
    org: [
      { id: 100, c: "m", t: "ผู้จัดการ", eid: 2, nm: "", p: 0, tel: "", mail: "", note: "", img: JPEG },
      { id: 101, c: "m", t: "ช่าง", eid: 3, nm: "", p: 100, tel: "", mail: "", note: "" },
    ],
    sched: { "3|2026-11-07": "HQ" },
    pov: { "2026-11|1|3": { otAmt: 100, _by: "x", _at: "2026-11-27T02:41:43.360Z" } },
    wsh: { "2026-10|2": { r: { 3: { days: 9 } }, pay: "2026-11-16" } },
    arch: { "2026-10": { v: 2, at: "2026-11-09T07:23:28.149Z", by: "mintt", n: 1, rows: [{ id: 3 }], orig: [{ id: 3 }] } },
    jobs: [{ id: 1001, name: "งานทดสอบ", d1: "2026-10-30", d2: "2026-11-01", mul: { n: 1 }, rows: [], exp: [] }],
    zones: [{ n: "สำนักงาน", c: "#2563eb" }],
    docs: { 2: [0, 0, 0] },
    scanWin: { on: 1, inF: "05:00", inT: "11:59", outF: "12:00", outT: "23:59" },
    payDay: { start: "08:00", end: "17:00" },
    fund: { on: 1, start: "2027-01-01", step: "2031-10-01", r1: 0.25, r2: 0.5 },
    wkoff: [0],
    ots: [],
    adv: [],
    trn: [],
  };
  const users = [
    { u: "mintt", n: "ผู้ดูแล ระบบเดิม", h: oldHash("oldpass1"), role: "HR", builtin: 1 },
    { u: "somsom", n: "สมมติ สอง", h: oldHash("รหัสเก่า99"), role: "EMPLOYEE", perm: ["qr", "ot", "lv", "hol"] },
    { u: "newbie", n: "รอ อนุมัติ", h: oldHash("x"), role: "EMPLOYEE", st: "P", req: "2026-11-20" },
  ];
  const file = path.join(tmp, `hr-data-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(file, JSON.stringify({ hrapp: JSON.stringify(app), hrusers: JSON.stringify(users) }));
  return file;
}

async function emptyDb() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
}

beforeEach(emptyDb);

describe("import from the old HR app", () => {
  it("imports everything, keeps QR keys, and every count matches", async () => {
    const r = await importLegacy(fixture(), { reportFile: false });
    for (const [k, [want, got]] of Object.entries(r.counts)) expect(got, k).toBe(want);

    const b = await prisma.employee.findUniqueOrThrow({ where: { code: "EMP003" }, include: { site: true, department: true, user: true } });
    expect(b.qrKey).toBe("zzzzz99999"); // the badge "HRQR|EMP003|zzzzz99999" keeps working
    expect(b.payType).toBe("DAILY");
    expect(b.noSocialSecurity).toBe(true);
    expect(b.site?.code).toBe("FA");
    expect(b.user?.username).toBe("somsom"); // linked by name, title ignored
    const a = await prisma.employee.findUniqueOrThrow({ where: { code: "EMP002" } });
    expect(a.photoId).not.toBeNull();
    expect(await prisma.attachment.count({ where: { module: "employee", refId: a.id } })).toBe(2);

    const logs = await prisma.timeLog.findMany({ orderBy: { time: "asc" } });
    expect(logs.map((l) => l.method)).toEqual(["QR", "GPS"]);
    expect(logs[0].siteId).not.toBeNull();
    expect(logs[1]).toMatchObject({ siteId: null, siteName: "ไซต์เก่า", note: "แก้ไขโดย mintt" });
    expect(logs[1].workUnits?.toString()).toBe("1.5");

    expect((await prisma.hrDocument.findFirstOrThrow()).date.toISOString().slice(0, 10)).toBe("2026-11-06");
    const boss = await prisma.orgNode.findFirstOrThrow({ where: { title: "ผู้จัดการ" }, include: { children: true } });
    expect(boss.children).toHaveLength(1);
    expect(boss.photoId).not.toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { username: "newbie" } })).isActive).toBe(false);
    const roles = await prisma.userRole.findMany({ include: { user: true, role: true } });
    expect(Object.fromEntries(roles.map((x) => [x.user.username, x.role.code]))).toEqual({ mintt: "ADMIN", somsom: "EMPLOYEE", newbie: "EMPLOYEE" });
    // Document numbers continue after the highest one used.
    expect((await prisma.documentSequence.findMany({ orderBy: { docType: "asc" } })).map((s) => `${s.docType}:${s.lastNumber}`)).toEqual(["EMP:3", "HR:7", "WRN:1"]);
  });

  it("old passwords sign in once, then the account is moved to bcrypt", async () => {
    await importLegacy(fixture(), { reportFile: false });
    await expect(login("somsom", "ผิด", {})).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await login("somsom", "รหัสเก่า99", {});
    const u = await prisma.user.findUniqueOrThrow({ where: { username: "somsom" } });
    expect(u.legacyPasswordHash).toBeNull();
    expect(u.passwordHash.startsWith("$2")).toBe(true);
    await login("somsom", "รหัสเก่า99", {}); // still the same password, now checked with bcrypt
    await expect(login("newbie", "x", {})).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" }); // sign-up not approved yet
  });

  it("dry run saves nothing; a second import into a filled database is refused", async () => {
    const file = fixture();
    const r = await importLegacy(file, { dryRun: true, reportFile: false });
    expect(r.counts.employees).toEqual([2, 2]);
    expect(await prisma.employee.count()).toBe(0);
    expect(await prisma.attachment.count()).toBe(0);

    await importLegacy(file, { reportFile: false });
    await expect(importLegacy(file, { reportFile: false })).rejects.toThrow("มีพนักงานอยู่แล้ว");
    expect(await prisma.employee.count()).toBe(2);
  });

  it("a reference to an employee who is not on file stops the whole import", async () => {
    const file = fixture();
    const { readFileSync } = await import("node:fs");
    const outer = JSON.parse(readFileSync(file, "utf8"));
    const app = JSON.parse(outer.hrapp);
    app.leave.push({ id: 5, eid: 999, t: "ลากิจ", from: "2026-11-05", to: "2026-11-05", days: 1 });
    writeFileSync(file, JSON.stringify({ ...outer, hrapp: JSON.stringify(app) }));
    await expect(importLegacy(file, { reportFile: false })).rejects.toThrow("id 999");
    expect(await prisma.employee.count()).toBe(0);
    expect(await prisma.timeLog.count()).toBe(0);
  });
});
