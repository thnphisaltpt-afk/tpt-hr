import { describe, expect, it } from "vitest";
import { backdatedAt, backdatedDay } from "@/lib/backdated";

describe("yellow ย้อนหลัง mark", () => {
  const saved = new Date("2026-11-16T03:00:00Z"); // 10:00 Bangkok
  it("date-time fields: only when well before the save time", () => {
    expect(backdatedAt(new Date("2026-11-16T02:50:00Z"), saved)).toBe(false); // typed for 10 minutes
    expect(backdatedAt(new Date("2026-11-16T02:00:00Z"), saved)).toBe(true);
    expect(backdatedAt(new Date("2026-11-10T02:00:00Z"), saved)).toBe(true);
    expect(backdatedAt(null, saved)).toBe(false);
  });
  it("date-only fields: an earlier Bangkok calendar day", () => {
    expect(backdatedDay(new Date("2026-11-16T00:00:00Z"), saved)).toBe(false); // same day
    expect(backdatedDay(new Date("2026-11-15T00:00:00Z"), saved)).toBe(true);
    // saved 00:30 Bangkok on the 17th (17:30 UTC on the 16th) → the 16th is the day before
    expect(backdatedDay(new Date("2026-11-16T00:00:00Z"), new Date("2026-11-16T17:30:00Z"))).toBe(true);
  });
});
