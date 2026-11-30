import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { todayInput } from "@/lib/format";
import { upgradeBackup } from "@/services/backup";
import { acceptMaterialReturn, createMaterialReturn } from "@/services/material-return";
import { closeJob, createJob, deleteJob, getJobSummary, linkRequisitions, linkTrips, listJobs, reopenJob, setRequisitionJob, setTripJob } from "@/services/job";
import { approveRequisition, createRequisition, issueRequisition, updateRequisition } from "@/services/requisition";
import { addRequisitionExpense } from "@/services/requisition-expense";
import { createFuel, createTrip, createVehicle, returnTrip } from "@/services/vehicle";
import { actors, makeMaterial, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

const newJob = (name = "ติดตั้งระบบไฟ อาคาร B") => createJob(a.manager, { name, startDate: "2026-10-01", location: "อาคาร B" });

/** Create, approve and issue a requisition of `n` units of material `m`, optionally inside a job. */
async function issued(m: { id: string }, n: number, jobId?: string) {
  const req = await createRequisition(a.employee, { purpose: "งานเดินสายไฟ", submit: true, jobId, items: [{ materialId: m.id, requestedQty: n }] });
  await approveRequisition(a.manager, req.id);
  await issueRequisition(a.warehouse, req.id, { lines: [{ itemId: req.items[0].id, qty: n }] });
  return req;
}

describe("jobs (งาน) group several requisitions into one cost summary", () => {
  it("adds up every requisition of the job: materials − returns + advance + emergency, and materials across requisitions", async () => {
    const wire = await makeMaterial({ onHand: 100, unitPrice: 20 });
    const tape = await makeMaterial({ onHand: 50, unitPrice: 5 });
    const job = await newJob();
    expect(job.docNo).toMatch(/^JOB-\d{4}-0001$/);

    // Day 1 and day 2: two requisitions for the same job; a third one is for another job and must not count.
    const r1 = await issued(wire, 10, job.id);
    const r2 = await issued(wire, 5, job.id);
    const r3 = await createRequisition(a.employee, { purpose: "งานเทป", submit: true, jobId: job.id, items: [{ materialId: tape.id, requestedQty: 4 }] });
    await approveRequisition(a.manager, r3.id);
    await issueRequisition(a.warehouse, r3.id, { lines: [{ itemId: r3.items[0].id, qty: 4 }] });
    await issued(wire, 7); // no job

    // Leftover wire from day 1 comes back; bills on day 2.
    const ret = await createMaterialReturn(a.employee, { requisitionId: r1.id, items: [{ requisitionItemId: r1.items[0].id, usedQty: 8, returnQty: 2 }] });
    await acceptMaterialReturn(a.warehouse, ret.id, { items: [{ itemId: ret.items[0].id, acceptedQty: 2, condition: "USABLE" }] });
    await addRequisitionExpense(a.employee, r2.id, { kind: "ADVANCE", paidAt: todayInput(), description: "ค่าแรงช่างนอก", amount: 300 });
    await addRequisitionExpense(a.employee, r2.id, { kind: "EMERGENCY", paidAt: todayInput(), description: "ข้อต่อ", amount: 45.5 });

    const s = await getJobSummary(a.manager, job.id);
    expect(s.requisitions.map((r) => r.docNo)).toEqual([r1.docNo, r2.docNo, r3.docNo]);
    // wire 15 × 20 = 300, tape 4 × 5 = 20, returned 2 × 20 = 40, + 300 + 45.5
    expect(s.total.materials.toString()).toBe("320");
    expect(s.total.returned.toString()).toBe("40");
    expect(s.total.advance.toString()).toBe("300");
    expect(s.total.emergency.toString()).toBe("45.5");
    expect(s.total.total.toString()).toBe("625.5");
    const wireLine = s.materials.find((m) => m.materialId === wire.id)!;
    expect([wireLine.issued.toString(), wireLine.returned.toString(), wireLine.net.toString(), wireLine.value.toString()]).toEqual(["15", "2", "13", "260"]);
    expect(s.bills).toHaveLength(2);
    expect(s.billTotal.toString()).toBe("345.5");

    const list = await listJobs(a.manager, new URLSearchParams());
    expect(list.items[0]).toMatchObject({ docNo: job.docNo, requisitionCount: 3 });
    expect(list.items[0].cost.total.toString()).toBe("625.5");
  });

  it("existing requisitions can be added later, moved and taken out; closed jobs take no more", async () => {
    const m = await makeMaterial({ onHand: 100, unitPrice: 10 });
    const job = await newJob();
    const other = await newJob("งานซ่อมหลังคา");
    const old = await issued(m, 3); // made before the job existed
    await linkRequisitions(a.manager, job.id, { requisitionIds: [old.id] });
    expect((await getJobSummary(a.manager, job.id)).total.total.toString()).toBe("30");

    // Already in a job: adding it to another needs it taken out first.
    await expect(linkRequisitions(a.manager, other.id, { requisitionIds: [old.id] })).rejects.toMatchObject({ code: "IN_OTHER_JOB" });
    // The requester moves their own requisition; it leaves the first summary.
    await setRequisitionJob(a.employee, old.id, { jobId: other.id });
    expect((await getJobSummary(a.manager, job.id)).requisitions).toHaveLength(0);
    expect((await getJobSummary(a.manager, other.id)).total.total.toString()).toBe("30");

    await closeJob(a.manager, other.id);
    const closed = await prisma.job.findUniqueOrThrow({ where: { id: other.id } });
    expect(closed.status).toBe("CLOSED");
    expect(closed.endDate).not.toBeNull();
    // No new requisitions into a closed job, from any path; the requester cannot take theirs out either.
    await expect(createRequisition(a.employee, { purpose: "x", jobId: other.id, items: [{ materialId: m.id, requestedQty: 1 }] })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    const fresh = await createRequisition(a.employee, { purpose: "y", items: [{ materialId: m.id, requestedQty: 1 }] });
    await expect(linkRequisitions(a.manager, other.id, { requisitionIds: [fresh.id] })).rejects.toMatchObject({ code: "JOB_CLOSED" });
    await expect(setRequisitionJob(a.employee, old.id, { jobId: null })).rejects.toMatchObject({ code: "JOB_CLOSED" });

    // Editing a requisition that stays in its (closed) job is fine; reopening lets requisitions in again.
    await updateRequisition(a.employee, fresh.id, { purpose: "y2", items: [{ materialId: m.id, requestedQty: 2 }] });
    await reopenJob(a.manager, other.id);
    await linkRequisitions(a.manager, other.id, { requisitionIds: [fresh.id] });
    expect((await getJobSummary(a.manager, other.id)).requisitions).toHaveLength(2);

    // Only an empty job can be deleted.
    await expect(deleteJob(a.manager, other.id)).rejects.toMatchObject({ code: "IN_USE" });
    await deleteJob(a.manager, job.id);
    expect(await prisma.job.count()).toBe(1);
  });

  it("managers open jobs; summaries need read-all; requesters only file their own requisitions", async () => {
    const m = await makeMaterial({ onHand: 10, unitPrice: 1 });
    await expect(createJob(a.employee, { name: "x", startDate: "2026-10-01" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createJob(a.manager, { name: "x", startDate: "2026-10-05", endDate: "2026-10-01" })).rejects.toBeTruthy();
    const job = await newJob();
    await expect(getJobSummary(a.employee, job.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await getJobSummary(a.auditor, job.id)).job.id).toBe(job.id);

    const mine = await createRequisition(a.employee, { purpose: "ของฉัน", items: [{ materialId: m.id, requestedQty: 1 }] });
    await expect(setRequisitionJob(a.purchasing, mine.id, { jobId: job.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await setRequisitionJob(a.employee, mine.id, { jobId: job.id });
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: mine.id } })).jobId).toBe(job.id);
    await expect(linkRequisitions(a.employee, job.id, { requisitionIds: [mine.id] })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("vehicle trips (ใบเบิกรถ) in a job", () => {
  it("adds the trips' fuel bills to the job cost, shows the cash advance without adding it, and follows the job rules", async () => {
    const m = await makeMaterial({ onHand: 100, unitPrice: 10 });
    const job = await newJob();
    await issued(m, 5, job.id); // 50 baht of materials
    const v1 = await createVehicle(a.admin, { plateNo: "1กข 1001" });
    const v2 = await createVehicle(a.admin, { plateNo: "2กข 2002" });

    // Trip 1 is filed under the job when created; trip 2 is added afterwards by a manager.
    const t1 = await createTrip(a.employee, { vehicleId: v1.id, driverName: "สมชาย", purpose: "ขนวัสดุไปหน้างาน", departAt: new Date(), startMileage: 1000, advanceAmount: 2000, jobId: job.id });
    await createFuel(a.employee, { vehicleId: v1.id, tripId: t1.id, filledAt: new Date(), liters: 30, amount: 1000.5 });
    await createFuel(a.employee, { vehicleId: v1.id, tripId: t1.id, filledAt: new Date(), liters: 10, amount: 350 });
    await returnTrip(a.employee, t1.id, { returnedAt: new Date(), endMileage: 1120, advanceUsed: 1350.5 });
    const t2 = await createTrip(a.warehouse, { vehicleId: v2.id, driverName: "สมหญิง", purpose: "รับอะไหล่", departAt: new Date() });
    await createFuel(a.warehouse, { vehicleId: v2.id, tripId: t2.id, filledAt: new Date(), liters: 20, amount: 700 });
    await expect(linkTrips(a.employee, job.id, { tripIds: [t2.id] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await linkTrips(a.manager, job.id, { tripIds: [t2.id] });
    // A trip outside the job does not count.
    const v3 = await createVehicle(a.admin, { plateNo: "3กข 3003" });
    const other = await createTrip(a.employee, { vehicleId: v3.id, driverName: "x", purpose: "ไม่เกี่ยว", departAt: new Date() });
    await createFuel(a.employee, { vehicleId: v3.id, tripId: other.id, filledAt: new Date(), liters: 5, amount: 200 });

    const s = await getJobSummary(a.manager, job.id);
    expect(s.trips.map((t) => t.docNo)).toEqual([t1.docNo, t2.docNo]);
    expect(s.trips[0]).toMatchObject({ distance: 120, fuelCount: 2 });
    expect(s.trips[0].fuelAmount.toString()).toBe("1350.5");
    expect(s.total.fuel.toString()).toBe("2050.5");
    expect(s.advanceTotal.toString()).toBe("2000"); // shown only
    expect(s.total.total.toString()).toBe("2100.5"); // 50 materials + 2050.5 fuel — the advance is not added
    const list = await listJobs(a.manager, new URLSearchParams({ q: t2.docNo }));
    expect(list.items[0]).toMatchObject({ docNo: job.docNo, requisitionCount: 1, tripCount: 2 });
    expect(list.items[0].cost.total.toString()).toBe("2100.5");

    // Someone else's trip cannot be moved by an employee; the requester can take theirs out.
    await expect(setTripJob(a.employee, t2.id, { jobId: null })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await setTripJob(a.employee, t1.id, { jobId: null });
    expect((await getJobSummary(a.manager, job.id)).total.fuel.toString()).toBe("700");
    await setTripJob(a.employee, t1.id, { jobId: job.id });

    // Closed job: no new trips; the job cannot be deleted while trips are in it.
    await closeJob(a.manager, job.id);
    const v4 = await createVehicle(a.admin, { plateNo: "4กข 4004" });
    await expect(createTrip(a.employee, { vehicleId: v4.id, driverName: "x", purpose: "y", departAt: new Date(), jobId: job.id })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(setTripJob(a.employee, t1.id, { jobId: null })).rejects.toMatchObject({ code: "JOB_CLOSED" });
    await reopenJob(a.manager, job.id);
    await expect(deleteJob(a.manager, job.id)).rejects.toMatchObject({ code: "IN_USE" });
  });
});

describe("what a vehicle trip costs the job", () => {
  it("uses the amount spent entered on return when no fuel bill was recorded, and the bills when they are more", async () => {
    const job = await newJob();
    const v1 = await createVehicle(a.admin, { plateNo: "5กข 5005" });
    const v2 = await createVehicle(a.admin, { plateNo: "6กข 6006" });
    const v3 = await createVehicle(a.admin, { plateNo: "7กข 7007" });
    // Like the real case: cash advance 1,000, spent 1,000 and 300, no fuel bills recorded.
    const t1 = await createTrip(a.employee, { vehicleId: v1.id, driverName: "ก", purpose: "ไปซื้อของ", departAt: new Date(), advanceAmount: 1000, jobId: job.id });
    await returnTrip(a.employee, t1.id, { returnedAt: new Date(), advanceUsed: 1000 });
    const t2 = await createTrip(a.employee, { vehicleId: v2.id, driverName: "ข", purpose: "ไปซื้อของ", departAt: new Date(), advanceAmount: 1000, jobId: job.id });
    await returnTrip(a.employee, t2.id, { returnedAt: new Date(), advanceUsed: 300 });
    // Bills of 500 but only 200 entered as spent from the advance: the bills count (paid partly some other way).
    const t3 = await createTrip(a.employee, { vehicleId: v3.id, driverName: "ค", purpose: "ส่งของ", departAt: new Date(), advanceAmount: 200, jobId: job.id });
    await createFuel(a.employee, { vehicleId: v3.id, tripId: t3.id, filledAt: new Date(), liters: 15, amount: 500 });
    await returnTrip(a.employee, t3.id, { returnedAt: new Date(), advanceUsed: 200 });

    const s = await getJobSummary(a.manager, job.id);
    expect(s.trips.map((t) => [t.cost.toString(), t.costFromSpent])).toEqual([
      ["1000", true],
      ["300", true],
      ["500", false],
    ]);
    expect(s.total.fuel.toString()).toBe("1800");
    expect(s.total.total.toString()).toBe("1800"); // the 2,200 taken out in cash is not the cost
    expect((await listJobs(a.manager, new URLSearchParams())).items[0].cost.total.toString()).toBe("1800");
  });
});

describe("backups taken before jobs existed", () => {
  it("restore with an empty job list and requisitions outside any job", async () => {
    const data = {
      tables: {
        requisitions: { columns: [{ name: "id", type: "text" }], rows: [{ id: "r1" }] },
      },
    } as unknown as Parameters<typeof upgradeBackup>[0];
    upgradeBackup(data);
    expect(data.tables.jobs.rows).toEqual([]);
    expect(data.tables.jobs.columns.map((c) => c.name)).toContain("start_date");
    expect(data.tables.requisitions.columns.map((c) => c.name)).toContain("job_id");
  });

  it("a backup from before trips could join a job gets the trips' job column", () => {
    const data = {
      tables: {
        requisitions: { columns: [{ name: "id", type: "text" }, { name: "job_id", type: "text" }], rows: [] },
        jobs: { columns: [{ name: "id", type: "text" }], rows: [] },
        vehicles: { columns: [{ name: "id", type: "text" }], rows: [] },
        vehicle_trips: { columns: [{ name: "id", type: "text" }], rows: [{ id: "t1" }] },
      },
    } as unknown as Parameters<typeof upgradeBackup>[0];
    upgradeBackup(data);
    expect(data.tables.vehicle_trips.columns.map((c) => c.name)).toContain("job_id");
  });
});
