import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { monthGrid, setCell } from "@/services/attendance";
import { clock } from "@/services/time";
import { actors, makeEmployee, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
const day = (s: string) => new Date(`${s}T00:00:00Z`);
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

describe("attendance table", () => {
  it("ticks become clock-ins or leave and show in the month", async () => {
    const e = await makeEmployee();
    await setCell(a.hr, { employeeId: e.id, date: "2026-11-02", mark: "PRESENT" });
    await setCell(a.hr, { employeeId: e.id, date: "2026-11-03", mark: "LATE", time: "08:40" });
    await setCell(a.hr, { employeeId: e.id, date: "2026-11-04", mark: "SICK" });
    const g = await monthGrid(a.hr, "2026-11", { now: new Date("2026-11-30T03:00:00Z") });
    const cells = g.rows.find((r) => r.employee.id === e.id)!.cells;
    expect(cells.slice(1, 4).map((c) => c.code)).toEqual(["✓", "ส", "ป"]);
    expect(cells[0].tone).toBe("off"); // 1 Nov 2026 is a Sunday
    expect(g.rows[0].totals).toMatchObject({ worked: 2, late: 1, leave: 1 });
  });

  it("taking one day out of a longer leave splits it", async () => {
    const e = await makeEmployee();
    await prisma.leaveRecord.create({ data: { employeeId: e.id, type: "ลาพักร้อน", fromDate: day("2026-11-10"), toDate: day("2026-11-14"), days: 5 } });
    await setCell(a.hr, { employeeId: e.id, date: "2026-11-12", mark: "PRESENT" });
    const leaves = await prisma.leaveRecord.findMany({ where: { employeeId: e.id }, orderBy: { fromDate: "asc" } });
    expect(leaves.map((l) => `${l.fromDate.toISOString().slice(8, 10)}-${l.toDate.toISOString().slice(8, 10)}:${l.days}`)).toEqual(["10-11:2", "13-14:2"]);
  });

  it("real scans are only replaced after confirming; permissions are split between time and leave", async () => {
    const e = await makeEmployee();
    await clock(a.hr, { employeeId: e.id, kind: "IN", workDate: "2026-11-05", time: "07:55" }, { now: new Date("2026-11-30T03:00:00Z") });
    await expect(setCell(a.hr, { employeeId: e.id, date: "2026-11-05", mark: "ABSENT" })).rejects.toMatchObject({ code: "NEEDS_CONFIRM" });
    await setCell(a.hr, { employeeId: e.id, date: "2026-11-05", mark: "ABSENT", confirm: true });
    expect(await prisma.timeLog.count({ where: { employeeId: e.id } })).toBe(0);
    await expect(setCell(a.accounting, { employeeId: e.id, date: "2026-11-06", mark: "PRESENT" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setCell(a.employee, { employeeId: e.id, date: "2026-11-06", mark: "SICK" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
