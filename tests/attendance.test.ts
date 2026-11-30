import { describe, expect, it } from "vitest";
import { clockStatus, dayHours, hoursBetween, parseBadge, scanDirection, workUnits } from "@/lib/attendance";

const site = { startTime: "08:00", endTime: "16:45", graceMinutes: 15 };
const win = { enabled: true, inFrom: "05:00", inTo: "11:59", outFrom: "12:00", outTo: "23:59" };

describe("attendance rules (same as the old HR app)", () => {
  it("late after start + grace, early before the site's end time", () => {
    expect(clockStatus("IN", "08:15", site)).toBe("ปกติ");
    expect(clockStatus("IN", "08:16", site)).toBe("มาสาย");
    expect(clockStatus("OUT", "16:44", site)).toBe("ออกก่อน");
    expect(clockStatus("OUT", "16:45", site)).toBe("ปกติ");
  });
  it("a reason turns late/early into half-day leave or 'มีเหตุ'; night shift is never late", () => {
    expect(clockStatus("IN", "13:00", site, "ลาครึ่งวันเช้า")).toBe("ลาครึ่งวัน");
    expect(clockStatus("OUT", "15:00", site, "ออกไปธุระระหว่างวัน")).toBe("มีเหตุ");
    expect(clockStatus("IN", "20:00", site, "กะกลางคืน")).toBe("ปกติ");
    expect(clockStatus("IN", "20:00", site, null, "กะดึก")).toBe("ปกติ");
  });
  it("hours take out lunch, round 08:15→08:00 and 16:45+→17:00, count missing clock-out to 17:00 on past days", () => {
    expect(hoursBetween("08:00", "17:00")).toBe(8);
    expect(dayHours({ site, inTime: "08:10", outTime: "16:50", isPast: true })).toBe(8);
    expect(dayHours({ site, inTime: "09:00", outTime: "17:00", isPast: true })).toBe(7);
    expect(dayHours({ site, inTime: "08:00", isPast: true })).toBe(8);
    expect(dayHours({ site, inTime: "08:00", isPast: false })).toBeNull();
    expect(dayHours({ site, inTime: "08:00", isPast: true, reason: "ลาครึ่งวันบ่าย" })).toBe(4);
    expect(dayHours({ site, inTime: "20:00", outTime: "05:00", isPast: true, reason: "กะกลางคืน" })).toBe(9);
  });
  it("work units: 8 h = 1 on a work day, 8 h = 1 + 2 extra on a day off", () => {
    expect(workUnits(8, true)).toEqual({ regular: 1, extra: 0 });
    expect(workUnits(4, true)).toEqual({ regular: 0.5, extra: 0 });
    expect(workUnits(8, false)).toEqual({ regular: 0, extra: 2 });
  });
  it("scan windows and the badge format", () => {
    expect(scanDirection("07:50", win)).toBe("IN");
    expect(scanDirection("17:01", win)).toBe("OUT");
    expect(scanDirection("04:30", win)).toBe("NONE");
    expect(scanDirection("04:30", { ...win, enabled: false })).toBeNull();
    expect(parseBadge("HRQR|EMP002|7kt4mokqo6")).toEqual({ code: "EMP002", key: "7kt4mokqo6" });
    expect(parseBadge("https://example.com")).toBeNull();
  });
});
