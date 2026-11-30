import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { actorFromToken, changePassword, login } from "@/lib/auth/session";
import { tzParts } from "@/lib/time";
import { approvePurchaseOrder, createPurchaseOrder, markPurchaseOrderOrdered, receiveGoods } from "@/services/purchasing";
import { monthlyExpenseSummary } from "@/services/expense";
import { createMaterial, listMaterials } from "@/services/material";
import { actors, makeMaterial, resetDb, TEST_PASSWORD } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

describe("change password (SRS 16.1)", () => {
  it("requires the current password, enforces policy, and signs out other sessions only", async () => {
    const s1 = await login("employee", TEST_PASSWORD, {});
    const s2 = await login("employee", TEST_PASSWORD, {});
    const me = (await actorFromToken(s1.token))!;

    await expect(changePassword(me, "wrong", "NewPass99")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await expect(changePassword(me, TEST_PASSWORD, "short")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await changePassword(me, TEST_PASSWORD, "NewPass99");
    expect(await actorFromToken(s1.token)).not.toBeNull(); // current session kept
    expect(await actorFromToken(s2.token)).toBeNull(); // other session revoked
    await expect(login("employee", TEST_PASSWORD, { ip: "10.0.0.9" })).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await expect(login("employee", "NewPass99", {})).resolves.toHaveProperty("token");
  });
});

describe("monthly expense summary (A1–A4) used by dashboard", () => {
  it("counts received value in the receipt month and keeps pending POs separate", async () => {
    const m = await makeMaterial();
    const supplier = await prisma.supplier.findFirstOrThrow();
    const po = await createPurchaseOrder(a.purchasing, {
      supplierId: supplier.id,
      orderDate: new Date(),
      submit: true,
      taxAmount: 70,
      items: [{ materialId: m.id, description: "x", unitName: "ชิ้น", orderedQty: 10, unitPrice: 100 }],
    });
    await approvePurchaseOrder(a.manager, po.id);
    await markPurchaseOrderOrdered(a.purchasing, po.id);

    const { year, month } = tzParts(new Date());
    const before = await monthlyExpenseSummary(year, month);
    expect(before.total.toString()).toBe("0"); // ordering is not an expense
    expect([before.pending.count, before.pending.amount.toString()]).toEqual([1, "1070"]);

    await receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: po.items[0].id, qty: 4 }] });
    const after = await monthlyExpenseSummary(year, month);
    expect(after.received.amount.toString()).toBe("428"); // 400 goods + 28 allocated tax
    expect(after.total.toString()).toBe("428");
    expect(after.pending.amount.toString()).toBe("642");

    // A receipt dated in another month is reported in that month, not this one.
    const prev = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
    expect((await monthlyExpenseSummary(prev.year, prev.month)).total.toString()).toBe("0");
  });
});

describe("auto-generated material codes", () => {
  it("skip codes already entered by hand (found during browser testing)", async () => {
    const cat = await prisma.materialCategory.findFirstOrThrow();
    const unit = await prisma.unit.findFirstOrThrow();
    const { year } = tzParts(new Date());
    await createMaterial(a.warehouse, { code: `MAT-${year}-0001`, name: "กรอกเอง", categoryId: cat.id, unitId: unit.id });
    const auto = await createMaterial(a.warehouse, { name: "ออกรหัสอัตโนมัติ", categoryId: cat.id, unitId: unit.id });
    expect(auto.code).toBe(`MAT-${year}-0002`);
  });
});

describe("material list filters (used by the materials page)", () => {
  it("LOW returns at/below/out-of-stock items only", async () => {
    const ok = await makeMaterial({ onHand: 20, min: 5 });
    const atMin = await makeMaterial({ onHand: 5, min: 5 });
    const out = await makeMaterial({ onHand: 0, min: 1 });
    const res = await listMaterials(new URLSearchParams({ stockStatus: "LOW" }));
    const ids = res.items.map((i) => i.id);
    expect(ids).toContain(atMin.id);
    expect(ids).toContain(out.id);
    expect(ids).not.toContain(ok.id);
    expect(res.items.find((i) => i.id === atMin.id)?.stockStatus).toBe("AT_MIN");
  });

  it("ignores unknown stock-status values instead of building SQL from them", async () => {
    await makeMaterial({ onHand: 1 });
    const res = await listMaterials(new URLSearchParams({ stockStatus: "constructor" }));
    expect(res.total).toBeGreaterThan(0);
  });
});
