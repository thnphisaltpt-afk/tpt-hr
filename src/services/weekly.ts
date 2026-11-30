import { can, type Actor } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { dateOnly } from "@/lib/time";
import { equipmentHasExpired } from "@/lib/equipment-expiry";
import { dayKey, type Week } from "@/lib/week";
import { monthlyExpenseReport, type ExpenseType } from "./expense";
import { listJobs } from "./job";

/**
 * Weekly summary: every module's numbers for one Monday–Sunday week, computed live from the records' own dates
 * (so any past week can be reopened; figures change if someone edits an old document).
 */

const round = (n: number) => Math.round(n * 100) / 100;
const TYPES: ExpenseType[] = ["PURCHASE", "MAINTENANCE", "FUEL", "JOB"];

/** Figures that are compared with the previous week. */
export async function weekFigures(w: Week) {
  const range = { gte: w.start, lt: w.end };
  const exp = await monthlyExpenseReport({ year: w.year, month: 1, range: { start: w.start, end: w.end } });
  const daily = w.days.map((d) => {
    const parts = TYPES.map((t) => round(exp.lines.filter((l) => l.type === t && dayKey(l.date) === d.key).reduce((n, l) => n + Number(l.amount), 0)));
    return { key: d.key, parts, total: round(parts.reduce((a, b) => a + b, 0)) };
  });
  const [requisitions, issuedReqs, repairsNew, repairsClosed] = await Promise.all([
    prisma.requisition.count({ where: { requestedAt: range, status: { not: "DRAFT" } } }),
    prisma.requisition.count({ where: { requestedAt: range, status: { in: ["ISSUED", "PARTIALLY_ISSUED"] } } }),
    prisma.maintenanceOrder.count({ where: { reportedAt: range, status: { not: "CANCELLED" } } }),
    prisma.maintenanceOrder.findMany({ where: { completedAt: range, status: { in: ["COMPLETED", "UNREPAIRABLE"] } }, select: { reportedAt: true, completedAt: true } }),
  ]);
  return {
    expense: {
      total: Number(exp.total),
      byType: { PURCHASE: Number(exp.received.amount), MAINTENANCE: Number(exp.maintenance.amount), FUEL: Number(exp.fuel.amount), JOB: Number(exp.job.amount) } as Record<ExpenseType, number>,
      daily,
      lines: exp.lines,
    },
    requisitions,
    issuedReqs,
    repairsNew,
    repairsClosed: repairsClosed.length,
    repairHours: repairsClosed.length ? round(repairsClosed.reduce((n, m) => n + (m.completedAt!.getTime() - m.reportedAt.getTime()), 0) / repairsClosed.length / 3_600_000) : null,
  };
}

/** The detail sections of one week. */
export async function weekDetail(w: Week, actor: Actor) {
  const range = { gte: w.start, lt: w.end };
  const [issues, returns, repairTypes, loanedOut, loanReturned, stillOut, receipts, newPos, lowStock, lastStocktake, trips, fuel] = await Promise.all([
    prisma.stockTransaction.findMany({ where: { type: "ISSUE", occurredAt: range }, select: { materialId: true, qtyChange: true, unitCost: true, material: { select: { name: true, unit: { select: { name: true } } } } } }),
    prisma.materialReturn.count({ where: { status: "ACCEPTED", inspectedAt: range } }),
    prisma.maintenanceOrder.groupBy({ by: ["repairType"], _count: true, where: { reportedAt: range, status: { not: "CANCELLED" } }, orderBy: { _count: { repairType: "desc" } }, take: 3 }),
    prisma.loanItem.count({ where: { loan: { loanedAt: range } } }),
    prisma.loanItem.count({ where: { returnedAt: range } }),
    prisma.loanItem.count({ where: { isOut: true } }),
    prisma.goodsReceipt.aggregate({ _count: true, _sum: { totalValue: true }, where: { receivedAt: range } }),
    prisma.purchaseOrder.count({ where: { orderDate: dateOnly(range), status: { notIn: ["DRAFT", "CANCELLED"] } } }),
    prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) n FROM materials WHERE status = 'ACTIVE' AND reuse_of_id IS NULL AND quantity_on_hand <= min_quantity`,
    prisma.stocktakeSession.findFirst({ where: { status: "APPROVED" }, orderBy: { updatedAt: "desc" }, select: { docNo: true, items: { select: { countedQty: true, variance: true } } } }),
    prisma.vehicleTrip.findMany({ where: { departAt: range, status: { not: "CANCELLED" } }, select: { status: true, startMileage: true, endMileage: true, vehicle: { select: { plateNo: true, vehicleType: true } } } }),
    prisma.fuelRecord.aggregate({ _sum: { liters: true, amount: true }, where: { filledAt: range } }),
  ]);

  // Materials issued: quantity per material, value at the unit cost recorded when issued.
  const byMaterial = new Map<string, { name: string; unit: string; qty: number }>();
  let issuedValue = 0;
  for (const t of issues) {
    const qty = Math.abs(Number(t.qtyChange));
    issuedValue += qty * Number(t.unitCost ?? 0);
    const m = byMaterial.get(t.materialId) ?? { name: t.material.name, unit: t.material.unit.name, qty: 0 };
    m.qty += qty;
    byMaterial.set(t.materialId, m);
  }
  const topIssued = [...byMaterial.values()].sort((a, b) => b.qty - a.qty).slice(0, 5);

  const counted = lastStocktake?.items.filter((i) => i.countedQty !== null) ?? [];
  const matched = counted.filter((i) => !i.variance || i.variance.isZero()).length;

  const km = trips.reduce((n, t) => n + (t.startMileage != null && t.endMileage != null ? t.endMileage - t.startMileage : 0), 0);
  const litres = Number(fuel._sum.liters ?? 0);
  const perCar = new Map<string, { plateNo: string; type: string | null; km: number; trips: number }>();
  for (const t of trips) {
    const c = perCar.get(t.vehicle.plateNo) ?? { plateNo: t.vehicle.plateNo, type: t.vehicle.vehicleType, km: 0, trips: 0 };
    c.trips++;
    if (t.startMileage != null && t.endMileage != null) c.km += t.endMileage - t.startMileage;
    perCar.set(t.vehicle.plateNo, c);
  }

  // Jobs open now, or opened or closed this week, with their total cost so far (same figure as the job page).
  let jobs: { id: string; docNo: string; name: string; status: string; cost: number }[] = [];
  if (can(actor, "requisition:read_all")) {
    const all = (await listJobs(actor, new URLSearchParams({ pageSize: "100" }))).items;
    const inWeek = (d: Date | null) => !!d && d >= w.start && d < w.end;
    jobs = all
      .filter((j) => j.status === "OPEN" || inWeek(j.closedAt) || inWeek(j.startDate))
      .slice(0, 8)
      .map((j) => ({ id: j.id, docNo: j.docNo, name: j.name, status: j.status, cost: Number(j.cost.total) }));
  }

  return {
    issued: { top: topIssued, value: round(issuedValue), returns },
    maintenance: { types: repairTypes.map((r) => ({ name: r.repairType, count: r._count })), loanedOut, loanReturned, stillOut },
    purchasing: { receipts: receipts._count, receiptValue: Number(receipts._sum.totalValue ?? 0), newPos, lowStock: Number(lowStock[0]?.n ?? 0), stocktake: lastStocktake && counted.length ? { docNo: lastStocktake.docNo, matchPct: round((matched / counted.length) * 100) } : null },
    fleet: { trips: trips.length, km, litres: round(litres), fuelCost: Number(fuel._sum.amount ?? 0), kmPerLitre: km && litres ? round(km / litres) : null, top: [...perCar.values()].sort((a, b) => b.km - a.km || b.trips - a.trips).slice(0, 3) },
    jobs,
  };
}

/** Open items to act on now (not tied to the chosen week). */
export async function openItems() {
  const now = new Date();
  const [pendingApproval, overdueLoans, latePos, live] = await Promise.all([
    prisma.requisition.count({ where: { status: "PENDING_APPROVAL" } }),
    prisma.loan.count({ where: { status: { in: ["ON_LOAN", "PARTIALLY_RETURNED"] }, dueAt: { lt: now } } }),
    prisma.purchaseOrder.count({ where: { status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] }, expectedAt: { lt: now } } }),
    prisma.equipment.findMany({ where: { status: { not: "RETIRED" } }, select: { registeredAt: true } }),
  ]);
  const expired = live.filter((e) => equipmentHasExpired(e.registeredAt, now)).length;
  return [
    { key: "approval", label: "ใบเบิกรออนุมัติ", count: pendingApproval, href: "/requisitions?status=PENDING_APPROVAL", icon: "requisition", late: false },
    { key: "overdue", label: "การยืมเกินกำหนดคืน", count: overdueLoans, href: "/loans?status=OVERDUE", icon: "loan", late: true },
    { key: "po", label: "ใบสั่งซื้อเลยกำหนดรับ", count: latePos, href: "/purchase-orders?status=AWAITING", icon: "purchase", late: true },
    { key: "expired", label: "อุปกรณ์หมดอายุ", count: expired, href: "/equipment", icon: "equipment", late: false },
  ];
}
