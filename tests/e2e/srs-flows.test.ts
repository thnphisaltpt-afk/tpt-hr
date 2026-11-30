import { readdirSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, rejects } from "./client";

/**
 * SRS Tests 1–14 end-to-end: every action goes through HTTP against the production build
 * (login cookie → middleware → withApi permission check → service → PostgreSQL). Prisma is used
 * only to look up seeded ids and to read back what the database actually holds.
 * The tests run in order and build on each other, like a real working month.
 */
const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
afterAll(() => db.$disconnect());

let admin: Client, manager: Client, asset: Client, warehouse: Client, warehouse2: Client, purchasing: Client, tech: Client, employee: Client, auditor: Client;
const now = new Date();
const year = now.getFullYear();
const month = now.getMonth() + 1;
const today = now.toISOString().slice(0, 10);
const prev = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };

const onHand = async (id: string) => (await db.material.findUniqueOrThrow({ where: { id } })).quantityOnHand.toString();
const eqStatus = async (id: string) => (await db.equipment.findUniqueOrThrow({ where: { id } })).status;

const ids = {} as { eqCat: string; matCat: string; unit: string; supplier: string; material: string; equipment: string; req: string; reqItem: string; po: string };

beforeAll(async () => {
  [admin, manager, asset, warehouse, warehouse2, purchasing, tech, employee, auditor] = await Promise.all(
    ["admin", "manager", "asset", "warehouse", "warehouse2", "purchasing", "tech", "employee", "auditor"].map((u) => Client.login(u)),
  );
  ids.eqCat = (await db.equipmentCategory.findFirstOrThrow()).id;
  ids.matCat = (await db.materialCategory.findFirstOrThrow()).id;
  ids.unit = (await db.unit.findFirstOrThrow()).id;
  ids.supplier = (await db.supplier.findFirstOrThrow()).id;
});

const newEquipment = (c: Client, name: string, code?: string) => c.post("/api/equipment", { name, code, categoryId: ids.eqCat, registeredAt: today });

describe("Test 1: equipment register", () => {
  it("adds, edits, searches, opens and refuses a duplicate code", async () => {
    const eq = await newEquipment(asset, "สว่านไฟฟ้า E2E", "E2E-EQ-001");
    ids.equipment = eq.id;
    expect(eq.status).toBe("AVAILABLE");

    await rejects(newEquipment(asset, "สว่านไฟฟ้า E2E", "E2E-EQ-001"), 409); // a shared code is fine only with a different name

    await asset.json(`/api/equipment/${eq.id}`, { method: "PUT", body: { name: "สว่านไฟฟ้า E2E (แก้ไข)", code: "E2E-EQ-001", categoryId: ids.eqCat, registeredAt: today } });
    expect((await db.equipment.findUniqueOrThrow({ where: { id: eq.id } })).name).toBe("สว่านไฟฟ้า E2E (แก้ไข)");

    const found = await asset.get(`/api/equipment?q=${encodeURIComponent("E2E-EQ-001")}`);
    expect(found.items.map((e: { id: string }) => e.id)).toEqual([eq.id]);

    const page = await asset.page(`/equipment/${eq.id}`);
    expect(page.status).toBe(200);
    expect(page.html).toContain("สว่านไฟฟ้า E2E (แก้ไข)");
  });
});

describe("Test 2: maintenance linked to equipment status", () => {
  it("reporting sets 'under repair'; it only returns to available when every open repair is closed", async () => {
    const r1 = await employee.post("/api/maintenance", { equipmentId: ids.equipment, repairType: "ไฟฟ้า", symptom: "เปิดไม่ติด", blocksUsage: true });
    expect(await eqStatus(ids.equipment)).toBe("UNDER_REPAIR");
    const r2 = await employee.post("/api/maintenance", { equipmentId: ids.equipment, repairType: "กลไก", symptom: "หัวจับหลวม", blocksUsage: true });

    await tech.post(`/api/maintenance/${r1.id}/transition`, { to: "IN_PROGRESS" });
    await tech.post(`/api/maintenance/${r1.id}/costs`, { type: "LABOR", description: "ค่าแรงช่าง", quantity: 1, unitCost: 500 });
    await tech.post(`/api/maintenance/${r1.id}/transition`, { to: "COMPLETED", note: "เปลี่ยนสวิตช์", equipmentStatusAfter: "AVAILABLE" });
    expect(await eqStatus(ids.equipment)).toBe("UNDER_REPAIR"); // r2 still open

    await tech.post(`/api/maintenance/${r2.id}/transition`, { to: "CANCELLED", note: "แจ้งซ้ำ" });
    expect(await eqStatus(ids.equipment)).toBe("AVAILABLE");
    expect((await db.maintenanceOrder.findUniqueOrThrow({ where: { id: r1.id } })).totalCost.toString()).toBe("500");
  });
});

describe("Test 3: purchase and partial receipts", () => {
  it("stock rises only by what is actually received, across several receipts", async () => {
    const m = await warehouse.post("/api/materials", { name: "ถุงมือ E2E", categoryId: ids.matCat, unitId: ids.unit, minQuantity: 5, unitPrice: 10 });
    ids.material = m.id;
    expect(await onHand(m.id)).toBe("0");

    const po = await purchasing.post("/api/purchase-orders", {
      supplierId: ids.supplier,
      orderDate: today,
      submit: true,
      items: [{ materialId: m.id, description: "ถุงมือ", orderedQty: 100, unitName: "คู่", unitPrice: 10 }],
    });
    ids.po = po.id;
    await rejects(purchasing.post(`/api/purchase-orders/${po.id}/approve`, {}), 403); // purchasing cannot approve
    await manager.post(`/api/purchase-orders/${po.id}/approve`, {});
    expect(await onHand(m.id)).toBe("0"); // approval never moves stock
    await purchasing.post(`/api/purchase-orders/${po.id}/order`, {});

    const line = po.items[0].id;
    await warehouse.post(`/api/purchase-orders/${po.id}/receive`, { lines: [{ poItemId: line, qty: 60 }] });
    expect(await onHand(m.id)).toBe("60");
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).status).toBe("PARTIALLY_RECEIVED");

    await rejects(warehouse.post(`/api/purchase-orders/${po.id}/receive`, { lines: [{ poItemId: line, qty: 41 }] }), 409);
    await warehouse.post(`/api/purchase-orders/${po.id}/receive`, { lines: [{ poItemId: line, qty: 40 }] });
    expect(await onHand(m.id)).toBe("100");
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).status).toBe("RECEIVED");
  });
});

describe("Test 4 + 5: requisition, approval and partial issue", () => {
  it("approval does not move stock; partial issues match the ledger; over-issue is refused", async () => {
    const req = await employee.post("/api/requisitions", { purpose: "งานประกอบ E2E", submit: true, items: [{ materialId: ids.material, requestedQty: 30 }] });
    ids.req = req.id;
    ids.reqItem = req.items[0].id;
    await rejects(employee.post(`/api/requisitions/${req.id}/approve`, {}), 403);
    await manager.post(`/api/requisitions/${req.id}/approve`, {});
    expect(await onHand(ids.material)).toBe("100"); // Test 4

    await warehouse.post(`/api/requisitions/${req.id}/issue`, { lines: [{ itemId: ids.reqItem, qty: 10 }] });
    expect(await onHand(ids.material)).toBe("90");
    expect((await db.requisition.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("PARTIALLY_ISSUED");
    await rejects(warehouse.post(`/api/requisitions/${req.id}/issue`, { lines: [{ itemId: ids.reqItem, qty: 21 }] }), 409);
    await warehouse.post(`/api/requisitions/${req.id}/issue`, { lines: [{ itemId: ids.reqItem, qty: 20 }] });
    expect(await onHand(ids.material)).toBe("70");

    const ledger = await db.stockTransaction.findMany({ where: { materialId: ids.material }, orderBy: { txNo: "asc" } });
    expect(ledger.map((t) => `${t.type}:${t.qtyChange}:${t.qtyAfter}`)).toEqual(["RECEIPT:60:60", "RECEIPT:40:100", "ISSUE:-10:90", "ISSUE:-20:70"]);
  });
});

describe("Test 6: leftover material return", () => {
  it("stock rises only by the quantity accepted as usable", async () => {
    const ret = await employee.post("/api/material-returns", { requisitionId: ids.req, items: [{ requisitionItemId: ids.reqItem, usedQty: 22, returnQty: 8 }] });
    expect(await onHand(ids.material)).toBe("70");
    await rejects(employee.post(`/api/material-returns/${ret.id}/accept`, { items: [{ itemId: ret.items[0].id, acceptedQty: 8, condition: "USABLE" }] }), 403);
    await warehouse.post(`/api/material-returns/${ret.id}/accept`, { items: [{ itemId: ret.items[0].id, acceptedQty: 6, condition: "USABLE" }] });
    expect(await onHand(ids.material)).toBe("70"); // reusable leftovers go to the twin, not new stock
    expect((await db.material.findUniqueOrThrow({ where: { reuseOfId: ids.material } })).quantityOnHand.toString()).toBe("6");
  });
});

describe("Test 7: equipment loan, partial and full return", () => {
  it("statuses and history follow each step", async () => {
    const e1 = await newEquipment(asset, "กล้อง E2E");
    const e2 = await newEquipment(asset, "ขาตั้ง E2E");
    const due = new Date(Date.now() + 3 * 86400_000).toISOString();
    // Borrowing is a requisition now: approve the document, then hand over its equipment part.
    const req = await employee.post("/api/loans", { purpose: "ถ่ายงาน", dueAt: due, submit: true, equipmentIds: [e1.id, e2.id] });
    const loan = { id: req.loanId as string };
    await rejects(manager.post(`/api/loans/${loan.id}/approve`, {}), 409); // only via the requisition
    await manager.post(`/api/requisitions/${req.id}/approve`, {});
    await asset.post(`/api/loans/${loan.id}/issue`, {});
    expect((await db.requisition.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("ISSUED");
    expect([await eqStatus(e1.id), await eqStatus(e2.id)]).toEqual(["ON_LOAN", "ON_LOAN"]);

    const items = await db.loanItem.findMany({ where: { loanId: loan.id } });
    const item = (eqId: string) => items.find((i) => i.equipmentId === eqId)!.id;
    await asset.post(`/api/loans/${loan.id}/return`, { items: [{ loanItemId: item(e1.id), conditionAfter: "GOOD" }] });
    expect((await db.loan.findUniqueOrThrow({ where: { id: loan.id } })).status).toBe("PARTIALLY_RETURNED");
    expect([await eqStatus(e1.id), await eqStatus(e2.id)]).toEqual(["AVAILABLE", "ON_LOAN"]);

    await asset.post(`/api/loans/${loan.id}/return`, { items: [{ loanItemId: item(e2.id), conditionAfter: "GOOD" }] });
    expect((await db.loan.findUniqueOrThrow({ where: { id: loan.id } })).status).toBe("RETURNED");
    expect(await eqStatus(e2.id)).toBe("AVAILABLE");
    const history = await db.statusHistory.findMany({ where: { module: "loan", refId: loan.id }, orderBy: { createdAt: "asc" } });
    expect(history.map((h) => h.toStatus)).toEqual(["PENDING_APPROVAL", "APPROVED", "ON_LOAN", "PARTIALLY_RETURNED", "RETURNED"]);
  });
});

describe("Test 8: stocktake", () => {
  it("a count that differs does not change stock until approved", async () => {
    const st = await warehouse.post("/api/stocktakes", { countDate: today, kind: "MATERIAL", materialIds: [ids.material] });
    await warehouse.post(`/api/stocktakes/${st.id}/counts`, { items: [{ itemId: st.items[0].id, countedQty: 70, varianceReason: "ชำรุดระหว่างจัดเก็บ" }] });
    await warehouse.post(`/api/stocktakes/${st.id}/submit`, {});
    expect(await onHand(ids.material)).toBe("76");
    await rejects(warehouse.post(`/api/stocktakes/${st.id}/approve`, {}), 403);
    await manager.post(`/api/stocktakes/${st.id}/approve`, {});
    expect(await onHand(ids.material)).toBe("70");
  });
});

describe("Test 9 + 11: monthly expenses and month filters", () => {
  it("separates received purchases, maintenance and pending orders; month filters show only that month", async () => {
    // Received last month (backdated): counts in last month only.
    const old = await purchasing.post("/api/purchase-orders", {
      supplierId: ids.supplier,
      orderDate: `${prev.year}-${String(prev.month).padStart(2, "0")}-20`,
      submit: true,
      items: [{ description: "น้ำมันหล่อลื่น", orderedQty: 3, unitName: "ลิตร", unitPrice: 77 }],
    });
    await manager.post(`/api/purchase-orders/${old.id}/approve`, {});
    await purchasing.post(`/api/purchase-orders/${old.id}/order`, {});
    await warehouse.post(`/api/purchase-orders/${old.id}/receive`, {
      receivedAt: new Date(prev.year, prev.month - 1, 25, 10).toISOString(),
      lines: [{ poItemId: old.items[0].id, qty: 3 }],
    });
    // Ordered, not received: a commitment, not an expense.
    const pending = await purchasing.post("/api/purchase-orders", {
      supplierId: ids.supplier,
      orderDate: today,
      submit: true,
      items: [{ description: "ใบเลื่อย", orderedQty: 5, unitName: "ใบ", unitPrice: 20 }],
    });
    await manager.post(`/api/purchase-orders/${pending.id}/approve`, {});
    await purchasing.post(`/api/purchase-orders/${pending.id}/order`, {});

    const thisMonth = (await manager.page(`/expenses?year=${year}&month=${month}`)).html;
    expect(thisMonth).toContain("1,000.00"); // received this month (100 × 10)
    expect(thisMonth).toContain("500.00"); // maintenance closed this month
    expect(thisMonth).toContain("1,500.00"); // total
    expect(thisMonth).toContain("100.00"); // pending order
    // The 6-month chart above shows other months on purpose; the month filter applies to the detail table below it.
    expect(thisMonth.replace(/<script[\s\S]*?<\/script>/g, "").split("รายละเอียดค่าใช้จ่าย").pop()).not.toContain("231.00");
    const lastMonth = (await manager.page(`/expenses?year=${prev.year}&month=${prev.month}`)).html;
    expect(lastMonth).toContain("231.00"); // 3 × 77

    // Test 11: list APIs filter by real dates.
    for (const path of ["/api/requisitions", "/api/purchase-orders", "/api/loans", "/api/maintenance", "/api/stocktakes"]) {
      const cur = await manager.get(`${path}?year=${year}&month=${month}`);
      const fut = await manager.get(`${path}?year=${next.year}&month=${next.month}`);
      expect(cur.total, path).toBeGreaterThan(0);
      expect(fut.total, path).toBe(0);
    }
    const lastMonthPos = await manager.get(`/api/purchase-orders?year=${prev.year}&month=${prev.month}`);
    expect(lastMonthPos.items.map((p: { id: string }) => p.id)).toEqual([old.id]);
  });
});

describe("Test 10: A4 printed report", () => {
  it("the print page is A4 and carries no website menu", async () => {
    const { status, html } = await manager.page(`/print/expenses?year=${year}&month=${month}`);
    expect(status).toBe(200);
    expect(html).toContain("รายงานค่าใช้จ่ายประจำเดือน");
    expect(html).toMatch(/size:\s*A4/);
    expect(html).not.toContain('aria-label="เมนูหลัก"');
    expect(html).not.toContain("<aside");
    expect(html).toContain("1,500.00");
  });
});

describe("Test 12: permissions are enforced by the server", () => {
  it("users without permission cannot change or delete data through the API", async () => {
    await rejects(employee.post("/api/purchase-orders", { supplierId: ids.supplier, orderDate: today, items: [{ description: "x", orderedQty: 1, unitName: "x", unitPrice: 1 }] }), 403);
    await rejects(employee.json(`/api/materials/${ids.material}`, { method: "PUT", body: { name: "แอบแก้", categoryId: ids.matCat, unitId: ids.unit } }), 403);
    await rejects(employee.json(`/api/equipment/${ids.equipment}`, { method: "DELETE", body: { reason: "x" } }), 403);
    await rejects(auditor.post("/api/requisitions", { purpose: "x", items: [{ materialId: ids.material, requestedQty: 1 }] }), 403);
    await rejects(tech.post("/api/backups"), 403);
    await rejects(employee.post("/api/users", { username: "hacker", fullName: "x", roles: ["ADMIN"] }), 403);

    const anon = new Client("anonymous");
    expect((await anon.raw("/api/materials")).status).toBe(401);
    // A protected page sends the employee to /forbidden (a 307, or a streamed redirect marker) and never renders other users.
    const users = await employee.page("/settings/users");
    expect(users.location ?? users.html).toMatch(/\/forbidden/);
    expect(users.html).not.toContain("warehouse2");
    expect(users.html).not.toContain("ผู้ตรวจสอบ ภายใน");
    expect((await db.material.findUniqueOrThrow({ where: { id: ids.material } })).name).toBe("ถุงมือ E2E");
  });
});

describe("Test 13: two users at once", () => {
  it("two clerks issuing the same requisition simultaneously cannot over-issue; a repeated request is applied once", async () => {
    const req = await employee.post("/api/requisitions", { purpose: "แข่งกันจ่าย", submit: true, items: [{ materialId: ids.material, requestedQty: 10 }] });
    await manager.post(`/api/requisitions/${req.id}/approve`, {});
    const body = { lines: [{ itemId: req.items[0].id, qty: 10 }] };
    const results = await Promise.allSettled([warehouse.post(`/api/requisitions/${req.id}/issue`, body), warehouse2.post(`/api/requisitions/${req.id}/issue`, body)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await onHand(ids.material)).toBe("60");

    // Same Idempotency-Key twice (double click / network retry) → one requisition.
    const key = "e2e-double-submit-1";
    const payload = { purpose: "กดซ้ำ", items: [{ materialId: ids.material, requestedQty: 1 }] };
    const [a, b] = await Promise.all([employee.post("/api/requisitions", payload, key).catch((e) => e), employee.post("/api/requisitions", payload, key).catch((e) => e)]);
    const created = await db.requisition.count({ where: { purpose: "กดซ้ำ" } });
    expect(created).toBe(1);
    expect([a, b].some((r) => r?.id)).toBe(true);
  });
});

describe("Every screen renders with real data", () => {
  const REPORTS = ["equipment-register", "equipment-status", "maintenance-history", "stock-on-hand", "low-stock", "stock-movements", "requisitions", "loans", "material-returns", "purchase-orders", "goods-receipts", "monthly-expense", "stocktake-results"];
  const broken = (html: string) => /Application error|Internal Server Error|This page could not be found/i.test(html);

  it("every page opens for the admin without a server error", async () => {
    const one = async (q: Promise<{ id: string } | null>) => (await q)?.id;
    const d = {
      eq: await one(db.equipment.findFirst()),
      mo: await one(db.maintenanceOrder.findFirst()),
      mat: ids.material,
      req: ids.req,
      loan: await one(db.loan.findFirst()),
      ret: await one(db.materialReturn.findFirst()),
      po: ids.po,
      st: await one(db.stocktakeSession.findFirst()),
      gr: await one(db.goodsReceipt.findFirst()),
    };
    const ym = `year=${year}&month=${month}`;
    const car = await admin.post("/api/vehicles", { plateNo: "E2E 1234", brand: "Toyota" });
    const trip = await admin.post("/api/vehicle-trips", { vehicleId: car.id, driverName: "คนขับ E2E", purpose: "ทดสอบ", departAt: new Date().toISOString(), advanceAmount: 500 });
    await admin.post("/api/fuel", { vehicleId: car.id, tripId: trip.id, filledAt: new Date().toISOString(), billNo: "E2E-1", liters: 10, amount: 350 });
    const pages = [
      "/vehicles", `/vehicles/${car.id}`, "/print/vehicles", `/print/vehicles/${car.id}`,
      "/vehicle-trips", "/vehicle-trips/new", `/vehicle-trips/${trip.id}`, "/vehicle-trips/fuel", `/print/vehicle-trips/${trip.id}`,
      "/settings/data-cleanup", "/settings/data-cleanup?type=vehicles", "/settings/guide",
      "/dashboard", "/equipment", "/equipment/new", `/equipment/${d.eq}`, `/equipment/${d.eq}/edit`, `/equipment/${d.eq}/print`,
      "/maintenance", "/maintenance/new", `/maintenance/${d.mo}`,
      "/materials", "/materials/new", `/materials/${d.mat}`, `/materials/${d.mat}/edit`, `/materials/${d.mat}?${ym}`,
      "/stocktakes", "/stocktakes/new", `/stocktakes/${d.st}`, `/print/stocktakes/${d.st}`, `/print/stocktakes/${d.st}?blind=1`,
      "/requisitions", "/requisitions/new", `/requisitions/${d.req}`, `/requisitions?${ym}`,
      "/loans", "/loans/new", `/loans/${d.loan}`, `/loans?${ym}`,
      "/material-returns", "/material-returns/new", `/material-returns/${d.ret}`,
      "/purchase-orders", "/purchase-orders/new", `/purchase-orders/${d.po}`, `/purchase-orders?${ym}`,
      // A4 evidence printouts of every document type
      `/print/requisitions/${d.req}`, `/print/purchase-orders/${d.po}`, `/print/goods-receipts/${d.gr}`, `/print/loans/${d.loan}`,
      `/print/material-returns/${d.ret}`, `/print/maintenance/${d.mo}`, `/print/stocktakes/${d.st}`,
      "/reports", ...REPORTS.map((k) => `/reports/${k}?${ym}`), ...REPORTS.map((k) => `/print/reports/${k}?${ym}`),
      "/expenses", `/expenses?${ym}`, `/print/expenses?${ym}`,
      "/notifications", "/audit-logs", "/search?q=E2E", "/profile",
      "/settings", "/settings/master-data", "/settings/document-codes", "/settings/users", "/settings/roles", "/settings/backup",
    ];
    const failures: string[] = [];
    for (const p of pages) {
      const r = await admin.page(p);
      if (r.status !== 200 || broken(r.html)) failures.push(`${p} → ${r.status}${r.location ? " " + r.location : ""}`);
    }
    expect(failures).toEqual([]);

    for (const k of REPORTS) {
      const csv = await admin.raw(`/api/reports/${k}/export?${ym}`);
      expect(csv.status, k).toBe(200);
      expect(new Uint8Array(await csv.arrayBuffer()).slice(0, 3), k).toEqual(new Uint8Array([0xef, 0xbb, 0xbf])); // UTF-8 BOM for Excel
    }
  });

  it("an employee's own screens open, and other people's documents do not", async () => {
    for (const p of ["/dashboard", "/settings/guide", "/vehicles", "/vehicle-trips", "/requisitions", "/requisitions/new", "/loans", "/loans/new", "/maintenance/new", "/material-returns", "/profile"]) {
      const r = await employee.page(p);
      expect(r.status === 200 && !broken(r.html), p).toBe(true);
    }
    const spare = await newEquipment(asset, "เครื่องวัด E2E");
    const managersReq = await manager.post("/api/loans", { purpose: "ของผู้จัดการ", dueAt: new Date(Date.now() + 86400_000).toISOString(), equipmentIds: [spare.id] });
    const other = await employee.page(`/requisitions/${managersReq.id}`);
    expect(other.location ?? other.html).toMatch(/\/forbidden/);
    expect(other.html).not.toContain("ของผู้จัดการ");
    // the old loan link leads to the requisition, which is still refused
    const viaLoan = await employee.page(`/loans/${managersReq.loanId}`);
    expect(viaLoan.location ?? viaLoan.html).toMatch(/\/requisitions\/|\/forbidden/);
    expect(viaLoan.html).not.toContain("ของผู้จัดการ");
    await rejects(employee.get(`/api/loans/${managersReq.loanId}`), 403);
    await rejects(employee.get(`/api/requisitions/${managersReq.id}`), 403);
    expect((await employee.raw(`/api/purchase-orders/${ids.po}`)).status).toBe(403);
  });
});

describe("Test 14: backup and restore", () => {
  it("restores the backed-up state, checks relationships, and makes everyone sign in again", async () => {
    const backup = await admin.post("/api/backups");
    const report = await admin.post(`/api/backups/${backup.fileName}/validate`);
    expect(report).toMatchObject({ ok: true, errors: [] });
    expect(readdirSync(process.env.E2E_BACKUP_DIR!)).toContain(backup.fileName);

    const after = await warehouse.post("/api/materials", { name: "สร้างหลังสำรอง", categoryId: ids.matCat, unitId: ids.unit });
    await rejects(admin.post(`/api/backups/${backup.fileName}/restore`, { confirm: "restore" }, undefined), 400);
    const restored = await admin.json(`/api/backups/${backup.fileName}/restore`, { body: { confirm: "RESTORE" }, idempotencyKey: null });
    expect(restored.safetyBackup).toMatch(/^pre-restore-/);

    expect(await db.material.findUnique({ where: { id: after.id } })).toBeNull();
    expect(await onHand(ids.material)).toBe("60");
    expect((await admin.raw("/api/auth/me")).status).toBe(401); // sessions cleared
    const again = await Client.login("admin");
    expect((await again.get("/api/auth/me")).username).toBe("admin");
  });
});
