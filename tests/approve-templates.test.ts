import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import {
  bulkApprovePurchaseOrders,
  bulkApproveRequisitions,
} from "@/services/bulk-approve";
import { createPurchaseOrder } from "@/services/purchasing";
import { createRequisition } from "@/services/requisition";
import {
  deleteTemplate,
  listTemplates,
  saveTemplate,
} from "@/services/requisition-template";
import { actors, makeMaterial, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

describe("bulk approve", () => {
  it("approves the pending requisitions it can and reports the rest", async () => {
    const m = await makeMaterial({ onHand: 50 });
    const r1 = await createRequisition(a.employee, {
      purpose: "งาน 1",
      submit: true,
      items: [{ materialId: m.id, requestedQty: 2 }],
    });
    const r2 = await createRequisition(a.employee, {
      purpose: "งาน 2",
      submit: true,
      items: [{ materialId: m.id, requestedQty: 3 }],
    });
    const draft = await createRequisition(a.employee, {
      purpose: "ร่าง",
      submit: false,
      items: [{ materialId: m.id, requestedQty: 1 }],
    });
    const r = await bulkApproveRequisitions(a.manager, {
      ids: [r1.id, r2.id, draft.id],
    });
    expect(r.approved.sort()).toEqual([r1.docNo, r2.docNo].sort());
    expect(r.failed.map((f) => f.docNo)).toEqual([draft.docNo]);
    const after = await prisma.requisition.findMany({
      where: { id: { in: [r1.id, r2.id] } },
      include: { items: true },
    });
    expect(after.every((x) => x.status === "APPROVED")).toBe(true);
    expect(
      after.flatMap((x) =>
        x.items.map((i) => [
          i.requestedQty.toString(),
          i.approvedQty?.toString(),
        ]),
      ),
    ).toEqual(
      expect.arrayContaining([
        ["2", "2"],
        ["3", "3"],
      ]),
    );
    await expect(
      bulkApproveRequisitions(a.employee, { ids: [r1.id] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("approves purchase orders", async () => {
    const m = await makeMaterial();
    const s = await prisma.supplier.findFirstOrThrow();
    const po = await createPurchaseOrder(a.purchasing, {
      supplierId: s.id,
      orderDate: new Date(),
      submit: true,
      items: [
        {
          materialId: m.id,
          description: "x",
          unitName: "ชิ้น",
          orderedQty: 1,
          unitPrice: 10,
        },
      ],
    });
    const r = await bulkApprovePurchaseOrders(a.manager, { ids: [po.id] });
    expect(r).toEqual({ approved: [po.docNo], failed: [] });
    expect(
      (await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } }))
        .status,
    ).toBe("APPROVED");
  });
});

describe("requisition templates", () => {
  it("saves, merges duplicate materials, shares only for approvers, and lets only the owner delete", async () => {
    const m1 = await makeMaterial();
    const m2 = await makeMaterial();
    const t = await saveTemplate(a.employee, {
      name: "ชุด PPE",
      items: [
        { materialId: m1.id, qty: 2 },
        { materialId: m1.id, qty: 1 },
        { materialId: m2.id, qty: 5 },
      ],
    });
    const mine = await listTemplates(a.employee);
    expect(mine).toHaveLength(1);
    expect(mine[0].items.map((i) => [i.materialId, i.qty])).toEqual([
      [m1.id, "3"],
      [m2.id, "5"],
    ]);
    expect(await listTemplates(a.warehouse)).toHaveLength(0); // private

    await expect(
      saveTemplate(a.employee, {
        name: "แชร์",
        shared: true,
        items: [{ materialId: m1.id, qty: 1 }],
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await saveTemplate(a.manager, {
      name: "ชุดกลาง",
      shared: true,
      items: [{ materialId: m2.id, qty: 1 }],
    });
    expect((await listTemplates(a.warehouse)).map((x) => x.name)).toEqual([
      "ชุดกลาง",
    ]);

    await expect(deleteTemplate(a.warehouse, t.id)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await saveTemplate(a.employee, {
      id: t.id,
      name: "ชุด PPE ใหม่",
      items: [{ materialId: m2.id, qty: 2 }],
    });
    expect(
      (await listTemplates(a.employee)).find((x) => x.id === t.id)?.items,
    ).toHaveLength(1);
    await deleteTemplate(a.employee, t.id);
    expect(
      await prisma.requisitionTemplateItem.count({
        where: { templateId: t.id },
      }),
    ).toBe(0);
  });
});
