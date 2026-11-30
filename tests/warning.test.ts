import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { dayOf } from "@/lib/workday";
import { acknowledgeWarning, cancelWarning, issueWarning, lettersInPastYear, warningSuggestions } from "@/services/warning";
import { suggestedLevel, suspension } from "@/lib/warning";
import { actors, makeEmployee, resetDb } from "./helpers";

describe("warning letters", () => {
  let a: Awaited<ReturnType<typeof actors>>;
  beforeEach(async () => {
    await resetDb();
    a = await actors();
  });
  const base = (employeeId: string, date: string, level: 1 | 2 | 3 = 1) => ({ employeeId, issuedByName: "HR", date, type: "มาสาย/ขาดงานบ่อย" as const, level, details: "มาสาย" });

  it("next level counts letters still in force (one year), cancelled ones excluded; at most 3", async () => {
    const e = await makeEmployee();
    expect(suggestedLevel(0)).toBe(1);
    expect(suggestedLevel(5)).toBe(3);
    await issueWarning(a.hr, base(e.id, "2025-10-01"));
    const w = await issueWarning(a.hr, base(e.id, "2026-06-01"));
    await issueWarning(a.hr, base(e.id, "2026-07-01", 2));
    expect(await lettersInPastYear(e.id, "2026-11-30")).toBe(2);
    await cancelWarning(a.hr, w.id);
    expect(await lettersInPastYear(e.id, "2026-11-30")).toBe(1);
  });

  it("numbers by year; level 3 records the suspension", async () => {
    const e = await makeEmployee();
    const r = await issueWarning(a.hr, { ...base(e.id, "2026-11-30", 3), suspendDays: 3, suspendFrom: "2026-12-01" });
    expect(r.docNo).toBe("WRN-2026-0001");
    const w = await prisma.warningLetter.findUniqueOrThrow({ where: { id: r.id } });
    expect(w.levelText).toBe("ครั้งที่ 3 – พักงาน 3 วัน");
    expect(w.suspendTo).toEqual(dayOf("2026-12-03"));
    expect(suspension("2026-12-01", 3).back).toBe("2026-12-04");
    await expect(issueWarning(a.hr, base(e.id, "2026-11-30", 3))).rejects.toThrow();
  });

  it("the employee signs for their own; refusing needs HR and a witness; others cannot", async () => {
    const e = await makeEmployee();
    await prisma.employee.update({ where: { id: e.id }, data: { userId: a.employee.id } });
    const w1 = await issueWarning(a.hr, base(e.id, "2026-11-30"));
    await expect(acknowledgeWarning(a.accounting, w1.id, {})).rejects.toThrow();
    await acknowledgeWarning(a.employee, w1.id, {});
    expect((await prisma.warningLetter.findUniqueOrThrow({ where: { id: w1.id } })).status).toBe("ACKNOWLEDGED");
    const w2 = await issueWarning(a.hr, base(e.id, "2026-11-30"));
    await expect(acknowledgeWarning(a.hr, w2.id, { refused: true })).rejects.toThrow("พยาน");
    await acknowledgeWarning(a.hr, w2.id, { refused: true, witness: "นายพยาน" });
    expect((await prisma.warningLetter.findUniqueOrThrow({ where: { id: w2.id } })).status).toBe("REFUSED");
  });

  it("suggests a letter after 3 late arrivals in the month, until one answers it", async () => {
    const e = await makeEmployee();
    for (const d of ["2026-11-02", "2026-11-03", "2026-11-04"])
      await prisma.timeLog.create({ data: { employeeId: e.id, workDate: dayOf(d), kind: "IN", time: "08:40", status: "มาสาย", method: "MANUAL", scannedAt: new Date(`${d}T01:40:00Z`) } });
    const now = new Date("2026-11-30T03:00:00Z");
    const s = await warningSuggestions(a.hr, { now });
    expect(s.map((x) => x.reason)).toEqual(["มาสาย 3 ครั้งในเดือนนี้ (หลัง 08:15 น.)"]);
    await issueWarning(a.hr, { ...base(e.id, "2026-11-30"), alertKey: s[0].key });
    expect(await warningSuggestions(a.hr, { now })).toEqual([]);
  });
});
