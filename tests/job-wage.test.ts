import { describe, expect, it } from "vitest";
import { isJobHoliday, jobTotals, normalizeJob, setCell, type JobCalendar, type JobSheet } from "@/lib/job-wage";

const cal: JobCalendar = { holidays: new Map([["2026-12-05", "วันพ่อแห่งชาติ"]]), weeklyOff: [0] };
const sheet = (p: Partial<JobSheet> = {}): JobSheet => ({
  name: "งานแก้ไขกระดูกงู Sh#2",
  fromDate: "2026-11-17",
  toDate: "2026-11-17",
  multipliers: { n: 1, o: 1, h: 1, ho: 1 },
  rows: [650, 565, 500, 600, 400].map((rate, i) => ({ id: i, name: `คน ${i}`, pos: "", rate, c: { "2026-11-17": { n: 1, o: 3 } } })),
  expenses: [{ id: 1, n: "ค่าวัสดุสิ้นเปลือง", a: 905 }, { id: 2, n: "ค่าน้ำ ค่าข้าว", a: 400 }, { id: 3, n: "ค่าเครื่องมือ", a: 1500 }, { id: 4, n: "ค่ายานพาหนะ", a: 1000 }],
  dayOverrides: {},
  ...p,
});

describe("repair-job labour sheet (old jbCalc / jbSum)", () => {
  it("money = units × day rate × multiplier, plus expenses", () => {
    const t = jobTotals(sheet(), cal);
    expect(t.units).toEqual({ n: 5, o: 15, h: 0, ho: 0 });
    expect(t.labour).toBe(2715 * 4);
    expect(t.expenses).toBe(3805);
    expect(t.net).toBe(14665);
  });
  it("multipliers scale each kind", () => {
    expect(jobTotals(sheet({ multipliers: { n: 1, o: 1.5, h: 1, ho: 1 } }), cal).labour).toBe(2715 + 2715 * 3 * 1.5);
  });
  it("Sundays and calendar holidays file as holiday work; a day can be overridden by hand", () => {
    const j = sheet({ fromDate: "2026-12-05", toDate: "2026-12-07", rows: [{ id: 1, name: "ก", pos: "", rate: 500, c: { "2026-12-05": { n: 1 }, "2026-12-06": { n: 1, o: 2 }, "2026-12-07": { n: 1 } } }], expenses: [] });
    const t = jobTotals(j, cal);
    expect(t.units).toEqual({ n: 1, o: 0, h: 2, ho: 2 });
    const w = { ...j, dayOverrides: { "2026-12-05": false } };
    expect(isJobHoliday(w, cal, "2026-12-05")).toBe(false);
    expect(jobTotals(w, cal).units).toEqual({ n: 2, o: 0, h: 1, ho: 2 });
    expect(normalizeJob(w, cal).rows[0].c["2026-12-05"]).toEqual({ n: 1 });
  });
  it("days outside the range are kept but not counted", () => {
    const j = sheet();
    j.rows[0].c["2026-11-20"] = { n: 5 };
    expect(jobTotals(j, cal).units.n).toBe(5);
    expect(normalizeJob(j, cal).rows[0].c["2026-11-20"]).toEqual({ n: 5 });
  });
  it("a box set on a holiday goes to the holiday kind; 0 clears it", () => {
    const r = setCell({ id: 1, name: "", pos: "", rate: 0, c: {} }, "2026-12-06", "t", 1.5, true);
    expect(r.c).toEqual({ "2026-12-06": { ho: 1.5 } });
    expect(setCell(r, "2026-12-06", "t", 0, true).c).toEqual({});
  });
});
