import { describe, expect, it } from "vitest";
import { monthlyTax, payFor, ssoOf, type PayInput } from "@/lib/payroll";

/** Made-up people and days; the real check against the old app ran on the company's data outside the repository. */
const site = { startTime: "08:00", endTime: "16:45", graceMinutes: 15 };
const ctx: PayInput["ctx"] = {
  today: "2026-11-30",
  weeklyOff: [0],
  holidays: new Set(["2026-11-03"]),
  payDayEnd: "17:00",
  fund: { enabled: true, start: "2026-11-01", stepUp: "2031-10-01", rate1: 0.25, rate2: 0.5 },
  ssoYear: 2026,
  siteOn: () => site,
};
const day = (date: string, inT: string, outT?: string, extra: Partial<PayInput["logs"][number]> = {}) => [
  { date, kind: "IN" as const, time: inT, status: inT > "08:15" ? "มาสาย" : "ปกติ", workUnits: null, reason: null, note: null, ...extra },
  ...(outT ? [{ date, kind: "OUT" as const, time: outT, status: "ปกติ", workUnits: null, reason: null, note: null }] : []),
];
const daily = (over: Partial<PayInput> = {}): PayInput => ({
  employee: { id: "d", payType: "DAILY", payRate: 500, allowance: 0, positionAllowance: 0, diligence: 0, noSocialSecurity: false },
  logs: [...day("2026-11-02", "07:55", "17:00"), ...day("2026-11-03", "08:00", "17:00"), ...day("2026-11-04", "09:00", "17:00"), ...day("2026-11-20", "08:00")],
  leaves: [],
  ot: [],
  advances: [],
  refunds: [],
  overrides: {},
  ctx,
  ...over,
});

describe("payroll engine (ported from the old HR app)", () => {
  it("daily: wage × แรง; a holiday pays 3×; late hours count; missing clock-out on a past day counts to 17:00", () => {
    const p1 = payFor(daily(), "2026-11", 1);
    // 2 Nov 1 แรง, 3 Nov holiday 8 h → 0 + 2 extra, 4 Nov 09:00–17:00 = 7 h → 0.875
    expect(p1.reg).toBe(1.875);
    expect(p1.x3).toBe(2);
    expect(p1.base).toBe(500 * 3.875);
    expect(payFor(daily(), "2026-11", 2).base).toBe(500); // 20 Nov, no clock-out, counted to 17:00
  });
  it("social security, fund and tax are taken in period 2 from the whole month", () => {
    const m = payFor(daily(), "2026-11", 0);
    const p2 = payFor(daily(), "2026-11", 2);
    expect(p2.sso).toBe(m.sso);
    expect(m.sso).toBe(ssoOf(m.gross, 2026));
    expect(p2.fund).toBe(Math.round(m.gross * 0.25) / 100);
    expect(payFor(daily(), "2026-11", 1).sso).toBe(0);
  });
  it("monthly: half salary per period, unpaid leave beyond the allowance deducted, diligence only without lateness", () => {
    const mk = (logs: PayInput["logs"]) =>
      daily({ employee: { id: "m", payType: "MONTHLY", payRate: 15000, allowance: 1000, positionAllowance: 2000, diligence: 500, noSocialSecurity: false }, logs, leaves: [{ type: "ลากิจ", fromDate: "2026-11-05", days: 4 }] });
    const p1 = payFor(mk(day("2026-11-02", "08:00", "17:00")), "2026-11", 1);
    expect(p1.base).toBe(7500 - 500 * 1); // ลากิจ: 3 paid, 1 unpaid
    expect(p1.allow).toBe(500 + 1000);
    expect(payFor(mk(day("2026-11-02", "08:00", "17:00")), "2026-11", 2).dil).toBe(500);
    expect(payFor(mk(day("2026-11-02", "08:30", "17:00")), "2026-11", 2).dil).toBe(0);
  });
  it("social security floor/cap and nothing without wages; tax estimate", () => {
    expect(ssoOf(1000, 2026)).toBe(83);
    expect(ssoOf(50000, 2026)).toBe(875);
    expect(ssoOf(50000, 2029)).toBe(1000);
    expect(ssoOf(0, 2026)).toBe(0);
    expect(monthlyTax(15000, 750)).toBe(0);
    expect(monthlyTax(50000, 875)).toBeGreaterThan(0);
  });
  it("hand-typed figures replace the computed ones and the totals follow", () => {
    const p = payFor(daily({ overrides: { "2026-11|1": { otAmt: 1000, oth: 200 } } }), "2026-11", 1);
    expect(p.overridden).toEqual(["otAmt", "oth"]);
    expect(p.gross).toBe(500 * 3.875 + 1000);
    expect(p.net).toBe(p.gross - 200);
    expect(p.computed?.otAmt).toBe(0);
  });
});
