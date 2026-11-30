import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { toCsv } from "@/lib/csv";
import { D, sum } from "@/lib/decimal";
import { tzParts } from "@/lib/time";
import { createEquipment } from "@/services/equipment";
import { expenseTrend, monthlyExpenseReport } from "@/services/expense";
import { addMaintenanceCost, createMaintenanceOrder, transitionMaintenance, updateMaintenanceOrder } from "@/services/maintenance";
import { approvePurchaseOrder, createPurchaseOrder, markPurchaseOrderOrdered, receiveGoods } from "@/services/purchasing";
import { REPORTS, REPORT_ROW_LIMIT, parseReportFilters, totalsRow } from "@/services/reports";
import { GET as exportReport } from "@/app/api/reports/[key]/export/route";
import { POST as login } from "@/app/api/auth/login/route";
import { actor, actors, makeMaterial, resetDb, TEST_PASSWORD } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

/** One PO received in two lots (one last month), one completed repair with a department, one open repair. */
async function scenario() {
  const now = tzParts(new Date());
  const lastMonth = now.month === 1 ? { year: now.year - 1, month: 12 } : { year: now.year, month: now.month - 1 };
  const m = await makeMaterial();
  const supplier = await prisma.supplier.findFirstOrThrow();
  const po = await createPurchaseOrder(a.purchasing, {
    supplierId: supplier.id,
    orderDate: new Date(),
    submit: true,
    shippingCost: 100,
    items: [{ materialId: m.id, description: "สายไฟ, \"ทนความร้อน\"", unitName: (await prisma.unit.findFirstOrThrow()).name, orderedQty: 10, unitPrice: 100 }],
  });
  await approvePurchaseOrder(a.manager, po.id);
  await markPurchaseOrderOrdered(a.purchasing, po.id);
  const lastMonthDate = new Date(`${lastMonth.year}-${String(lastMonth.month).padStart(2, "0")}-15T10:00:00+07:00`);
  await receiveGoods(a.warehouse, po.id, { receivedAt: lastMonthDate, lines: [{ poItemId: po.items[0].id, qty: 4 }] }); // 400 + 40 shipping
  await receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: po.items[0].id, qty: 3 }] }); // 300 + 30 shipping

  const tech = await actor("tech");
  const asset = await actor("asset");
  const cat = await prisma.equipmentCategory.findFirstOrThrow();
  const dept = await prisma.department.findFirstOrThrow({ where: { code: "PRD" } });
  const eq = await createEquipment(asset, { name: "ปั๊มน้ำ", categoryId: cat.id, registeredAt: "2026-01-01" });
  const rep = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "x", symptom: "รั่ว", departmentId: dept.id });
  await transitionMaintenance(tech, rep.id, { to: "IN_PROGRESS" });
  await addMaintenanceCost(tech, rep.id, { type: "LABOR", description: "ค่าแรง", unitCost: 500 });
  await updateMaintenanceOrder(tech, rep.id, { repairDetail: "เปลี่ยนซีล" });
  await transitionMaintenance(tech, rep.id, { to: "COMPLETED" });
  const open = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "y", symptom: "สั่น" });
  await transitionMaintenance(tech, open.id, { to: "IN_PROGRESS" });
  await addMaintenanceCost(tech, open.id, { type: "PARTS", description: "อะไหล่", unitCost: 999 }); // open → not an expense yet
  return { now, lastMonth, dept, po };
}

describe("Test 9: monthly expense figures", () => {
  it("cards equal the sum of detail lines; receipts count in their own month; pending stays separate", async () => {
    const { now, lastMonth, dept } = await scenario();
    const r = await monthlyExpenseReport({ year: now.year, month: now.month });
    expect(r.received.amount.toString()).toBe("330");
    expect(r.maintenance.amount.toString()).toBe("500");
    expect(r.total.toString()).toBe("830");
    expect(sum(r.lines.map((l) => l.amount)).toString()).toBe(r.total.toString());
    expect([r.pending.count, r.pending.amount.toString()]).toEqual([1, "330"]); // 1100 total − 440 − 330

    const prev = await monthlyExpenseReport({ year: lastMonth.year, month: lastMonth.month });
    expect(prev.total.toString()).toBe("440");

    const onlyMaint = await monthlyExpenseReport({ year: now.year, month: now.month, type: "MAINTENANCE" });
    expect(onlyMaint.total.toString()).toBe("500");
    const byDept = await monthlyExpenseReport({ year: now.year, month: now.month, departmentId: dept.id });
    expect([byDept.received.amount.toString(), byDept.maintenance.amount.toString()]).toEqual(["0", "500"]);
    const otherDept = await prisma.department.findFirstOrThrow({ where: { code: "ADM" } });
    expect((await monthlyExpenseReport({ year: now.year, month: now.month, departmentId: otherDept.id })).total.toString()).toBe("0");

    const trend = await expenseTrend(2);
    expect(trend.map((t) => t.total)).toEqual([440, 830]);
  });
});

describe("report registry (SRS 13)", () => {
  it("every report runs with and without filters and returns rows matching its columns", async () => {
    await scenario();
    for (const def of REPORTS) {
      for (const qs of ["", "from=2020-01-01&to=2099-12-31", "q=zz-no-match"]) {
        const rows = await def.run(parseReportFilters(new URLSearchParams(qs)), 100);
        for (const r of rows) expect(r, `${def.key} ${qs}`).toHaveLength(def.columns.length);
        if (qs.startsWith("q=") && def.filters.includes("q")) expect(rows, def.key).toHaveLength(0);
      }
    }
    expect(REPORTS).toHaveLength(17); // + fuel-bills, vehicle-trips, job-costs (v1.20)
  });

  it("purchase-order report keeps received and outstanding apart; totals reconcile", async () => {
    await scenario();
    const def = REPORTS.find((r) => r.key === "purchase-orders")!;
    const rows = await def.run(parseReportFilters(new URLSearchParams()), 100);
    const t = totalsRow(def, rows)!;
    const idx = (h: string) => def.columns.findIndex((c) => c.header === h);
    expect([t[idx("ยอดรวม")], t[idx("รับสินค้าแล้ว")], t[idx("ค้างรับ")]]).toEqual([1100, 770, 330]);
  });

  it("low-stock report lists only items at or under minimum", async () => {
    await makeMaterial({ onHand: 50, min: 10 });
    const low = await makeMaterial({ onHand: 3, min: 10 });
    const def = REPORTS.find((r) => r.key === "low-stock")!;
    const rows = await def.run({}, 100);
    expect(rows.map((r) => r[0])).toEqual([low.code]);
    expect(rows[0].at(-1)).toBe(7);
  });

  it("date filter uses the record's own date (month filter is real, not cosmetic — SRS 18.3)", async () => {
    const { lastMonth } = await scenario();
    const def = REPORTS.find((r) => r.key === "goods-receipts")!;
    const rows = await def.run(parseReportFilters(new URLSearchParams({ year: String(lastMonth.year), month: String(lastMonth.month) })), 100);
    expect(rows).toHaveLength(1);
    expect(D(rows[0][8] as number).toString()).toBe("440");
  });
});

describe("CSV export (SRS 13.3)", () => {
  it("UTF-8 BOM, quoting, and formula-injection guard", () => {
    const csv = toCsv(["ชื่อ", "ยอด"], [["สายไฟ, \"ทน\"", 1.5], ["=HYPERLINK(\"x\")", -3], ["+cmd", null]]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe("ชื่อ,ยอด");
    expect(lines[1]).toBe('"สายไฟ, ""ทน""",1.5');
    expect(lines[2]).toBe(`"'=HYPERLINK(""x"")",-3`);
    expect(lines[3]).toBe("'+cmd,");
  });

  async function cookieFor(username: string) {
    const res = await login(new Request("http://t/api/auth/login", { method: "POST", body: JSON.stringify({ username, password: TEST_PASSWORD }) }));
    return res.headers.get("set-cookie")!.split(";")[0];
  }
  const call = (key: string, cookie: string, qs = "") =>
    exportReport(new Request(`http://t/api/reports/${key}/export?${qs}`, { headers: { cookie } }), { params: Promise.resolve({ key }) });

  it("requires report:export, uses the screen filters, and is audit-logged", async () => {
    await scenario();
    expect((await call("purchase-orders", await cookieFor("employee"))).status).toBe(403);
    expect((await call("purchase-orders", await cookieFor("warehouse"))).status).toBe(403); // can read, cannot export

    const res = await call("goods-receipts", await cookieFor("manager"), "q=GR-");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 BOM on the wire (TextDecoder would hide it)
    const text = new TextDecoder().decode(bytes);
    expect(text.split("\r\n").filter(Boolean)).toHaveLength(1 + 2 + 1); // header + 2 receipts + totals
    expect(text).toContain("\r\nรวม,");
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "EXPORT" } });
    expect(log.refDocNo).toBe("goods-receipts");
    expect((log.newValue as { filters: Record<string, string> }).filters).toEqual({ q: "GR-" });

    expect((await call("no-such-report", await cookieFor("manager"))).status).toBe(404);
  });

  it("labels a truncated CSV total as covering only the exported rows", async () => {
    const def = REPORTS.find((report) => report.key === "goods-receipts")!;
    const rows = Array.from({ length: REPORT_ROW_LIMIT + 1 }, (_, i) => [
      `GR-${i}`, null, null, null, null, 1, 0, 0, 1,
    ]);
    const run = vi.spyOn(def, "run").mockResolvedValue(rows);
    try {
      const res = await call(def.key, await cookieFor("manager"));
      expect(res.status).toBe(200);
      const lines = (await res.text()).split("\r\n").filter(Boolean);
      expect(lines).toHaveLength(REPORT_ROW_LIMIT + 3);
      expect(lines[REPORT_ROW_LIMIT + 1]).toBe(`รวมเฉพาะรายการที่ส่งออก,,,,,${REPORT_ROW_LIMIT},0,0,${REPORT_ROW_LIMIT}`);
      expect(lines[REPORT_ROW_LIMIT + 2]).toContain(REPORT_ROW_LIMIT.toLocaleString());
    } finally {
      run.mockRestore();
    }
  });
});
