import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { accumulated, bookValue, chargeInMonth, depStatus, elapsedMonths, endOfMonth, monthlyCharge, planEnd, schedule, type DepInput } from "@/lib/vehicle-depreciation";
import { upgradeBackup, type BackupFile } from "@/services/backup";
import { findReport } from "@/services/reports";
import { createVehicle } from "@/services/vehicle";
import { depreciationOverview, updateDepreciation } from "@/services/vehicle-depreciation";
import { actors, resetDb } from "./helpers";

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const hilux: DepInput = { cost: 800_000, salvage: 50_000, years: 5, start: day("2026-01-01") };

describe("straight-line calculation", () => {
  it("matches the worked example", () => {
    expect(monthlyCharge(hilux)).toBe(12_500);
    expect(elapsedMonths(hilux, endOfMonth(2026, 11))).toBe(11);
    expect(accumulated(hilux, endOfMonth(2026, 11))).toBe(137_500);
    expect(bookValue(hilux, endOfMonth(2026, 11))).toBe(662_500);
    expect(planEnd(hilux).toISOString().slice(0, 10)).toBe("2030-12-31");
  });

  it("counts the first month by days and ends exactly on the salvage value", () => {
    const mid: DepInput = { cost: 600_000, salvage: 0, years: 1, start: day("2026-04-16") };
    expect(chargeInMonth(mid, 2026, 4)).toBe(25_000); // 15 of 30 days of 50,000
    expect(chargeInMonth(mid, 2026, 5)).toBe(50_000);
    expect(accumulated(mid, endOfMonth(2030, 1))).toBe(600_000);
    expect(chargeInMonth(mid, 2030, 1)).toBe(0);
    const months = Array.from({ length: 13 }, (_, i) => chargeInMonth(mid, 2026, 4 + i));
    expect(Math.round(months.reduce((a, b) => a + b, 0) * 100) / 100).toBe(600_000);
  });

  it("stops at disposal and reports each status", () => {
    const sold = { ...hilux, disposedAt: day("2026-03-31") };
    expect(accumulated(sold, endOfMonth(2028, 1))).toBe(37_500);
    expect(chargeInMonth(sold, 2026, 4)).toBe(0);
    expect(depStatus(null, endOfMonth(2026, 1))).toBe("INCOMPLETE");
    expect(depStatus(hilux, endOfMonth(2025, 12))).toBe("NOT_STARTED");
    expect(depStatus(hilux, endOfMonth(2026, 11))).toBe("ACTIVE");
    expect(depStatus(hilux, endOfMonth(2031, 1))).toBe("FULLY_DEPRECIATED");
    expect(depStatus(sold, endOfMonth(2026, 3))).toBe("DISPOSED");
  });

  it("builds the yearly schedule", () => {
    const s = schedule(hilux);
    expect(s).toHaveLength(5);
    expect(s[0]).toEqual({ year: 2026, opening: 800_000, charge: 150_000, accumulated: 150_000, closing: 650_000 });
    expect(s[4].closing).toBe(50_000);
  });
});

describe("depreciation data", () => {
  let a: Awaited<ReturnType<typeof actors>>;
  beforeEach(async () => {
    await resetDb();
    a = await actors();
  });

  it("only vehicle managers edit; bad values are refused; the change is audited", async () => {
    const v = await createVehicle(a.admin, { plateNo: "1กข 1234" });
    const good = { purchasePrice: 800_000, inServiceAt: "2026-01-01", usefulLifeYears: 5, salvageValue: 50_000 };
    await expect(updateDepreciation(a.employee, v.id, good)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateDepreciation(a.admin, v.id, { ...good, salvageValue: 800_000 })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(updateDepreciation(a.admin, v.id, { ...good, disposedAt: "2025-01-01" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await updateDepreciation(a.admin, v.id, good);
    expect(Number((await prisma.vehicle.findUniqueOrThrow({ where: { id: v.id } })).purchasePrice)).toBe(800_000);
    expect(await prisma.auditLog.count({ where: { refId: v.id, note: "ข้อมูลค่าเสื่อมรถ" } })).toBe(1);
  });

  it("adds up cars on the books, leaves out incomplete and sold ones, and feeds the report", async () => {
    const hiluxCar = await createVehicle(a.admin, { plateNo: "1กข 1234", brand: "Toyota", model: "Hilux" });
    await createVehicle(a.admin, { plateNo: "4จฉ 3456" });
    const sold = await createVehicle(a.admin, { plateNo: "5ชซ 7777" });
    await updateDepreciation(a.admin, hiluxCar.id, { purchasePrice: 800_000, inServiceAt: "2026-01-01", usefulLifeYears: 5, salvageValue: 50_000 });
    await updateDepreciation(a.admin, sold.id, { purchasePrice: 500_000, inServiceAt: "2025-01-01", usefulLifeYears: 5, salvageValue: 0, disposedAt: "2026-06-30" });

    const r = await depreciationOverview({ year: 2026, month: 11 });
    expect(r.total).toMatchObject({ cost: 800_000, charge: 12_500, accumulated: 137_500, book: 662_500, vehicles: 1 });
    expect(r.counts).toMatchObject({ ACTIVE: 1, INCOMPLETE: 1, DISPOSED: 1 });
    expect(r.trend).toHaveLength(12);
    expect(r.trend[11]).toEqual({ year: 2026, month: 11, value: 12_500 });
    expect((await depreciationOverview({ year: 2026, month: 11, q: "hilux" })).rows).toHaveLength(1);
    expect((await depreciationOverview({ year: 2026, month: 11, status: "INCOMPLETE" })).rows[0].plateNo).toBe("4จฉ 3456");

    const rows = await findReport("vehicle-depreciation")!.run({ year: 2026, month: 11 }, 100);
    expect(rows).toHaveLength(3);
    expect(rows[0].slice(6, 9)).toEqual([12_500, 137_500, 662_500]);
  });

  it("old backups get empty depreciation columns on restore", () => {
    const data = { tables: { vehicles: { columns: [{ name: "id", type: "text" }], rows: [] } } } as unknown as BackupFile;
    upgradeBackup(data);
    expect(data.tables.vehicles.columns.map((c) => c.name)).toEqual(expect.arrayContaining(["purchase_price", "in_service_at", "useful_life_years", "salvage_value", "disposed_at"]));
  });
});
