import { repairTarget, REPAIR_VEHICLE } from "@/lib/repair-target";
import { can, type Actor } from "@/lib/authz";
import { backdatedAt } from "@/lib/backdated";
import { prisma } from "@/lib/db";
import { dateOnly } from "@/lib/time";

/**
 * Line-by-line evidence behind the weekly summary (printed after the one-page summary), so every figure can be traced
 * to its documents: where each material came from and went to, every requisition, loan, repair, trip and order of the week.
 * Rows entered after the fact carry `backdated` so the printout marks them.
 */

const TX_LABEL = { RECEIPT: "รับเข้า", ISSUE: "จ่ายออก", RETURN: "รับคืน", ADJUSTMENT: "ปรับยอด" } as const;
const n = (d: { toString(): string } | null | undefined) => (d == null ? 0 : Number(d));

export async function weekLedger(w: { start: Date; end: Date }, actor: Actor) {
  const range = { gte: w.start, lt: w.end };
  const seeMaterials = can(actor, "material:read");
  const seeAll = can(actor, "requisition:read_all");

  const [txs, reqs, loanItems, repairs, trips, pos] = await Promise.all([
    seeMaterials
      ? prisma.stockTransaction.findMany({
          where: { occurredAt: range },
          orderBy: [{ occurredAt: "asc" }, { txNo: "asc" }],
          include: { material: { select: { id: true, code: true, name: true, unit: { select: { name: true } } } } },
        })
      : [],
    seeAll
      ? prisma.requisition.findMany({
          where: { requestedAt: range, status: { not: "DRAFT" } },
          orderBy: { requestedAt: "asc" },
          include: {
            job: { select: { docNo: true } },
            items: { include: { material: { select: { code: true, name: true, unit: { select: { name: true } } } } } },
            loan: { select: { items: { select: { equipment: { select: { code: true, name: true } } } } } },
          },
        })
      : [],
    prisma.loanItem.findMany({
      where: { OR: [{ loan: { loanedAt: range } }, { returnedAt: range }] },
      include: { equipment: { select: { code: true, name: true } }, loan: { select: { docNo: true, borrowerId: true, loanedAt: true, dueAt: true } } },
    }),
    prisma.maintenanceOrder.findMany({
      where: { OR: [{ reportedAt: range }, { completedAt: range }], status: { not: "CANCELLED" } },
      orderBy: { reportedAt: "asc" },
      include: { equipment: { select: { code: true, name: true } }, vehicle: REPAIR_VEHICLE },
    }),
    prisma.vehicleTrip.findMany({
      where: { OR: [{ departAt: range }, { returnedAt: range }], status: { not: "CANCELLED" } },
      orderBy: { departAt: "asc" },
      include: { vehicle: { select: { plateNo: true } }, fuels: { where: { filledAt: range }, select: { amount: true, liters: true } } },
    }),
    can(actor, "po:read")
      ? prisma.purchaseOrder.findMany({
          where: { orderDate: dateOnly(range), status: { notIn: ["DRAFT", "CANCELLED"] } },
          orderBy: { orderDate: "asc" },
          include: { supplier: { select: { name: true } }, _count: { select: { items: true } } },
        })
      : [],
  ]);

  // Where each stock movement came from / went to.
  const ids = (m: string) => [...new Set(txs.filter((t) => t.refModule === m).map((t) => t.refId))];
  const [txReqs, txGrs, txRets, txStks] = await Promise.all([
    prisma.requisition.findMany({ where: { id: { in: ids("requisition") } }, select: { id: true, purpose: true, requesterId: true, job: { select: { docNo: true } } } }),
    prisma.goodsReceipt.findMany({ where: { id: { in: ids("goods_receipt") } }, select: { id: true, purchaseOrder: { select: { docNo: true, supplier: { select: { name: true } } } } } }),
    prisma.materialReturn.findMany({ where: { id: { in: ids("material_return") } }, select: { id: true, returnerId: true, requisition: { select: { docNo: true } } } }),
    prisma.stocktakeSession.findMany({ where: { id: { in: ids("stocktake") } }, select: { id: true, countDate: true } }),
  ]);
  const userIds = new Set<string>([
    ...txs.map((t) => t.performedById),
    ...txReqs.map((r) => r.requesterId),
    ...txRets.map((r) => r.returnerId),
    ...reqs.map((r) => r.requesterId),
    ...loanItems.map((i) => i.loan.borrowerId),
    ...trips.map((t) => t.requesterId),
  ]);
  const users = new Map((await prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  const who = (id?: string | null) => (id ? (users.get(id) ?? "-") : "-");
  const reqBy = new Map(txReqs.map((r) => [r.id, r]));
  const grBy = new Map(txGrs.map((g) => [g.id, g]));
  const retBy = new Map(txRets.map((r) => [r.id, r]));

  const movements = txs.map((t) => {
    let party = "-";
    if (t.refModule === "requisition") {
      const r = reqBy.get(t.refId);
      party = r ? `ไปที่ ${who(r.requesterId)} · ${r.job ? `${r.job.docNo} ` : ""}${r.purpose}` : "-";
    } else if (t.refModule === "goods_receipt") {
      const g = grBy.get(t.refId);
      party = g ? `จาก ${g.purchaseOrder.supplier.name} (${g.purchaseOrder.docNo})` : "-";
    } else if (t.refModule === "material_return") {
      const r = retBy.get(t.refId);
      party = r ? `คืนจาก ${who(r.returnerId)}${r.requisition ? ` (ใบเบิก ${r.requisition.docNo})` : ""}` : "-";
    } else if (t.refModule === "stocktake") party = "ผลตรวจนับ";
    else if (t.note) party = t.note;
    return {
      id: t.id,
      at: t.occurredAt,
      type: TX_LABEL[t.type],
      material: `${t.material.code} ${t.material.name}`,
      unit: t.material.unit.name,
      before: n(t.qtyBefore),
      change: n(t.qtyChange),
      after: n(t.qtyAfter),
      value: Math.abs(n(t.qtyChange)) * n(t.unitCost),
      ref: t.refDocNo,
      party,
      by: who(t.performedById),
      backdated: backdatedAt(t.occurredAt, t.createdAt),
    };
  });

  // Per material: balance carried in, each kind of movement, balance at the end of the week.
  const perMat = new Map<string, { material: string; unit: string; opening: number; receipt: number; issue: number; ret: number; adjust: number; closing: number }>();
  for (const t of txs) {
    const key = t.materialId;
    const m = perMat.get(key) ?? { material: `${t.material.code} ${t.material.name}`, unit: t.material.unit.name, opening: n(t.qtyBefore), receipt: 0, issue: 0, ret: 0, adjust: 0, closing: 0 };
    const c = n(t.qtyChange);
    if (t.type === "RECEIPT") m.receipt += c;
    else if (t.type === "ISSUE") m.issue += -c;
    else if (t.type === "RETURN") m.ret += c;
    else m.adjust += c;
    m.closing = n(t.qtyAfter);
    perMat.set(key, m);
  }
  const materials = [...perMat.values()].sort((a, b) => a.material.localeCompare(b.material));

  const requisitions = reqs.map((r) => ({
    id: r.id,
    docNo: r.docNo,
    at: r.requestedAt,
    requester: who(r.requesterId),
    purpose: r.purpose,
    job: r.job?.docNo ?? null,
    status: r.status,
    items: r.items.map((i) => `${i.material.name} ${n(i.issuedQty)}/${n(i.approvedQty ?? i.requestedQty)} ${i.material.unit.name}`),
    equipment: r.loan?.items.map((i) => `${i.equipment.code} ${i.equipment.name}`) ?? [],
    backdated: backdatedAt(r.requestedAt, r.createdAt),
  }));

  const loans = loanItems
    .map((i) => ({
      id: i.id,
      docNo: i.loan.docNo,
      equipment: `${i.equipment.code} ${i.equipment.name}`,
      borrower: who(i.loan.borrowerId),
      loanedAt: i.loan.loanedAt,
      dueAt: i.loan.dueAt,
      returnedAt: i.returnedAt,
      condition: i.conditionAfter,
    }))
    .sort((a, b) => (a.loanedAt?.getTime() ?? 0) - (b.loanedAt?.getTime() ?? 0));

  const maintenance = repairs.map((m) => ({
    id: m.id,
    docNo: m.docNo,
    equipment: `${repairTarget(m).code} ${repairTarget(m).name}`,
    symptom: m.symptom,
    reportedAt: m.reportedAt,
    completedAt: m.completedAt,
    status: m.status,
    cost: n(m.totalCost),
    backdated: backdatedAt(m.reportedAt, m.createdAt),
  }));

  const vehicleTrips = trips.map((t) => ({
    id: t.id,
    docNo: t.docNo,
    plateNo: t.vehicle.plateNo,
    driver: t.driverName,
    purpose: t.purpose,
    departAt: t.departAt,
    returnedAt: t.returnedAt,
    km: t.startMileage != null && t.endMileage != null ? t.endMileage - t.startMileage : null,
    fuel: t.fuels.reduce((s, f) => s + n(f.amount), 0),
    litres: t.fuels.reduce((s, f) => s + n(f.liters), 0),
    advance: n(t.advanceAmount),
    backdated: backdatedAt(t.departAt, t.createdAt),
  }));

  const purchaseOrders = pos.map((p) => ({
    id: p.id,
    docNo: p.docNo,
    at: p.orderDate,
    supplier: p.supplier.name,
    items: p._count.items,
    total: n(p.grandTotal),
    status: p.status,
  }));

  return { movements, materials, requisitions, loans, maintenance, vehicleTrips, purchaseOrders, seeMaterials, seeAll };
}

/** Same evidence for any [start, end) period (the monthly expense report). */
export const periodLedger = weekLedger;
