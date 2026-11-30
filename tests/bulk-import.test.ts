import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { readXlsx, writeXlsx } from "@/lib/xlsx";
import { bulkUpdateEquipment, bulkUpdateMaterials } from "@/services/bulk-edit";
import { createEquipment } from "@/services/equipment";
import {
  applyImport,
  importTemplate,
  IMPORT_KINDS,
  previewImport,
} from "@/services/import";
import { actor, actors, makeMaterial, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

const sheet = (kind: keyof typeof IMPORT_KINDS, rows: string[][]) =>
  writeXlsx([
    {
      name: "x",
      rows: [
        IMPORT_KINDS[kind].cols.map((c) => c.header + (c.required ? " *" : "")),
        ...rows,
      ],
    },
  ]);

describe("bulk edit", () => {
  it("saves only what changed on materials, with one audit entry per record", async () => {
    const m1 = await makeMaterial({ min: 0, unitPrice: 10 });
    const m2 = await makeMaterial({ min: 5, unitPrice: 20 });
    const s = await prisma.supplier.findFirstOrThrow();
    const r = await bulkUpdateMaterials(a.admin, {
      rows: [
        { id: m1.id, minQuantity: "12", mainSupplierId: s.id },
        { id: m2.id, minQuantity: "5" },
      ],
    });
    expect(r).toEqual({ updated: 1, unchanged: 1 });
    const after = await prisma.material.findUniqueOrThrow({
      where: { id: m1.id },
    });
    expect([
      after.minQuantity.toString(),
      after.unitPrice.toString(),
      after.mainSupplierId,
    ]).toEqual(["12", "10", s.id]);
    expect(
      await prisma.auditLog.count({
        where: { refId: m1.id, note: "แก้ไขหลายรายการ" },
      }),
    ).toBe(1);
    await expect(
      bulkUpdateMaterials(a.employee, {
        rows: [{ id: m1.id, minQuantity: "1" }],
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      bulkUpdateMaterials(a.admin, {
        rows: [{ id: m1.id, mainSupplierId: "nope" }],
      }),
    ).rejects.toThrow(/ร้านค้า/);
  });

  it("sets PM on several equipment items; an interval alone starts from today", async () => {
    const asset = await actor("asset");
    const categoryId = (await prisma.equipmentCategory.findFirstOrThrow()).id;
    const e1 = await createEquipment(asset, {
      name: "แอร์ 1",
      categoryId,
      registeredAt: "2026-01-01",
    });
    const e2 = await createEquipment(asset, {
      name: "แอร์ 2",
      categoryId,
      registeredAt: "2026-01-01",
    });
    await bulkUpdateEquipment(asset, {
      rows: [
        { id: e1.id, pmEveryMonths: "6" },
        { id: e2.id, pmEveryMonths: "3", nextPmAt: "2027-01-15" },
      ],
    });
    const [x1, x2] = await Promise.all(
      [e1, e2].map((e) =>
        prisma.equipment.findUniqueOrThrow({ where: { id: e.id } }),
      ),
    );
    expect(x1.pmEveryMonths).toBe(6);
    expect(x1.nextPmAt).not.toBeNull();
    expect(x2.nextPmAt?.toISOString().slice(0, 10)).toBe("2027-01-15");
  });
});

describe("import from Excel", () => {
  it("template includes current records and reads back", async () => {
    const m = await makeMaterial();
    const rows = readXlsx(await importTemplate(a.admin, "materials"));
    expect(rows[0][0]).toBe("รหัสวัสดุ");
    expect(rows.some((r) => r[0] === m.code)).toBe(true);
  });

  it("materials: previews create/update/error, refuses while errors remain, then applies atomically", async () => {
    const m = await makeMaterial({ min: 0, unitPrice: 10 });
    const cat = await prisma.materialCategory.findFirstOrThrow();
    const unit = await prisma.unit.findFirstOrThrow();
    const bad = sheet("materials", [
      [m.code, m.name, "", "", "8", "15"],
      ["", "กระดาษทราย", cat.name, unit.name, "20", "5"],
      ["", "ของผิด", "ไม่มีประเภทนี้", unit.name, "x"],
    ]);
    const p = await previewImport(a.admin, "materials", bad);
    expect(p.summary).toEqual({ create: 1, update: 1, same: 0, error: 1 });
    expect(p.rows[2].errors.join()).toMatch(/ประเภทวัสดุ/);
    await expect(applyImport(a.admin, "materials", bad)).rejects.toThrow(
      /ข้อผิดพลาด 1 แถว/,
    );
    expect(await prisma.material.count({ where: { name: "กระดาษทราย" } })).toBe(
      0,
    ); // nothing saved

    const good = sheet("materials", [
      [m.code, m.name, "", "", "8", "15"],
      ["", "กระดาษทราย", cat.name, unit.name, "20", "5"],
    ]);
    expect(await applyImport(a.admin, "materials", good)).toEqual({
      create: 1,
      update: 1,
      same: 0,
      error: 0,
    });
    const upd = await prisma.material.findUniqueOrThrow({
      where: { id: m.id },
    });
    expect([
      upd.minQuantity.toString(),
      upd.unitPrice.toString(),
      upd.quantityOnHand.toString(),
    ]).toEqual(["8", "15", "0"]);
    const created = await prisma.material.findFirstOrThrow({
      where: { name: "กระดาษทราย" },
    });
    expect(created.code).toMatch(/^MAT-/);
    // Importing the same file again changes nothing.
    expect(
      (
        await previewImport(
          a.admin,
          "materials",
          sheet("materials", [[m.code, m.name, "", "", "8", "15"]]),
        )
      ).summary,
    ).toMatchObject({ same: 1, update: 0 });
  });

  it("equipment and vehicles: Thai dates and matching by code+name / plate", async () => {
    const asset = await actor("asset");
    const cat = await prisma.equipmentCategory.findFirstOrThrow();
    const r = await applyImport(
      asset,
      "equipment",
      sheet("equipment", [
        [
          "",
          "เครื่องปั่นไฟ 5kVA",
          cat.name,
          "Honda",
          "",
          "",
          "15/01/2569",
          "",
          "45000",
          "",
          "",
          "",
          "6",
          "15/07/2569",
        ],
      ]),
    );
    expect(r.create).toBe(1);
    const eq = await prisma.equipment.findFirstOrThrow({
      where: { name: "เครื่องปั่นไฟ 5kVA" },
    });
    expect([
      eq.registeredAt.toISOString().slice(0, 10),
      eq.nextPmAt?.toISOString().slice(0, 10),
      eq.pmEveryMonths,
      eq.status,
    ]).toEqual(["2026-01-15", "2026-07-15", 6, "AVAILABLE"]);

    const v = await applyImport(
      a.admin,
      "vehicles",
      sheet("vehicles", [
        [
          "1กข 1234",
          "กรุงเทพมหานคร",
          "Toyota",
          "Hilux",
          "รถกระบะ",
          "ดีเซล",
          "ขาว",
          "2020",
          "",
          "31/03/2570",
          "31/03/2570",
          "",
          "",
          "10000",
          "120000",
        ],
      ]),
    );
    expect(v.create).toBe(1);
    const car = await prisma.vehicle.findUniqueOrThrow({
      where: { plateNo: "1กข 1234" },
    });
    expect([
      car.taxDueAt?.toISOString().slice(0, 10),
      car.nextServiceKm,
      car.year,
    ]).toEqual(["2027-03-31", 120000, 2020]);
    expect(
      (
        await previewImport(
          a.admin,
          "vehicles",
          sheet("vehicles", [["1กข 1234", "", "", "", "", "", "แดง"]]),
        )
      ).rows[0],
    ).toMatchObject({ action: "update", changes: ["สี: ขาว → แดง"] });
    await expect(
      previewImport(a.employee, "vehicles", sheet("vehicles", [["x"]])),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects a file without the template header", async () => {
    await expect(
      previewImport(
        a.admin,
        "materials",
        writeXlsx([
          {
            name: "x",
            rows: [
              ["a", "b"],
              ["1", "2"],
            ],
          },
        ]),
      ),
    ).rejects.toThrow(/หัวตาราง/);
  });
});
