import { describe, expect, it } from "vitest";
import { dateOnly, monthRange } from "@/lib/time";

const d = (s: string) => new Date(s).toISOString().slice(0, 10);

describe("DATE columns use company-time calendar days", () => {
  it("a Bangkok month covers its own first to last day, not the day before", () => {
    const r = dateOnly(monthRange(2026, 10));
    expect(d(r.gte.toISOString())).toBe("2026-10-01");
    expect(d(r.lt.toISOString())).toBe("2026-11-01"); // exclusive: 31 Oct is inside
  });
  it("an end in the middle of a day keeps that day; open-ended bounds stay open", () => {
    const r = dateOnly({ gte: new Date("2026-11-03T00:00:00+07:00"), lt: new Date("2026-11-05T10:00:00+07:00") });
    expect(d(r.gte.toISOString())).toBe("2026-11-03");
    expect(d(r.lt.toISOString())).toBe("2026-11-06");
    const open = dateOnly({ gte: new Date(0), lt: new Date(8.64e15) });
    expect(open.lt.getTime()).toBe(8.64e15);
  });
});
