import { repairTarget, REPAIR_VEHICLE } from "@/lib/repair-target";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { sum } from "@/lib/decimal";
import { dateOnly, monthRange, tzParts } from "@/lib/time";

/**
 * The single definition of the monthly expense figures (SRS 12.3–12.4). Every screen — dashboard,
 * expense page, printed report, CSV — calls this, so the numbers can never disagree.
 * Rules (docs/ARCHITECTURE.md §5):
 *  A1/A2 received purchasing = Σ goods_receipts.total_value (goods + allocated tax/shipping) by received_at
 *  A3    maintenance        = Σ total_cost of COMPLETED/UNREPAIRABLE orders by completed_at
 *  A5    consumables (fuel) = Σ fuel_records.amount by filled_at (vehicle fuel bills)
 *  A6    job bills          = Σ requisition_expenses.amount by paid_at (advance payments + emergency purchases of a job)
 *  A4    month total        = A1 + A3 + A5 + A6 (requisition issues are not counted again — the stock was counted
 *                             when purchased; pending POs are not expense)
 *  D     pending POs        = current outstanding value of ORDERED/PARTIALLY_RECEIVED POs (a snapshot, not month-based)
 * Card totals are summed from the detail lines, so the summary always reconciles with the table (SRS 20.2).
 */
export const RECOGNISED_MAINTENANCE_STATUSES = ["COMPLETED", "UNREPAIRABLE"] as const;
export const PENDING_RECEIPT_PO_STATUSES = ["ORDERED", "PARTIALLY_RECEIVED"] as const;

export type ExpenseType = "PURCHASE" | "MAINTENANCE" | "FUEL" | "JOB";
export const EXPENSE_TYPE_LABEL: Record<ExpenseType, string> = {
  PURCHASE: "จัดซื้อ (รับสินค้าแล้ว)",
  MAINTENANCE: "ซ่อมบำรุง",
  FUEL: "ค่าสิ้นเปลือง (น้ำมัน)",
  JOB: "ค่าใช้จ่ายงาน (สำรองจ่าย/ซื้อฉุกเฉิน)",
};
const JOB_KIND_LABEL = { ADVANCE: "สำรองจ่าย", EMERGENCY: "ซื้อฉุกเฉิน" } as const;

export interface ExpenseLine {
  date: Date;
  type: ExpenseType;
  docNo: string;
  refDocNo: string | null;
  href: string;
  description: string;
  party: string;
  amount: Prisma.Decimal;
  status: string;
  note: string | null;
}

export interface ExpenseFilter {
  year: number;
  month: number;
  /** Maintenance orders carry a department; purchases are company-wide and are excluded when a department is chosen. */
  departmentId?: string | null;
  type?: ExpenseType | null;
  /** Any [start, end) range instead of the calendar month (weekly summary). */
  range?: { start: Date; end: Date };
}

export async function monthlyExpenseReport(f: ExpenseFilter) {
  const { start, end } = f.range ?? monthRange(f.year, f.month);
  const wantPurchase = (!f.type || f.type === "PURCHASE") && !f.departmentId;
  const wantMaintenance = !f.type || f.type === "MAINTENANCE";
  const wantFuel = !f.type || f.type === "FUEL";
  const wantJob = !f.type || f.type === "JOB";

  const [receipts, orders, fuels, jobBills, pending] = await Promise.all([
    wantPurchase
      ? prisma.goodsReceipt.findMany({
          where: { receivedAt: { gte: start, lt: end } },
          orderBy: [{ receivedAt: "asc" }, { docNo: "asc" }],
          include: { purchaseOrder: { select: { id: true, docNo: true, status: true, closedShortAt: true, supplier: { select: { name: true } }, items: { select: { id: true, description: true } } } }, items: true },
        })
      : [],
    wantMaintenance
      ? prisma.maintenanceOrder.findMany({
          where: {
            status: { in: [...RECOGNISED_MAINTENANCE_STATUSES] },
            completedAt: { gte: start, lt: end },
            ...(f.departmentId ? { departmentId: f.departmentId } : {}),
          },
          orderBy: [{ completedAt: "asc" }, { docNo: "asc" }],
          include: { equipment: { select: { code: true, name: true } }, vehicle: REPAIR_VEHICLE, costs: { where: { stockTxId: { not: null } }, select: { amount: true } } },
        })
      : [],
    wantFuel
      ? prisma.fuelRecord.findMany({
          // Fuel follows the vehicle's department when one is chosen.
          where: { filledAt: { gte: start, lt: end }, ...(f.departmentId ? { vehicle: { departmentId: f.departmentId } } : {}) },
          orderBy: [{ filledAt: "asc" }],
          include: { vehicle: { select: { id: true, plateNo: true } }, trip: { select: { id: true, docNo: true, driverName: true } } },
        })
      : [],
    wantJob
      ? prisma.requisitionExpense.findMany({
          // Bills follow the requisition's department when one is chosen.
          where: { paidAt: dateOnly({ start, end }), ...(f.departmentId ? { requisition: { departmentId: f.departmentId } } : {}) },
          orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
          include: { requisition: { select: { id: true, docNo: true, purpose: true } } },
        })
      : [],
    pendingPurchaseOrders(),
  ]);

  const techIds = [...new Set(orders.map((o) => o.technicianId).filter((x): x is string => !!x))];
  const techs = new Map((await prisma.user.findMany({ where: { id: { in: techIds } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));

  const lines: ExpenseLine[] = [
    ...receipts.map((r) => {
      const names = new Map(r.purchaseOrder.items.map((i) => [i.id, i.description]));
      return {
        date: r.receivedAt,
        type: "PURCHASE" as const,
        docNo: r.docNo,
        refDocNo: r.purchaseOrder.docNo,
        href: `/purchase-orders/${r.purchaseOrder.id}`,
        description: r.items.map((i) => `${names.get(i.purchaseOrderItemId) ?? "-"} × ${Number(i.receivedQty).toLocaleString()}`).join(", "),
        party: r.purchaseOrder.supplier.name,
        amount: r.totalValue,
        status: r.purchaseOrder.closedShortAt ? "รับแล้ว (ปิดยอดค้าง)" : r.purchaseOrder.status === "RECEIVED" ? "รับสินค้าครบแล้ว" : "รับสินค้าบางส่วน",
        note: r.invoiceNos.length ? `ใบส่งของ/ใบกำกับ ${r.invoiceNos.join(", ")}` : r.note,
      };
    }),
    ...orders.map((o) => {
      const t = repairTarget(o);
      // Parts taken from stock were already an expense when they were purchased; count only the rest here.
      const fromStock = sum(o.costs.map((c) => c.amount));
      return {
      date: o.completedAt!,
      type: "MAINTENANCE" as const,
      docNo: o.docNo,
      refDocNo: t.code,
      href: `/maintenance/${o.id}`,
      description: `${t.name}: ${o.symptom}${fromStock.isZero() ? "" : ` (ไม่รวมอะไหล่จากคลัง ${fromStock.toFixed(2)} บาท ซึ่งนับตอนซื้อแล้ว)`}`,
      party: o.vendorName || (o.technicianId ? (techs.get(o.technicianId) ?? "-") : "-"),
      amount: o.totalCost.minus(fromStock),
      status: o.status === "COMPLETED" ? "ซ่อมเสร็จ" : "ซ่อมไม่ได้",
      note: o.note,
      };
    }),
    ...fuels.map((x) => ({
      date: x.filledAt,
      type: "FUEL" as const,
      docNo: x.billNo || "-",
      refDocNo: x.trip?.docNo ?? x.vehicle.plateNo,
      href: x.trip ? `/vehicle-trips/${x.trip.id}` : `/vehicles/${x.vehicle.id}`,
      description: `น้ำมัน ${x.vehicle.plateNo} · ${Number(x.liters).toLocaleString()} ลิตร`,
      party: x.station || "-",
      amount: x.amount,
      status: x.trip ? `คนขับ ${x.trip.driverName}` : "-",
      note: x.note,
    })),
    ...jobBills.map((b) => ({
      date: b.paidAt,
      type: "JOB" as const,
      docNo: b.billNo || "-",
      refDocNo: b.requisition.docNo,
      href: `/requisitions/${b.requisition.id}`,
      description: `${JOB_KIND_LABEL[b.kind]}: ${b.description}`,
      party: b.vendor || "-",
      amount: b.amount,
      status: `งาน: ${b.requisition.purpose}`,
      note: b.note,
    })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime() || a.docNo.localeCompare(b.docNo));

  const received = sum(lines.filter((l) => l.type === "PURCHASE").map((l) => l.amount));
  const maintenance = sum(lines.filter((l) => l.type === "MAINTENANCE").map((l) => l.amount));
  const fuel = sum(lines.filter((l) => l.type === "FUEL").map((l) => l.amount));
  const job = sum(lines.filter((l) => l.type === "JOB").map((l) => l.amount));
  return {
    filter: f,
    lines,
    received: { amount: received, receiptCount: receipts.length },
    maintenance: { amount: maintenance, orderCount: orders.length },
    fuel: { amount: fuel, billCount: fuels.length },
    job: { amount: job, billCount: jobBills.length },
    total: received.plus(maintenance).plus(fuel).plus(job),
    pending,
  };
}

/** Totals only (dashboard). Same numbers as monthlyExpenseReport because it is monthlyExpenseReport. */
export async function monthlyExpenseSummary(year: number, month: number) {
  const { lines: _lines, ...summary } = await monthlyExpenseReport({ year, month });
  return { year, month, ...summary };
}

export async function pendingPurchaseOrders() {
  const pos = await prisma.purchaseOrder.findMany({
    where: { status: { in: [...PENDING_RECEIPT_PO_STATUSES] } },
    select: { id: true, grandTotal: true, receipts: { select: { totalValue: true } } },
  });
  const outstanding = sum(pos.map((p) => p.grandTotal.minus(sum(p.receipts.map((r) => r.totalValue)))));
  return { count: pos.length, amount: outstanding };
}

/** Last `months` months of totals for the dashboard trend chart, oldest first. */
export async function expenseTrend(months = 12, until = new Date()) {
  const { year, month } = tzParts(until);
  const periods = Array.from({ length: months }, (_, i) => {
    const idx = year * 12 + (month - 1) - (months - 1 - i);
    return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
  });
  const first = monthRange(periods[0].year, periods[0].month).start;
  const last = monthRange(year, month).end;
  // Two queries for the whole window, bucketed in company time — not one query per month.
  const [receipts, orders, fuels, jobBills] = await Promise.all([
    prisma.goodsReceipt.findMany({ where: { receivedAt: { gte: first, lt: last } }, select: { receivedAt: true, totalValue: true } }),
    prisma.maintenanceOrder.findMany({
      where: { status: { in: [...RECOGNISED_MAINTENANCE_STATUSES] }, completedAt: { gte: first, lt: last } },
      select: { completedAt: true, totalCost: true, costs: { where: { stockTxId: { not: null } }, select: { amount: true } } },
    }),
    prisma.fuelRecord.findMany({ where: { filledAt: { gte: first, lt: last } }, select: { filledAt: true, amount: true } }),
    prisma.requisitionExpense.findMany({ where: { paidAt: dateOnly({ start: first, end: last }) }, select: { paidAt: true, amount: true } }),
  ]);
  const key = (d: Date) => {
    const p = tzParts(d);
    return `${p.year}-${p.month}`;
  };
  return periods.map((p) => {
    const k = `${p.year}-${p.month}`;
    const purchase = sum(receipts.filter((r) => key(r.receivedAt) === k).map((r) => r.totalValue));
    const maintenance = sum(orders.filter((o) => key(o.completedAt!) === k).map((o) => o.totalCost.minus(sum(o.costs.map((c) => c.amount)))));
    const fuel = sum(fuels.filter((x) => key(x.filledAt) === k).map((x) => x.amount));
    // paid_at is a calendar date (UTC midnight); its month is the date's own month.
    const job = sum(jobBills.filter((x) => `${x.paidAt.getUTCFullYear()}-${x.paidAt.getUTCMonth() + 1}` === k).map((x) => x.amount));
    return {
      ...p,
      purchase: Number(purchase),
      maintenance: Number(maintenance),
      fuel: Number(fuel),
      job: Number(job),
      total: Number(purchase.plus(maintenance).plus(fuel).plus(job)),
    };
  });
}
