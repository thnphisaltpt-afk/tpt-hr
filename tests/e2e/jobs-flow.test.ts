import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { postStockMovement } from "@/services/stock";
import { Client, rejects } from "./client";

/** Jobs over HTTP: open a job, requisitions and a vehicle trip filed under it, the summary page and its printout. */
const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

describe("job summary end to end", () => {
  let employee: Client, manager: Client, warehouse: Client, asset: Client;
  beforeAll(async () => {
    [employee, manager, warehouse, asset] = await Promise.all(["employee", "manager", "warehouse", "asset"].map((u) => Client.login(u)));
  });
  afterAll(() => db.$disconnect());

  it("two requisitions on different days add up on one job page; only managers open jobs; employees cannot see summaries", async () => {
    const [unit, mcat, admin] = await Promise.all([db.unit.findFirstOrThrow(), db.materialCategory.findFirstOrThrow(), db.user.findFirstOrThrow({ where: { username: "admin" } })]);
    const mat = await db.material.create({ data: { code: `E2E-JOBSUM-${Date.now() % 100000}`, name: "ท่อ PVC งานสรุป", unitId: unit.id, categoryId: mcat.id, unitPrice: 12.5 } });
    await prisma.$transaction((tx) =>
      postStockMovement(tx, { materialId: mat.id, type: "ADJUSTMENT", qtyChange: 50, refModule: "manual", refId: mat.id, refDocNo: "OPENING", performedById: admin.id, note: "ยอดยกมา (e2e)" }),
    );

    await rejects(employee.post("/api/jobs", { name: "ไม่ควรได้", startDate: today() }), 403);
    const job = await manager.post("/api/jobs", { name: "วางท่อประปา โกดัง 3", startDate: today(), location: "โกดัง 3" });
    expect(job.docNo).toMatch(/^JOB-/);

    const issue = async (n: number, jobId?: string) => {
      const req = await employee.post("/api/requisitions", { purpose: "วางท่อ", submit: true, jobId, items: [{ materialId: mat.id, requestedQty: n }] });
      await manager.post(`/api/requisitions/${req.id}/approve`, {});
      await warehouse.post(`/api/requisitions/${req.id}/issue`, { lines: [{ itemId: req.items[0].id, qty: n }] });
      return req;
    };
    const first = await issue(4, job.id);
    const later = await issue(6); // made without a job, added afterwards
    await employee.json(`/api/requisitions/${later.id}/job`, { method: "PUT", body: { jobId: job.id } });

    // A trip to the site with one fuel bill, dated two months back so this month's expense figures in other files stay put.
    const car = await asset.post("/api/vehicles", { plateNo: `E2E ${Date.now() % 10000}` });
    const departAt = new Date(Date.now() - 62 * 86_400_000).toISOString();
    const trip = await employee.post("/api/vehicle-trips", { vehicleId: car.id, driverName: "สมชาย", purpose: "ขนท่อไปหน้างาน", departAt, advanceAmount: 1000, jobId: job.id });
    await employee.post("/api/fuel", { vehicleId: car.id, tripId: trip.id, filledAt: departAt, liters: 20, amount: 640 });

    const summary = await manager.get(`/api/jobs/${job.id}`);
    expect(summary.requisitions.map((r: { docNo: string }) => r.docNo)).toEqual([first.docNo, later.docNo]);
    expect(summary.trips.map((t: { docNo: string }) => t.docNo)).toEqual([trip.docNo]);
    expect(summary.total.fuel).toBe("640");
    expect(summary.total.total).toBe("765"); // (4 + 6) × 12.5 + 640 fuel; the 1,000 advance is not added

    const page = await manager.page(`/jobs/${job.id}`);
    expect(page.status).toBe(200);
    for (const text of [job.docNo, "วางท่อประปา โกดัง 3", first.docNo, later.docNo, "ท่อ PVC งานสรุป", trip.docNo, "640.00", "765.00"]) expect(page.html).toContain(text);
    const printed = await manager.page(`/print/jobs/${job.id}`);
    expect(printed.status).toBe(200);
    expect(printed.html).toContain("สรุปค่าใช้จ่ายงาน");
    expect(printed.html).toContain(trip.docNo);
    expect((await manager.page(`/jobs?q=${encodeURIComponent(trip.docNo)}`)).html).toContain("765.00");
    expect((await employee.page(`/vehicle-trips/${trip.id}`)).html).toContain(job.docNo);

    await rejects(employee.get(`/api/jobs/${job.id}`), 403);
    // A protected page sends the employee to /forbidden (a 307, or a streamed redirect marker).
    const denied = await employee.page(`/jobs/${job.id}`);
    expect(denied.location ?? denied.html).toMatch(/\/forbidden/);
    expect(denied.html).not.toContain("วางท่อประปา โกดัง 3");

    await manager.post(`/api/jobs/${job.id}/close`, {});
    await rejects(employee.post("/api/requisitions", { purpose: "x", jobId: job.id, items: [{ materialId: mat.id, requestedQty: 1 }] }), 400);
  });
});
