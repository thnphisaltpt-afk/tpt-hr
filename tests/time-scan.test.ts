import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { clock, daySheet, deleteLog, bulkClockOut } from "@/services/time";
import { registerDevice, scanBadge, setDeviceActive } from "@/services/scan";
import { createEmployee, getEmployee, reissueQr, resignEmployee } from "@/services/employee";
import { actors, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
let siteId: string;
/** 2026-11-30 at a Bangkok wall-clock time. */
const at = (hhmm: string, ymd = "2026-11-30") => new Date(`${ymd}T${hhmm}:00+07:00`);

beforeEach(async () => {
  await resetDb();
  a = await actors();
  siteId = (await prisma.site.create({ data: { code: "FA", name: "โรงงานทดสอบ", latitude: 13.7, longitude: 100.5, radiusM: 300 } })).id;
});

async function person(name = "ทดสอบ สแกน") {
  const e = await createEmployee(a.hr, { fullName: name, payType: "DAILY", payRate: 400, siteId });
  return e;
}

describe("clock in/out", () => {
  it("own clock-in uses the server time; late after grace; GPS outside the radius is recorded", async () => {
    const e = await person();
    await prisma.employee.update({ where: { id: e.id }, data: { userId: a.employee.id } });
    const r = await clock(a.employee, { kind: "IN", latitude: 13.71, longitude: 100.5 }, { now: at("08:20") });
    expect(r).toMatchObject({ time: "08:20", status: "มาสาย", workDate: "2026-11-30", outsideRadius: true });
    expect(r.siteName).toMatch(/^นอกพื้นที่ \(ห่าง \d+ ม\.\)$/);
    await expect(clock(a.employee, { kind: "IN" }, { now: at("08:21") })).rejects.toMatchObject({ code: "ALREADY_CLOCKED" });
  });

  it("an employee cannot clock for others, backdate or set work units; time:write can", async () => {
    const e = await person();
    await expect(clock(a.employee, { employeeId: e.id, kind: "IN" }, { now: at("08:00") })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const r = await clock(a.supervisor, { employeeId: e.id, kind: "IN", workDate: "2026-11-28", time: "07:55", workUnits: 1.5 }, { now: at("09:00") });
    expect(r.status).toBe("ปกติ");
    expect((await prisma.timeLog.findUniqueOrThrow({ where: { id: r.id } })).workUnits?.toString()).toBe("1.5");
    await expect(clock(a.supervisor, { employeeId: e.id, kind: "IN", workDate: "2026-12-01", time: "08:00" }, { now: at("09:00") })).rejects.toThrow("ล่วงหน้า");
  });

  it("clock-out needs a clock-in and must be after it (except a night shift)", async () => {
    const e = await person();
    await expect(clock(a.hr, { employeeId: e.id, kind: "OUT", workDate: "2026-11-29", time: "17:00" }, { now: at("09:00") })).rejects.toThrow("ยังไม่มีการลงเวลาเข้างาน");
    await clock(a.hr, { employeeId: e.id, kind: "IN", workDate: "2026-11-29", time: "20:00", reason: "กะกลางคืน" }, { now: at("09:00") });
    const out = await clock(a.hr, { employeeId: e.id, kind: "OUT", workDate: "2026-11-29", time: "05:00" }, { now: at("09:00") });
    expect(out.status).toBe("ปกติ");
    const sheet = await daySheet(a.hr, "2026-11-29", { now: at("09:00") });
    expect(sheet.rows.find((r) => r.employee.id === e.id)?.hours).toBe(9);
  });

  it("bulk clock-out skips people without a clock-in and reports them", async () => {
    const [x, y] = [await person("คนที่ หนึ่ง"), await person("คนที่ สอง")];
    await clock(a.hr, { employeeId: x.id, kind: "IN", workDate: "2026-11-30", time: "08:00" }, { now: at("17:30") });
    const r = await bulkClockOut(a.supervisor, { employeeIds: [x.id, y.id], workDate: "2026-11-30", time: "17:00" }, { now: at("17:30") });
    expect(r.done.map((d) => d.employee.id)).toEqual([x.id]);
    expect(r.skipped).toHaveLength(1);
  });

  it("deleting a clock-in also deletes that day's clock-out, and is audit-logged", async () => {
    const e = await person();
    const i = await clock(a.hr, { employeeId: e.id, kind: "IN", workDate: "2026-11-27", time: "08:00" }, { now: at("09:00") });
    await clock(a.hr, { employeeId: e.id, kind: "OUT", workDate: "2026-11-27", time: "17:00" }, { now: at("09:00") });
    expect((await deleteLog(a.hr, i.id)).deleted).toBe(2);
    expect(await prisma.auditLog.count({ where: { module: "time", action: "DELETE" } })).toBe(1);
  });
});

describe("QR scanners", () => {
  it("a registered device scans a badge in, then out; repeats and other badges are refused", async () => {
    const e = await person();
    const badge = `HRQR|${e.code}|${e.qrKey}`;
    const dev = await registerDevice(a.hr, { name: "แท็บเล็ตหน้าประตู", siteId });
    const r1 = await scanBadge(dev.token, { raw: badge }, at("07:50"));
    expect(r1).toMatchObject({ outcome: "ok", kind: "IN", time: "07:50" });
    expect((await scanBadge(dev.token, { raw: badge }, at("07:50"))).message).toContain("สแกนซ้ำ");
    expect((await scanBadge(dev.token, { raw: badge }, at("09:00"))).message).toContain("เข้างานวันนี้แล้ว");
    expect((await scanBadge(dev.token, { raw: badge }, at("17:02"))).kind).toBe("OUT");
    expect((await scanBadge(dev.token, { raw: badge }, at("04:00", "2026-12-01"))).message).toContain("นอกเวลาสแกน");
    expect((await scanBadge(dev.token, { raw: "HRQR|NOPE|x" }, at("08:00"))).outcome).toBe("bad");
    const log = await prisma.timeLog.findFirstOrThrow({ where: { employeeId: e.id, kind: "IN" } });
    expect(log).toMatchObject({ method: "QR", createdById: null });
    expect(log.deviceId).toBe(dev.id);
  });

  it("two scanners reading the same badge at the same moment record one clock-in", async () => {
    const e = await person();
    const badge = `HRQR|${e.code}|${e.qrKey}`;
    const d1 = await registerDevice(a.hr, { name: "เครื่อง 1", siteId });
    const d2 = await registerDevice(a.hr, { name: "เครื่อง 2", siteId });
    const results = await Promise.all([scanBadge(d1.token, { raw: badge }, at("07:45")), scanBadge(d2.token, { raw: badge }, at("07:45"))]);
    expect(results.filter((r) => r.outcome === "ok")).toHaveLength(1);
    expect(await prisma.timeLog.count({ where: { employeeId: e.id } })).toBe(1);
  });

  it("a reissued badge stops at once; an old-style badge with the kept key works", async () => {
    const e = await person();
    const dev = await registerDevice(a.hr, { name: "เครื่อง", siteId });
    await prisma.employee.update({ where: { id: e.id }, data: { qrKey: "7kt4mokqo6" } }); // key carried over from the old app
    expect((await scanBadge(dev.token, { raw: `HRQR|${e.code}|7kt4mokqo6` }, at("07:40"))).outcome).toBe("ok");
    await reissueQr(a.hr, e.id);
    expect((await scanBadge(dev.token, { raw: `HRQR|${e.code}|7kt4mokqo6` }, at("17:00"))).message).toContain("ถูกยกเลิก");
  });

  it("offline-queued scans keep the time they were read; a revoked device or unknown token is refused", async () => {
    const e = await person();
    const dev = await registerDevice(a.hr, { name: "เครื่อง", siteId });
    const r = await scanBadge(dev.token, { raw: `HRQR|${e.code}|${e.qrKey}`, queued: true, scannedAt: at("07:58").toISOString() }, at("09:30"));
    expect(r).toMatchObject({ outcome: "ok", time: "07:58" });
    await setDeviceActive(a.hr, dev.id, false);
    await expect(scanBadge(dev.token, { raw: "x" }, at("10:00"))).rejects.toMatchObject({ code: "DEVICE_NOT_REGISTERED" });
    await expect(scanBadge("not-a-token", { raw: "x" }, at("10:00"))).rejects.toMatchObject({ code: "DEVICE_NOT_REGISTERED" });
  });

  it("a scanner's clock that is off is measured (it still records the server's time)", async () => {
    const e = await person();
    const dev = await registerDevice(a.hr, { name: "เครื่อง", siteId });
    const r = await scanBadge(dev.token, { raw: `HRQR|${e.code}|${e.qrKey}`, scannedAt: at("08:10").toISOString() }, at("07:55"));
    expect(r.time).toBe("07:55");
    expect((await prisma.scanDevice.findUniqueOrThrow({ where: { id: dev.id } })).clockSkewS).toBe(900);
  });
});

describe("employees", () => {
  it("personal details and pay are hidden from roles that may not see them", async () => {
    const e = await createEmployee(a.hr, { fullName: "ข้อมูล ส่วนตัว", payType: "MONTHLY", payRate: 20000, nationalId: "1234567890123", phone: "0800000000" });
    expect((await getEmployee(a.hr, e.id)).nationalId).toBe("1234567890123");
    const sup = await getEmployee(a.supervisor, e.id);
    expect(sup).toMatchObject({ nationalId: null, phone: null, payRate: null });
    await expect(getEmployee(a.employee, e.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("codes continue from the last one; resigning closes the account and stops scanning", async () => {
    const x = await createEmployee(a.hr, { fullName: "คน แรก", payType: "DAILY", payRate: 400 });
    const y = await createEmployee(a.hr, { fullName: "คน สอง", payType: "DAILY", payRate: 400 });
    expect([x.code, y.code]).toEqual(["EMP001", "EMP002"]);
    await prisma.employee.update({ where: { id: y.id }, data: { userId: a.employee.id } });
    await resignEmployee(a.hr, y.id, { endDate: "2026-11-30" });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: a.employee.id } })).isActive).toBe(false);
    const dev = await registerDevice(a.hr, { name: "เครื่อง", siteId });
    expect((await scanBadge(dev.token, { raw: `HRQR|${y.code}|${y.qrKey}` }, at("08:00"))).outcome).toBe("bad");
  });
});
