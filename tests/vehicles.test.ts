import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { tzParts } from "@/lib/time";
import { getAttachmentForRead, uploadAttachment } from "@/services/attachment";
import { upgradeBackup, type BackupFile } from "@/services/backup";
import { monthlyExpenseReport } from "@/services/expense";
import { deleteMaterial, listMaterials, materialPhotos } from "@/services/material";
import { cancelTrip, createFuel, createTrip, createVehicle, deleteFuel, deleteVehicle, getTripDetail, returnTrip } from "@/services/vehicle";
import { actors, makeMaterial, resetDb } from "./helpers";

const tmp = mkdtempSync(path.join(os.tmpdir(), "em-vehicles-"));
process.env.UPLOAD_DIR = tmp;
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");

describe("vehicle register, trips and fuel bills", () => {
  it("only vehicle managers register cars; plate numbers are unique", async () => {
    await expect(createVehicle(a.employee, { plateNo: "1กข 1234" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await createVehicle(a.admin, { plateNo: "1กข 1234", brand: "Toyota", fuelType: "ดีเซล" });
    await expect(createVehicle(a.admin, { plateNo: "1กข 1234" })).rejects.toMatchObject({ code: "DUPLICATE" });
  });

  it("a trip records driver and advance; a car cannot be taken twice; return settles the advance", async () => {
    const v = await createVehicle(a.admin, { plateNo: "2กข 2222" });
    const trip = await createTrip(a.employee, { vehicleId: v.id, driverName: "สมชาย", purpose: "ส่งของ", departAt: new Date(), startMileage: 1000, advanceAmount: 1500 });
    expect(trip.docNo).toMatch(/^VT-\d{4}-0001$/);
    await expect(createTrip(a.warehouse, { vehicleId: v.id, driverName: "x", purpose: "y", departAt: new Date() })).rejects.toMatchObject({ code: "IN_USE" });

    const fuel = await createFuel(a.employee, { vehicleId: v.id, tripId: trip.id, filledAt: new Date(), billNo: "B-01", liters: 30.5, amount: 1012.6, station: "ปตท." });
    await uploadAttachment(a.employee, { module: "fuel", refId: fuel.id, kind: "bill" }, { name: "bill.png", bytes: PNG });
    await expect(uploadAttachment(a.warehouse, { module: "fuel", refId: fuel.id, kind: "bill" }, { name: "x.png", bytes: PNG })).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(returnTrip(a.employee, trip.id, { returnedAt: new Date(), endMileage: 900 })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await returnTrip(a.employee, trip.id, { returnedAt: new Date(), endMileage: 1120 });
    const d = (await getTripDetail(trip.id))!;
    expect(d.status).toBe("RETURNED");
    expect(Number(d.fuelAmount)).toBe(1012.6);
    expect(Number(d.settlement.balance)).toBeCloseTo(487.4); // advance not spent goes back to the company

    // free again after return
    await createTrip(a.warehouse, { vehicleId: v.id, driverName: "สมหญิง", purpose: "ซื้ออะไหล่", departAt: new Date() });
  });

  it("fuel bills appear in monthly expenses as consumables (FUEL) and in the month total", async () => {
    const v = await createVehicle(a.admin, { plateNo: "3กข 3333" });
    const trip = await createTrip(a.employee, { vehicleId: v.id, driverName: "สมชาย", purpose: "งาน", departAt: new Date() });
    const f = await createFuel(a.employee, { vehicleId: v.id, tripId: trip.id, filledAt: new Date(), liters: 20, amount: 700 });
    const { year, month } = tzParts(new Date());
    const r = await monthlyExpenseReport({ year, month });
    expect(Number(r.fuel.amount)).toBe(700);
    expect(Number(r.total)).toBe(700);
    expect(r.lines.find((l) => l.type === "FUEL")?.href).toBe(`/vehicle-trips/${trip.id}`);
    expect(Number((await monthlyExpenseReport({ year, month, type: "MAINTENANCE" })).fuel.amount)).toBe(0);

    await expect(cancelTrip(a.employee, trip.id, { reason: "ไม่ได้ไป" })).rejects.toMatchObject({ code: "HAS_FUEL" });
    await deleteFuel(a.employee, f.id);
    expect(Number((await monthlyExpenseReport({ year, month })).fuel.amount)).toBe(0);
  });

  it("bills not tied to a trip need vehicle:manage; another person's trip is off limits", async () => {
    const v = await createVehicle(a.admin, { plateNo: "4กข 4444" });
    await expect(createFuel(a.employee, { vehicleId: v.id, filledAt: new Date(), liters: 1, amount: 35 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await createFuel(a.manager, { vehicleId: v.id, filledAt: new Date(), liters: 1, amount: 35 });
    const trip = await createTrip(a.employee, { vehicleId: v.id, driverName: "ก", purpose: "ข", departAt: new Date() });
    await expect(createFuel(a.warehouse, { vehicleId: v.id, tripId: trip.id, filledAt: new Date(), liters: 1, amount: 35 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("deleting a used vehicle deactivates it; an unused one is removed", async () => {
    const used = await createVehicle(a.admin, { plateNo: "5กข 5555" });
    const trip = await createTrip(a.admin, { vehicleId: used.id, driverName: "ก", purpose: "ข", departAt: new Date() });
    await expect(deleteVehicle(a.admin, used.id)).rejects.toMatchObject({ code: "IN_USE" });
    await returnTrip(a.admin, trip.id, { returnedAt: new Date() });
    expect(await deleteVehicle(a.admin, used.id)).toEqual({ deleted: false, deactivated: true });
    await expect(createTrip(a.admin, { vehicleId: used.id, driverName: "ก", purpose: "ข", departAt: new Date() })).rejects.toMatchObject({ code: "INACTIVE" });

    const unused = await createVehicle(a.admin, { plateNo: "6กข 6666" });
    expect(await deleteVehicle(a.admin, unused.id)).toEqual({ deleted: true, deactivated: false });
    expect(await prisma.vehicle.findUnique({ where: { id: unused.id } })).toBeNull();
  });
});

describe("settings: delete materials", () => {
  it("removes a never-used material, deactivates one with stock history", async () => {
    const fresh = await makeMaterial();
    expect(await deleteMaterial(a.admin, fresh.id, "ซ้ำ")).toEqual({ deleted: true, deactivated: false });
    const stocked = await makeMaterial({ onHand: 5 });
    expect(await deleteMaterial(a.admin, stocked.id, "เลิกใช้")).toEqual({ deleted: false, deactivated: true });
    expect((await prisma.material.findUniqueOrThrow({ where: { id: stocked.id } })).status).toBe("INACTIVE");
    await expect(deleteMaterial(a.employee, stocked.id, "x")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("material photos", () => {
  it("material editors add photos, everyone who sees materials can view them, the first is the cover", async () => {
    const m = await makeMaterial();
    const first = await uploadAttachment(a.warehouse, { module: "material", refId: m.id, kind: "image" }, { name: "a.png", bytes: PNG });
    await uploadAttachment(a.admin, { module: "material", refId: m.id, kind: "image" }, { name: "b.png", bytes: PNG });
    await expect(uploadAttachment(a.employee, { module: "material", refId: m.id, kind: "image" }, { name: "x.png", bytes: PNG })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(uploadAttachment(a.warehouse, { module: "material", refId: m.id, kind: "document" }, { name: "x.png", bytes: PNG })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(uploadAttachment(a.warehouse, { module: "material", refId: "nope", kind: "image" }, { name: "x.png", bytes: PNG })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(uploadAttachment(a.warehouse, { module: "material", refId: m.id, kind: "image" }, { name: "x.pdf", bytes: Buffer.from("%PDF-1.4 x") })).rejects.toBeTruthy();
    expect((await getAttachmentForRead(a.employee, first.id)).id).toBe(first.id);
    expect((await materialPhotos(m.id)).map((x) => x.fileName)).toEqual(["a.png", "b.png"]);
    const row = (await listMaterials(new URLSearchParams())).items.find((x) => x.id === m.id);
    expect(row?.photoId).toBe(first.id);
  });

  it("removing a never-used material removes its photos too", async () => {
    const m = await makeMaterial();
    await uploadAttachment(a.warehouse, { module: "material", refId: m.id, kind: "image" }, { name: "a.png", bytes: PNG });
    expect(await deleteMaterial(a.admin, m.id, "ซ้ำ")).toEqual({ deleted: true, deactivated: false });
    expect(await prisma.attachment.count({ where: { module: "material", refId: m.id } })).toBe(0);
  });
});

describe("backup from before vehicles", () => {
  it("gets empty vehicle tables and the vehicle permissions", () => {
    const old = {
      tables: {
        goods_receipts: { columns: [{ name: "id", type: "text" }, { name: "invoice_nos", type: "ARRAY" }], rows: [] },
        permissions: { columns: [], rows: [{ id: "p1", code: "equipment:read" }] },
        roles: { columns: [], rows: [{ id: "r-admin", code: "ADMIN" }, { id: "r-aud", code: "AUDITOR" }] },
        role_permissions: { columns: [], rows: [] },
      },
    } as unknown as BackupFile;
    upgradeBackup(old);
    expect(old.tables.vehicles.rows).toEqual([]);
    expect(old.tables.fuel_records.columns.map((c) => c.name)).toContain("liters");
    expect(old.tables.permissions.rows.map((p) => p.code)).toEqual(["equipment:read", "vehicle:read", "vehicle:use", "vehicle:manage"]);
    expect(old.tables.role_permissions.rows.filter((r) => r.role_id === "r-aud")).toHaveLength(1);
    expect(old.tables.role_permissions.rows.filter((r) => r.role_id === "r-admin")).toHaveLength(3);
  });
});

describe("company address fields", () => {
  it("composes a Thai address and splits letterhead lines", async () => {
    const { formatAddress, companyHeaderLines } = await import("@/services/settings");
    const parts = { addressNo: "10", moo: "10", subdistrict: "บ้านป่า", district: "แก่งคอย", province: "สระบุรี", postalCode: "18110" };
    expect(formatAddress(parts)).toBe("เลขที่ 10 หมู่ 10 ตำบลบ้านป่า อำเภอแก่งคอย จังหวัดสระบุรี 18110");
    expect(formatAddress({ subdistrict: "ลุมพินี", district: "ปทุมวัน", province: "กรุงเทพมหานคร" })).toBe("แขวงลุมพินี เขตปทุมวัน กรุงเทพมหานคร");
    expect(companyHeaderLines({ ...parts, phone: "092-423-4911", contactPosition: "หัวหน้าธุรการ" })).toEqual([
      "เลขที่ 10 หมู่ 10 ตำบลบ้านป่า อำเภอแก่งคอย",
      "จังหวัดสระบุรี 18110",
      "โทรศัพท์ 092-423-4911",
      "ตำแหน่ง หัวหน้าธุรการ",
    ]);
    expect(companyHeaderLines({ address: "ที่อยู่เดิม" })).toEqual(["ที่อยู่เดิม"]);
  });
});

describe("website name and logo", () => {
  it("saves the site name, accepts only a site_logo upload as the logo, and falls back to EquipManage", async () => {
    const { updateCompany } = await import("@/services/settings");
    const { getBranding } = await import("@/lib/branding");
    await updateCompany(a.admin, { name: "บริษัท ทดสอบ", siteName: "ระบบทรัพย์สิน TPT" });
    expect((await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } })).siteName).toBe("ระบบทรัพย์สิน TPT");
    const logo = await uploadAttachment(a.admin, { module: "company", refId: "company", kind: "site_logo" }, { name: "logo.png", bytes: PNG });
    const companyLogo = await uploadAttachment(a.admin, { module: "company", refId: "company", kind: "logo" }, { name: "c.png", bytes: PNG });
    await expect(updateCompany(a.admin, { name: "บริษัท ทดสอบ", siteLogoId: companyLogo.id })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await updateCompany(a.admin, { name: "บริษัท ทดสอบ", siteName: "", siteLogoId: logo.id });
    expect(await getBranding()).toMatchObject({ name: "EquipManage", logoUrl: `/api/site-logo?v=${logo.id}` });
    await expect(updateCompany(a.employee, { name: "x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
