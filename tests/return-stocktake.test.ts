import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { approveRequisition, createRequisition, issueRequisition } from "@/services/requisition";
import { acceptMaterialReturn, createMaterialReturn } from "@/services/material-return";
import { approveStocktake, createStocktake, recordCounts, submitStocktake } from "@/services/stocktake";
import { actors, ledger, makeMaterial, onHand, resetDb, twinOnHand } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

/** Material with 100 on hand, of which 20 issued to the employee → 80 left. */
async function issued20() {
  const m = await makeMaterial({ onHand: 100 });
  const req = await createRequisition(a.employee, { purpose: "งานติดตั้ง", submit: true, items: [{ materialId: m.id, requestedQty: 20 }] });
  await approveRequisition(a.manager, req.id);
  await issueRequisition(a.warehouse, req.id, { lines: [{ itemId: req.items[0].id, qty: 20 }] });
  return { m, req, reqItemId: req.items[0].id };
}

describe("Test 6: leftover material return", () => {
  it("usable returns go to the reusable twin after inspection, not back into new stock", async () => {
    const { m, req, reqItemId } = await issued20();
    expect(await onHand(m.id)).toBe("80");

    const ret = await createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: reqItemId, usedQty: 12, returnQty: 8 }] });
    expect(ret.docNo).toMatch(/^RET-/);
    expect(await onHand(m.id)).toBe("80"); // not yet inspected

    await acceptMaterialReturn(a.warehouse, ret.id, { items: [{ itemId: ret.items[0].id, acceptedQty: 6, condition: "USABLE" }] });
    expect(await onHand(m.id)).toBe("80");
    expect(await twinOnHand(m.id)).toBe("6");
    const twin = await prisma.material.findUniqueOrThrow({ where: { reuseOfId: m.id }, include: { category: true } });
    expect([twin.code, twin.name, twin.category.code, twin.unitId]).toEqual([`${m.code}-R`, `${m.name} (ใช้ซ้ำ)`, "REUSE", m.unitId]);
    const last = (await ledger(twin.id)).at(-1)!;
    expect([last.type, last.qtyChange.toString(), last.refDocNo]).toEqual(["RETURN", "6", ret.docNo]);

    // A second usable return reuses the same twin.
    const ret2 = await createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: reqItemId, returnQty: 2 }] });
    await acceptMaterialReturn(a.warehouse, ret2.id, { items: [{ itemId: ret2.items[0].id, acceptedQty: 2, condition: "USABLE" }] });
    expect(await twinOnHand(m.id)).toBe("8");
    expect(await prisma.material.count({ where: { reuseOfId: m.id } })).toBe(1);

    // Twins are offered on requisitions while they hold stock, never on purchase orders.
    const { materialOptions } = await import("@/lib/options");
    expect((await materialOptions()).some((o) => o.value === twin.id)).toBe(true);
    expect((await materialOptions({ forPurchase: true })).some((o) => o.value === twin.id)).toBe(false);
  });

  it("a return without a requisition takes any material, valued at its unit price, and blank lines are skipped", async () => {
    const m = await makeMaterial({ onHand: 10 });
    const ret = await createMaterialReturn(a.employee, {
      requisitionId: "",
      items: [
        { materialId: m.id, returnQty: 3 },
        { materialId: m.id, returnQty: "" as unknown as number },
      ],
    });
    expect(ret.requisitionId).toBeNull();
    expect(ret.items).toHaveLength(1);
    expect(ret.items[0].issuedQty).toBeNull();
    await acceptMaterialReturn(a.warehouse, ret.id, { items: [{ itemId: ret.items[0].id, acceptedQty: 3, condition: "USABLE" }] });
    expect(await onHand(m.id)).toBe("10");
    expect(await twinOnHand(m.id)).toBe("3");
    const last = (await ledger((await prisma.material.findUniqueOrThrow({ where: { reuseOfId: m.id } })).id)).at(-1)!;
    expect([last.type, last.qtyChange.toString(), last.unitCost?.toString()]).toEqual(["RETURN", "3", m.unitPrice.toString()]);
  });

  it("used up with nothing to return closes at once, keeps stock, and the line is no longer returnable", async () => {
    const { m, req, reqItemId } = await issued20();
    const ret = await createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: reqItemId, usedQty: 20, returnQty: 0 }] });
    expect(ret.status).toBe("ACCEPTED");
    expect(await onHand(m.id)).toBe("80");
    await expect(createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: reqItemId, returnQty: 1 }] })).rejects.toThrow();
  });

  it("the returner's condition is kept and the warehouse can still change it", async () => {
    const { m, req, reqItemId } = await issued20();
    const ret = await createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: reqItemId, returnQty: 4, condition: "DAMAGED" }] });
    expect(ret.items[0].condition).toBe("DAMAGED");
    await acceptMaterialReturn(a.warehouse, ret.id, { items: [{ itemId: ret.items[0].id, acceptedQty: 4, condition: "USABLE" }] });
    expect(await twinOnHand(m.id)).toBe("4");
  });

  it("a return needs at least one line with a quantity", async () => {
    const { req, reqItemId } = await issued20();
    await expect(createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: reqItemId, returnQty: 0 }] })).rejects.toThrow();
    const m = await makeMaterial({ onHand: 1 });
    await expect(createMaterialReturn(a.employee, { items: [{ materialId: m.id, returnQty: 0 }] })).rejects.toThrow();
  });

  it("damaged returns are recorded but do not enter stock (A9)", async () => {
    const { m, req, reqItemId } = await issued20();
    const ret = await createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: reqItemId, returnQty: 5 }] });
    await acceptMaterialReturn(a.warehouse, ret.id, { items: [{ itemId: ret.items[0].id, acceptedQty: 5, condition: "DAMAGED" }] });
    expect(await onHand(m.id)).toBe("80");
    expect(await twinOnHand(m.id)).toBe("0");
    const item = await prisma.materialReturnItem.findUniqueOrThrow({ where: { id: ret.items[0].id } });
    expect([item.acceptedQty?.toString(), item.condition]).toEqual(["5", "DAMAGED"]);
  });

  it("cannot return more than was issued, including quantity reserved by another open return", async () => {
    const { req, reqItemId } = await issued20();
    await expect(createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: reqItemId, returnQty: 21 }] })).rejects.toMatchObject({
      code: "OVER_RETURN",
    });
    await createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: reqItemId, returnQty: 15 }] });
    await expect(createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: reqItemId, returnQty: 6 }] })).rejects.toMatchObject({
      code: "OVER_RETURN",
    });
  });

  it("accepting the same return twice is refused", async () => {
    const { m, req, reqItemId } = await issued20();
    const ret = await createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: reqItemId, returnQty: 4 }] });
    const input = { items: [{ itemId: ret.items[0].id, acceptedQty: 4, condition: "USABLE" as const }] };
    await acceptMaterialReturn(a.warehouse, ret.id, input);
    await expect(acceptMaterialReturn(a.warehouse, ret.id, input)).rejects.toMatchObject({ code: "ALREADY_PROCESSED" });
    expect(await onHand(m.id)).toBe("80");
    expect(await twinOnHand(m.id)).toBe("4");
  });
});

describe("Test 8: stocktake", () => {
  it("recorded counts do not change stock until approved; approval posts the variance", async () => {
    const m = await makeMaterial({ onHand: 50 });
    const st = await createStocktake(a.warehouse, { countDate: new Date(), materialIds: [m.id] });
    const itemId = st.items[0].id;
    expect(st.items[0].systemQty.toString()).toBe("50");

    await recordCounts(a.warehouse, st.id, { items: [{ itemId, countedQty: 47 }] });
    await expect(submitStocktake(a.warehouse, st.id)).rejects.toMatchObject({ code: "VALIDATION_ERROR" }); // reason required
    await recordCounts(a.warehouse, st.id, { items: [{ itemId, countedQty: 47, varianceReason: "ชำรุดระหว่างจัดเก็บ" }] });
    await submitStocktake(a.warehouse, st.id);
    expect(await onHand(m.id)).toBe("50"); // counted + submitted, still unchanged

    await expect(approveStocktake(a.warehouse, st.id)).rejects.toMatchObject({ status: 403 }); // counter lacks approve permission
    await approveStocktake(a.manager, st.id);
    expect(await onHand(m.id)).toBe("47");

    const last = (await ledger(m.id)).at(-1)!;
    expect([last.type, last.qtyBefore.toString(), last.qtyChange.toString(), last.qtyAfter.toString(), last.approvedById]).toEqual([
      "ADJUSTMENT",
      "50",
      "-3",
      "47",
      a.manager.id,
    ]);
    const item = await prisma.stocktakeItem.findUniqueOrThrow({ where: { id: itemId } });
    expect([item.systemQty.toString(), item.countedQty?.toString(), item.variance?.toString()]).toEqual(["50", "47", "-3"]);
  });

  it("adjusts by variance, preserving movements that happened between count and approval (A6)", async () => {
    const m = await makeMaterial({ onHand: 50 });
    const st = await createStocktake(a.warehouse, { countDate: new Date(), materialIds: [m.id] });
    await recordCounts(a.warehouse, st.id, { items: [{ itemId: st.items[0].id, countedQty: 48, varianceReason: "สูญหาย" }] });
    await submitStocktake(a.warehouse, st.id);

    const req = await createRequisition(a.employee, { purpose: "x", submit: true, items: [{ materialId: m.id, requestedQty: 10 }] });
    await approveRequisition(a.manager, req.id);
    await issueRequisition(a.warehouse, req.id, { lines: [{ itemId: req.items[0].id, qty: 10 }] });

    await approveStocktake(a.manager, st.id);
    expect(await onHand(m.id)).toBe("38"); // 50 − 10 issued − 2 variance
  });
});
