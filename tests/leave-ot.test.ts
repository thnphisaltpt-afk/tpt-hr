import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { leaveSplit, otAmount, otHours, otUnits } from "@/lib/ot";
import { cancelLeave, createLeave, createOt, decideLeave, decideOt, leaveBalance, otFigures } from "@/services/requests";
import { actors, makeEmployee, resetDb } from "./helpers";

describe("OT and leave rules (same as the old HR app)", () => {
  it("OT hours take out lunch; past midnight counts straight", () => {
    expect(otHours("17:00", "20:00")).toBe(3);
    expect(otHours("08:00", "17:00")).toBe(8);
    expect(otHours("20:00", "05:00")).toBe(9);
  });
  it("company แรง table: work day and day off", () => {
    const wd = (end: string) => otUnits({ start: "17:00", end, isWorkday: true });
    expect([wd("19:00"), wd("20:00"), wd("22:00"), wd("00:00"), wd("02:00"), wd("08:00")]).toEqual([0, 0.5, 1, 1.5, 2, 3]);
    expect(otUnits({ start: "00:00", end: "08:00", isWorkday: true })).toBe(1.5);
    expect(otUnits({ start: "17:00", end: "20:00", isWorkday: false })).toBe(1);
    expect(otUnits({ start: "17:00", end: "00:00", isWorkday: false })).toBe(2);
    expect(otUnits({ start: "17:00", end: "22:00", isWorkday: false })).toBe(2); // notice: 17:00–22:00 = 2 แรง
    expect(otUnits({ start: "17:00", end: "21:00", isWorkday: false })).toBe(1);
    expect(otUnits({ start: "17:00", end: "02:00", isWorkday: false })).toBe(2 + (2 / 8) * 1.5);
    expect(otUnits({ start: "17:00", end: "02:00", isWorkday: false, nextIsPublicHoliday: true })).toBe(2.5);
  });
  it("OT amount: units × day wage, hours × hourly × multiplier, or a flat amount", () => {
    const base = { hours: 3, units: 0.5, payType: "DAILY" as const, payRate: 600 };
    expect(otAmount({ ...base, payMode: "UNITS" })).toBe(300);
    expect(otAmount({ ...base, payMode: "MULTIPLIER", multiplier: 1.5 })).toBe(337.5);
    expect(otAmount({ ...base, payMode: "FIXED", fixedAmount: 250 })).toBe(250);
    expect(otAmount({ ...base, payMode: "UNITS", payType: "MONTHLY", payRate: 15000 })).toBe(250);
  });
  it("paid leave allowance is used up in date order across the year", () => {
    const L = [
      { type: "ลากิจ", fromDate: "2026-02-03", days: 2 },
      { type: "ลากิจ", fromDate: "2026-11-10", days: 2 },
      { type: "วันพัก", fromDate: "2026-11-11", days: 1 },
    ];
    expect(leaveSplit(L, "2026-11")).toEqual({ paid: 1, unpaid: 1 });
    expect(leaveSplit(L, "2026-02")).toEqual({ paid: 2, unpaid: 0 });
  });
});

describe("requests and approval", () => {
  let a: Awaited<ReturnType<typeof actors>>;
  beforeEach(async () => {
    await resetDb();
    a = await actors();
  });
  const link = async (username: keyof typeof a) => {
    const e = await makeEmployee({ payType: "DAILY", payRate: 600 });
    await prisma.employee.update({ where: { id: e.id }, data: { userId: a[username].id } });
    return e;
  };

  it("own leave waits for someone else; work days skip Sundays and holidays", async () => {
    await link("employee");
    await prisma.holiday.create({ data: { date: new Date("2026-12-07T00:00:00Z"), name: "ชดเชยวันพ่อ" } });
    const r = await createLeave(a.employee, { type: "ลาพักร้อน", fromDate: "2026-12-05", toDate: "2026-12-08" });
    expect(r.status).toBe("PENDING");
    expect(Number(r.days)).toBe(2); // Sat 5, (Sun 6 off), (Mon 7 holiday), Tue 8
    expect(r.docNo).toMatch(/^LV-2026-0001$/);
    await expect(createLeave(a.employee, { type: "ลากิจ", fromDate: "2026-12-08", toDate: "2026-12-08" })).rejects.toMatchObject({ code: "LEAVE_OVERLAP" });
    await decideLeave(a.supervisor, r.id, { approve: true });
    expect((await leaveBalance(r.employeeId, 2026)).find((b) => b.type === "ลาพักร้อน")).toMatchObject({ used: 2, left: 4 });
  });

  it("nobody approves their own leave or OT", async () => {
    await link("supervisor");
    const lv = await createLeave(a.supervisor, { type: "ลาป่วย", fromDate: "2026-12-01", toDate: "2026-12-01" });
    expect(lv.status).toBe("PENDING");
    await expect(decideLeave(a.supervisor, lv.id, { approve: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const ot = await createOt(a.supervisor, { workDate: "2026-12-01", startTime: "17:00", endTime: "20:00" });
    await expect(decideOt(a.supervisor, ot.id, { approve: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await decideOt(a.hr, ot.id, { approve: false, note: "ไม่ได้สั่ง" });
    expect((await prisma.otRequest.findUniqueOrThrow({ where: { id: ot.id } })).status).toBe("REJECTED");
    await expect(decideOt(a.hr, ot.id, { approve: true })).rejects.toMatchObject({ code: "NOT_PENDING" });
  });

  it("HR recording for someone else is approved at once; employees cannot record for others", async () => {
    const e = await makeEmployee({ payType: "DAILY", payRate: 600 });
    const ot = await createOt(a.hr, { employeeId: e.id, workDate: "2026-11-30", startTime: "17:00", endTime: "22:00" });
    expect(ot).toMatchObject({ status: "APPROVED", startTime: "17:00" });
    expect(Number(ot.hours)).toBe(5);
    await expect(createOt(a.employee, { employeeId: e.id, workDate: "2026-11-30", startTime: "18:00", endTime: "20:00" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const [f] = await otFigures([{ ...ot, employee: { payType: "DAILY", payRate: e.payRate } }], true);
    expect(f).toMatchObject({ units: 1, amount: 600 });
  });

  it("the requester can withdraw while it waits, not after", async () => {
    await link("employee");
    const r = await createLeave(a.employee, { type: "ลากิจ", fromDate: "2026-12-02", toDate: "2026-12-02" });
    await decideLeave(a.hr, r.id, { approve: true });
    await expect(cancelLeave(a.employee, r.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await cancelLeave(a.hr, r.id);
    expect((await prisma.leaveRecord.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("CANCELLED");
  });
});
