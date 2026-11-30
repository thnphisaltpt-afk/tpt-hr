import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { todayInput } from "@/lib/format";
import { tzParts } from "@/lib/time";
import { createEquipment } from "@/services/equipment";
import { equipmentDepreciation, setUsefulLife } from "@/services/equipment-depreciation";
import { closePeriod, nextToClose, reopenPeriod } from "@/services/period";
import { addRequisitionExpense } from "@/services/requisition-expense";
import { approveRequisition, createRequisition } from "@/services/requisition";
import { todayTasks } from "@/services/today";
import { actor, actors, makeMaterial, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
let asset: Awaited<ReturnType<typeof actor>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
  asset = await actor("asset");
});

const ymd = (d: Date) => d.toISOString().slice(0, 10);

describe("period close", () => {
  it("closes last month in order, blocks entries dated in it, and re-opens", async () => {
    const t = tzParts(new Date());
    const last = t.month === 1 ? { year: t.year - 1, month: 12 } : { year: t.year, month: t.month - 1 };
    expect(nextToClose(null)).toMatchObject({ ...last, ended: true });

    await expect(closePeriod(a.employee)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const r = await closePeriod(a.admin);
    expect(ymd(r.closedThrough)).toBe(ymd(new Date(Date.UTC(last.year, last.month, 0))));
    // The current month has not ended: cannot be closed yet.
    await expect(closePeriod(a.admin)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    const m = await makeMaterial({ onHand: 5 });
    const req = await createRequisition(a.employee, { purpose: "งาน", submit: true, items: [{ materialId: m.id, requestedQty: 1 }] });
    await approveRequisition(a.manager, req.id);
    const inClosed = ymd(new Date(Date.UTC(last.year, last.month - 1, 15)));
    await expect(
      addRequisitionExpense(a.employee, req.id, { kind: "ADVANCE", paidAt: inClosed, description: "ค่าของ", amount: 100 }),
    ).rejects.toMatchObject({ code: "PERIOD_CLOSED" });
    await addRequisitionExpense(a.employee, req.id, { kind: "ADVANCE", paidAt: todayInput(), description: "ค่าของ", amount: 100 });

    await reopenPeriod(a.admin);
    await addRequisitionExpense(a.employee, req.id, { kind: "ADVANCE", paidAt: inClosed, description: "บิลมาช้า", amount: 50 });
    expect(await prisma.requisitionExpense.count({ where: { requisitionId: req.id } })).toBe(2);
  });
});

describe("warranty reminder", () => {
  it("lists equipment whose warranty ends within 30 days in today's tasks", async () => {
    const categoryId = (await prisma.equipmentCategory.findFirstOrThrow()).id;
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const far = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10);
    await createEquipment(asset, { name: "เครื่องพิมพ์", categoryId, registeredAt: "2026-01-01", warrantyUntil: soon });
    await createEquipment(asset, { name: "โน้ตบุ๊ก", categoryId, registeredAt: "2026-01-01", warrantyUntil: far });
    const tasks = await todayTasks(a.admin);
    expect(tasks.find((x) => x.key === "warranty")?.count).toBe(1);
    expect((await todayTasks(a.employee)).find((x) => x.key === "warranty")).toBeUndefined();
  });
});

describe("equipment depreciation", () => {
  it("depreciates straight-line by the category's useful life, to 1 baht", async () => {
    const cat = await prisma.equipmentCategory.findFirstOrThrow();
    await createEquipment(asset, {
      name: "เครื่องเชื่อม",
      categoryId: cat.id,
      registeredAt: "2025-01-01",
      purchasedAt: "2025-01-01",
      purchasePrice: 60_001,
    });
    let d = await equipmentDepreciation({ year: 2025, month: 1, categoryId: cat.id });
    expect(d.incomplete.life).toBe(1); // no useful life on the category yet

    await expect(setUsefulLife(a.employee, { items: [{ categoryId: cat.id, years: 5 }] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await setUsefulLife(a.admin, { items: [{ categoryId: cat.id, years: 5 }] });
    d = await equipmentDepreciation({ year: 2025, month: 1, categoryId: cat.id });
    const row = d.rows.find((r) => r.name === "เครื่องเชื่อม")!;
    expect(row.charge).toBe(1000); // (60,001 − 1) / 60 months
    expect(row.book).toBe(59_001);
    const end = await equipmentDepreciation({ year: 2030, month: 1, categoryId: cat.id });
    expect(end.rows.find((r) => r.name === "เครื่องเชื่อม")!.book).toBe(1);
  });
});
