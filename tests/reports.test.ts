import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { dayOf } from "@/lib/workday";
import { createTraining } from "@/services/training";
import { REPORTS, runReport, visibleReports } from "@/services/reports";
import { actors, makeEmployee, resetDb } from "./helpers";

describe("reports", () => {
  let a: Awaited<ReturnType<typeof actors>>;
  beforeEach(async () => {
    await resetDb();
    a = await actors();
  });
  const now = new Date("2026-11-30T05:00:00Z");

  it("every report runs for HR and returns rows that fit its columns", async () => {
    await makeEmployee();
    for (const r of REPORTS) {
      const rep = await runReport(a.admin, r.key, { month: "2026-11", year: 2026, now });
      for (const row of rep.rows) expect(row).toHaveLength(rep.columns.length);
      if (rep.totals) expect(rep.totals).toHaveLength(rep.columns.length);
    }
  });

  it("leave: approved days per type and what goes over the paid allowance", async () => {
    const e = await makeEmployee();
    await prisma.leaveRecord.create({ data: { docNo: "LV-1", employeeId: e.id, type: "ลากิจ", fromDate: dayOf("2026-03-02"), toDate: dayOf("2026-03-06"), days: 5, status: "APPROVED" } });
    const rep = await runReport(a.admin, "leave", { year: 2026, now });
    const row = rep.rows.find((r) => r[0] === e.code)!;
    const col = rep.columns.findIndex((c) => c.header.startsWith("ลากิจ"));
    expect(row[col]).toBe(5);
    expect(row.at(-1)).toBe("ลากิจ เกิน 2 วัน");
  });

  it("certificate expiry lists expired and soon-to-expire, renewed ones left out", async () => {
    const [e1, e2] = [await makeEmployee(), await makeEmployee()];
    await createTraining(a.hr, { employeeIds: [e1.id, e2.id], course: "รถยก", date: "2024-01-10", expiryDate: "2026-12-20" });
    await createTraining(a.hr, { employeeIds: [e1.id], course: "รถยก", date: "2026-06-01", expiryDate: "2028-06-01" });
    const rep = await runReport(a.hr, "expiry", { now });
    expect(rep.rows.map((r) => r[0])).toEqual([e2.code]);
    expect(rep.rows[0][7]).toBe("อีก 20 วัน");
  });

  it("an employee sees no reports; payroll needs payroll:read", async () => {
    expect(visibleReports(a.employee)).toEqual([]);
    await expect(runReport(a.employee, "attendance", { now })).rejects.toThrow();
    expect(visibleReports(a.supervisor).some((r) => r.key === "payroll")).toBe(false);
    expect(visibleReports(a.accounting).some((r) => r.key === "payroll")).toBe(true);
  });
});
