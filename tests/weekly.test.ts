import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { dayKey, shiftWeek, weekLabel, weekOf } from "@/lib/week";
import { createFuel, createVehicle } from "@/services/vehicle";
import { syncNotifications } from "@/services/notification";
import { delta } from "@/services/weekly-view";
import { weekFigures } from "@/services/weekly";
import { actors, resetDb } from "./helpers";

describe("weeks", () => {
  it("run Monday to Sunday in Bangkok time with ISO week numbers", () => {
    const w = weekOf("2026-11-05"); // a Thursday
    expect(w.key).toBe("2026-11-02");
    expect(w.start.toISOString()).toBe("2026-11-01T17:00:00.000Z");
    expect(w.end.toISOString()).toBe("2026-11-08T17:00:00.000Z");
    expect(w.no).toBe(45);
    expect(w.days.map((d) => d.key)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"]);
    expect(weekLabel(w)).toBe("2–8 พ.ย. 2026");
    expect(weekLabel(weekOf("2026-10-28"))).toBe("26 ต.ค.–1 พ.ย. 2026");
    expect(shiftWeek(w, -1).key).toBe("2026-10-26");
    // 23:30 Sunday in Bangkok still belongs to that week.
    expect(weekOf(new Date("2026-11-08T16:30:00Z")).key).toBe("2026-11-02");
    expect(weekOf(new Date("2026-11-08T17:00:00Z")).key).toBe("2026-11-09");
    expect(weekOf("2027-01-01").no).toBe(53);
    expect(dayKey(new Date("2026-11-02T17:30:00Z"))).toBe("2026-11-03");
  });

  it("colours changes by whether they are good", () => {
    expect(delta(110, 100, false)).toMatchObject({ diff: 10, tone: "bad" });
    expect(delta(90, 100, false).tone).toBe("good");
    expect(delta(5, 3, true).tone).toBe("good");
    expect(delta(3, 0, true)).toMatchObject({ pct: null, tone: "good" });
    expect(delta(4, 4, true).tone).toBe("neutral");
  });
});

describe("weekly figures", () => {
  let a: Awaited<ReturnType<typeof actors>>;
  beforeEach(async () => {
    await resetDb();
    a = await actors();
  });

  it("puts each bill on its Bangkok day and only counts the chosen week", async () => {
    const v = await createVehicle(a.admin, { plateNo: "1กข 1234" });
    await createFuel(a.admin, { vehicleId: v.id, filledAt: new Date("2026-11-02T08:00:00+07:00"), liters: 10, amount: 400 });
    await createFuel(a.admin, { vehicleId: v.id, filledAt: new Date("2026-11-08T23:30:00+07:00"), liters: 5, amount: 200 });
    await createFuel(a.admin, { vehicleId: v.id, filledAt: new Date("2026-11-09T00:10:00+07:00"), liters: 5, amount: 999 });
    const f = await weekFigures(weekOf("2026-11-02"));
    expect(f.expense.total).toBe(600);
    expect(f.expense.byType.FUEL).toBe(600);
    expect(f.expense.daily[0]).toMatchObject({ key: "2026-11-02", total: 400, parts: [0, 0, 400, 0] });
    expect(f.expense.daily[6].total).toBe(200);
    expect((await weekFigures(weekOf("2026-11-09"))).expense.total).toBe(999);
  });

  it("sends last week's summary notice to report readers", async () => {
    await syncNotifications({ force: true, now: new Date("2026-11-10T02:00:00Z") });
    const notes = await prisma.notification.findMany({ where: { type: "WEEKLY_SUMMARY" } });
    const who = new Map((await prisma.user.findMany({ select: { id: true, username: true } })).map((u) => [u.id, u.username]));
    expect(notes.length).toBeGreaterThan(0);
    expect(notes[0].link).toBe("/weekly?week=2026-11-02");
    expect(notes.map((n) => who.get(n.recipientId))).toContain("manager");
    expect(notes.map((n) => who.get(n.recipientId))).not.toContain("employee");
  });
});
