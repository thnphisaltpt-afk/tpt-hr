import { withApi } from "@/lib/api";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";

/**
 * Command bar lookup (v1.45): records matching what was typed, only those the user may see, a few per kind.
 * Materials carry their unit and pack units so "เบิก ถุงมือ 2 โหล" can be turned into a quantity in the browser.
 */
export const GET = withApi({}, async ({ actor, query }) => {
  const q = (query.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 1) return { materials: [], equipment: [], documents: [], vehicles: [] };
  const like = { contains: q, mode: "insensitive" as const };
  const [materials, equipment, reqs, pos, repairs, vehicles] = await Promise.all([
    can(actor, "material:read")
      ? prisma.material.findMany({
          where: { status: "ACTIVE", OR: [{ code: like }, { name: like }] },
          take: 5,
          orderBy: { code: "asc" },
          select: { id: true, code: true, name: true, quantityOnHand: true, unit: { select: { name: true } }, packUnits: { select: { name: true, factor: true } } },
        })
      : [],
    can(actor, "equipment:read")
      ? prisma.equipment.findMany({
          where: { status: { not: "RETIRED" }, OR: [{ code: like }, { name: like }, { serialNumber: like }] },
          take: 5,
          orderBy: { code: "asc" },
          select: { id: true, code: true, name: true, status: true },
        })
      : [],
    prisma.requisition.findMany({
      where: { OR: [{ docNo: like }, { purpose: like }], ...(can(actor, "requisition:read_all") ? {} : { requesterId: actor.id }) },
      take: 4,
      orderBy: { requestedAt: "desc" },
      select: { id: true, docNo: true, purpose: true, status: true },
    }),
    can(actor, "po:read")
      ? prisma.purchaseOrder.findMany({
          where: { OR: [{ docNo: like }, { supplier: { name: like } }] },
          take: 4,
          orderBy: { orderDate: "desc" },
          select: { id: true, docNo: true, status: true, supplier: { select: { name: true } } },
        })
      : [],
    prisma.maintenanceOrder.findMany({
      where: { OR: [{ docNo: like }, { symptom: like }], ...(can(actor, "maintenance:read") ? {} : { reporterId: actor.id }) },
      take: 4,
      orderBy: { reportedAt: "desc" },
      select: { id: true, docNo: true, symptom: true, status: true },
    }),
    can(actor, "vehicle:read")
      ? prisma.vehicle.findMany({ where: { OR: [{ plateNo: like }, { brand: like }, { model: like }] }, take: 4, select: { id: true, plateNo: true, brand: true, model: true } })
      : [],
  ]);
  return {
    materials: materials.map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      unit: m.unit.name,
      onHand: Number(m.quantityOnHand),
      packs: m.packUnits.map((p) => ({ name: p.name, factor: Number(p.factor) })),
    })),
    equipment,
    documents: [
      ...reqs.map((r) => ({ kind: "ใบเบิก", href: `/requisitions/${r.id}`, docNo: r.docNo, title: r.purpose, status: r.status })),
      ...pos.map((p) => ({ kind: "ใบสั่งซื้อ", href: `/purchase-orders/${p.id}`, docNo: p.docNo, title: p.supplier.name, status: p.status })),
      ...repairs.map((m) => ({ kind: "งานซ่อม", href: `/maintenance/${m.id}`, docNo: m.docNo, title: m.symptom, status: m.status })),
    ],
    vehicles: vehicles.map((v) => ({ id: v.id, plateNo: v.plateNo, title: [v.brand, v.model].filter(Boolean).join(" ") })),
  };
});
