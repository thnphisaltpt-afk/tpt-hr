import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { writeXlsx } from "@/lib/xlsx";
import { runBulk } from "@/services/bulk-ops";
import { exportList } from "@/services/list-export";
import { approvePurchaseOrder, createPurchaseOrder, markPurchaseOrderOrdered } from "@/services/purchasing";
import { approveRequisition, createRequisition } from "@/services/requisition";
import { createStocktake } from "@/services/stocktake";
import { countSheet, importCounts } from "@/services/stocktake-sheet";
import { todayTasks } from "@/services/today";
import { actors, makeMaterial, onHand, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

describe("bulk issue (จ่ายของหลายใบเบิก)", () => {
  it("issues what is still owed on each approved requisition and skips one without enough stock", async () => {
    const m = await makeMaterial({ onHand: 10 });
    const ok = await createRequisition(a.employee, { purpose: "งาน A", submit: true, items: [{ materialId: m.id, requestedQty: 6 }] });
    const big = await createRequisition(a.employee, { purpose: "งาน B", submit: true, items: [{ materialId: m.id, requestedQty: 6 }] });
    await approveRequisition(a.manager, ok.id);
    await approveRequisition(a.manager, big.id);

    const r = await runBulk(a.warehouse, "issue-requisitions", { ids: [ok.id, big.id] });
    expect(r.approved).toEqual([ok.docNo]);
    expect(r.failed.map((f) => f.docNo)).toEqual([big.docNo]);
    expect(await onHand(m.id)).toBe("4"); // the second one no longer fits
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: ok.id } })).status).toBe("ISSUED");
    await expect(runBulk(a.employee, "issue-requisitions", { ids: [ok.id] })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("bulk receive (รับสินค้าหลายใบ)", () => {
  it("receives the outstanding quantity of every ticked purchase order", async () => {
    const m = await makeMaterial({ onHand: 0 });
    const s = await prisma.supplier.findFirstOrThrow();
    const po = await createPurchaseOrder(a.purchasing, {
      supplierId: s.id,
      orderDate: new Date(),
      submit: true,
      items: [{ materialId: m.id, description: "x", unitName: "ชิ้น", orderedQty: 7, unitPrice: 10 }],
    });
    await approvePurchaseOrder(a.manager, po.id);
    await markPurchaseOrderOrdered(a.purchasing, po.id);
    const r = await runBulk(a.warehouse, "receive-purchase-orders", { ids: [po.id] });
    expect(r).toEqual({ approved: [po.docNo], failed: [] });
    expect(await onHand(m.id)).toBe("7");
    expect((await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).status).toBe("RECEIVED");
    // Nothing left to receive: reported, not an exception.
    const again = await runBulk(a.warehouse, "receive-purchase-orders", { ids: [po.id] });
    expect(again.approved).toEqual([]);
    expect(again.failed).toHaveLength(1);
  });
});

describe("cancel drafts (ยกเลิกใบร่าง)", () => {
  it("cancels own drafts only, and never a submitted requisition", async () => {
    const m = await makeMaterial({ onHand: 5 });
    const draft = await createRequisition(a.employee, { purpose: "ร่าง", submit: false, items: [{ materialId: m.id, requestedQty: 1 }] });
    const sent = await createRequisition(a.employee, { purpose: "ส่งแล้ว", submit: true, items: [{ materialId: m.id, requestedQty: 1 }] });
    const r = await runBulk(a.employee, "cancel-requisition-drafts", { ids: [draft.id, sent.id] });
    expect(r.approved).toEqual([draft.docNo]);
    expect(r.failed.map((f) => f.docNo)).toEqual([sent.docNo]);
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe("CANCELLED");
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: sent.id } })).status).toBe("PENDING_APPROVAL");
  });
});

describe("stocktake count sheet in Excel", () => {
  it("downloads the items and records the counts from the uploaded sheet", async () => {
    const m = await makeMaterial({ onHand: 12 });
    const st = await createStocktake(a.warehouse, { countDate: new Date(), materialIds: [m.id] });
    const { file } = await countSheet(a.warehouse, st.id);
    expect(file.length).toBeGreaterThan(100);
    const code = (await prisma.material.findUniqueOrThrow({ where: { id: m.id } })).code;
    const filled = writeXlsx([
      { name: "s", rows: [["ใบตรวจนับ"], ["รหัส", "ชื่อ", "หน่วย", "ตามระบบ", "นับได้จริง", "สาเหตุของผลต่าง"], [code, "", "", 12, 10, "แตกหัก"], ["NOPE-1", "", "", 0, 3, ""]] },
    ]);
    const r = await importCounts(a.warehouse, st.id, filled);
    expect(r).toEqual({ saved: 1, unknown: ["NOPE-1"] });
    const item = await prisma.stocktakeItem.findFirstOrThrow({ where: { sessionId: st.id, materialId: m.id } });
    expect(item.countedQty?.toString()).toBe("10");
    expect(item.varianceReason).toBe("แตกหัก");
    expect(await onHand(m.id)).toBe("12"); // stock only changes on approval
  });
});

describe("list export and today's tasks", () => {
  it("exports the materials list and counts work per role", async () => {
    const m = await makeMaterial({ onHand: 1, min: 5 });
    const x = await exportList(a.warehouse, "materials", new URLSearchParams());
    expect(x.count).toBeGreaterThan(0);
    await expect(exportList(a.employee, "purchase-orders", new URLSearchParams())).rejects.toMatchObject({ code: "FORBIDDEN" });

    const req = await createRequisition(a.employee, { purpose: "งาน", submit: true, items: [{ materialId: m.id, requestedQty: 1 }] });
    const mgr = await todayTasks(a.manager);
    expect(mgr.find((t) => t.key === "req-approve")?.count).toBeGreaterThanOrEqual(1);
    const emp = await todayTasks(a.employee);
    expect(emp.find((t) => t.key === "req-approve")).toBeUndefined();
    expect(req.docNo).toBeTruthy();
  });
});
