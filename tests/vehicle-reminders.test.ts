import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { todayDateOnly, vehicleReminders } from "@/lib/vehicle-reminders";
import { syncNotifications } from "@/services/notification";
import {
  createTrip,
  createVehicle,
  getVehicleDetail,
  recordService,
  returnTrip,
  updateVehicle,
} from "@/services/vehicle";
import { actors, resetDb } from "./helpers";

const NOW = new Date("2026-11-18T03:00:00Z"); // 18 Nov 2026, 10:00 in Bangkok
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const none = {
  taxDueAt: null,
  actDueAt: null,
  insuranceDueAt: null,
  nextServiceKm: null,
  nextServiceAt: null,
};

describe("vehicle reminders (pure)", () => {
  it("uses the Thai calendar day", () => {
    expect(
      todayDateOnly(new Date("2026-11-17T18:30:00Z"))
        .toISOString()
        .slice(0, 10),
    ).toBe("2026-11-18"); // 01:30 Bangkok
  });

  it("documents: overdue, due within 30 days, fine after that", () => {
    const r = vehicleReminders(
      {
        ...none,
        taxDueAt: day("2026-11-15"),
        actDueAt: day("2026-12-18"),
        insuranceDueAt: day("2026-12-19"),
      },
      null,
      NOW,
    );
    expect(r.map((x) => [x.kind, x.state, x.days])).toEqual([
      ["TAX", "overdue", -3],
      ["ACT", "soon", 30],
      ["INSURANCE", "ok", 31],
    ]);
    expect(r[0].text).toBe("หมดอายุแล้ว 3 วัน");
  });

  it("service by mileage: soon within 1,000 km, overdue past it; unknown mileage is not an alert", () => {
    expect(
      vehicleReminders({ ...none, nextServiceKm: 50_000 }, 49_200, NOW)[0],
    ).toMatchObject({ state: "soon", kmLeft: 800 });
    expect(
      vehicleReminders({ ...none, nextServiceKm: 50_000 }, 50_300, NOW)[0],
    ).toMatchObject({ state: "overdue", kmLeft: -300 });
    expect(
      vehicleReminders({ ...none, nextServiceKm: 50_000 }, 40_000, NOW)[0]
        .state,
    ).toBe("ok");
    expect(
      vehicleReminders({ ...none, nextServiceKm: 50_000 }, null, NOW)[0].state,
    ).toBe("ok");
  });

  it("service by date or mileage, whichever comes first", () => {
    expect(
      vehicleReminders(
        { ...none, nextServiceKm: 90_000, nextServiceAt: day("2026-11-25") },
        40_000,
        NOW,
      )[0].state,
    ).toBe("soon");
  });
});

describe("vehicle reminders (data)", () => {
  let a: Awaited<ReturnType<typeof actors>>;
  beforeEach(async () => {
    await resetDb();
    a = await actors();
  });

  it("saves dates, reads mileage from trips, and records a service with the next round", async () => {
    const v = await createVehicle(a.admin, {
      plateNo: "1กข 1234",
      taxDueAt: "2026-12-01",
      serviceEveryKm: 10000,
      nextServiceKm: 20000,
    });
    expect(v.taxDueAt?.toISOString().slice(0, 10)).toBe("2026-12-01");
    const trip = await createTrip(a.employee, {
      vehicleId: v.id,
      driverName: "สมชาย",
      purpose: "ส่งของ",
      departAt: new Date(),
      startMileage: 19000,
    });
    await returnTrip(a.employee, trip.id, {
      returnedAt: new Date(),
      endMileage: 19400,
    });
    const d = await getVehicleDetail(v.id);
    expect(d?.mileage).toBe(19400);
    expect(d?.reminders.find((r) => r.kind === "SERVICE")).toMatchObject({
      state: "soon",
      kmLeft: 600,
    });

    await recordService(a.admin, v.id, {
      servicedAt: "2026-11-18",
      mileage: 19500,
    });
    const after = await prisma.vehicle.findUniqueOrThrow({
      where: { id: v.id },
    });
    expect([after.lastServiceKm, after.nextServiceKm]).toEqual([19500, 29500]);
    await expect(
      recordService(a.admin, v.id, {
        servicedAt: "2026-11-18",
        mileage: 30000,
        nextServiceKm: 25000,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      recordService(a.employee, v.id, {
        servicedAt: "2026-11-18",
        mileage: 30000,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("notifies vehicle managers, and the alert goes away once renewed", async () => {
    const soon = new Date(Date.now() + 5 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const v = await createVehicle(a.admin, {
      plateNo: "2กข 2222",
      taxDueAt: soon,
    });
    await syncNotifications({ force: true });
    const open = () =>
      prisma.notification.findMany({
        where: { type: "VEHICLE_DOC_DUE", refId: v.id, resolvedAt: null },
      });
    const alerts = await open();
    expect(alerts.length).toBeGreaterThan(0);
    expect(alerts.map((n) => n.recipientId)).toContain(a.admin.id);
    expect(alerts.map((n) => n.recipientId)).not.toContain(a.employee.id);
    expect(alerts[0].title).toContain("2กข 2222");

    await updateVehicle(a.admin, v.id, {
      plateNo: "2กข 2222",
      taxDueAt: "2027-12-01",
    });
    await syncNotifications({ force: true });
    expect(await open()).toHaveLength(0);
  });
});
