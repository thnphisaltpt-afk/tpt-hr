import { prisma } from "./db";
import { materialCovers } from "@/services/material";

export type Option = { value: string; label: string };

/** Master-data dropdown options for forms and filters (active rows only). */
export async function masterOptions() {
  const [equipmentCategories, locations, departments, suppliers, users] =
    await Promise.all([
      prisma.equipmentCategory.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
      }),
      prisma.location.findMany({
        where: { isActive: true },
        orderBy: { code: "asc" },
      }),
      prisma.department.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
      }),
      prisma.supplier.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
      }),
      prisma.user.findMany({
        where: { isActive: true },
        orderBy: { fullName: "asc" },
        select: { id: true, fullName: true },
      }),
    ]);
  const coded = (
    rows: { id: string; code: string; name: string }[],
  ): Option[] =>
    rows.map((r) => ({ value: r.id, label: `${r.code} · ${r.name}` }));
  return {
    equipmentCategories: equipmentCategories.map((c) => ({
      value: c.id,
      label: c.name,
    })),
    locations: coded(locations),
    departments: departments.map((d) => ({ value: d.id, label: d.name })),
    suppliers: suppliers.map((s) => ({ value: s.id, label: s.name })),
    users: users.map((u) => ({ value: u.id, label: u.fullName })),
  };
}

export interface MaterialOption {
  value: string;
  label: string;
  unit: string;
  onHand: string;
  unitPrice: string;
  min: string;
  category: string;
  location: string | null;
  /** Cover photo (attachment id), if the material has photos. */
  photoId: string | null;
  /** Pack units (v1.37): 1 <name> = <factor> × unit. */
  packs: { name: string; factor: number }[];
}

/**
 * Active materials with unit and current balance, for requisition and PO forms. Reusable twins are never ordered
 * (forPurchase) and appear in requisitions only while they hold stock.
 */
export async function materialOptions(
  opts: { forPurchase?: boolean } = {},
): Promise<MaterialOption[]> {
  const rows = await prisma.material.findMany({
    where: {
      status: "ACTIVE",
      ...(opts.forPurchase
        ? { reuseOfId: null }
        : { OR: [{ reuseOfId: null }, { quantityOnHand: { gt: 0 } }] }),
    },
    orderBy: { code: "asc" },
    include: { unit: true, category: true, packUnits: { orderBy: { factor: "asc" } } },
  });
  const cover = await materialCovers(rows.map((m) => m.id));
  const places = new Map(
    (await prisma.location.findMany({ select: { id: true, name: true } })).map(
      (l) => [l.id, l.name],
    ),
  );
  // On purchase orders a picked material starts at the price it was last bought for (the register price otherwise).
  const lastPrice = opts.forPurchase
    ? new Map(
        (
          await prisma.purchaseOrderItem.findMany({
            where: {
              materialId: { in: rows.map((m) => m.id) },
              unitPrice: { gt: 0 },
              purchaseOrder: { status: { not: "CANCELLED" } },
            },
            orderBy: { purchaseOrder: { orderDate: "desc" } },
            distinct: ["materialId"],
            select: { materialId: true, unitPrice: true, unitFactor: true },
          })
          // Per base unit, whatever pack it was bought in.
        ).map((i) => [i.materialId!, i.unitPrice.div(i.unitFactor).toDecimalPlaces(2).toString()]),
      )
    : new Map<string, string>();
  return rows.map((m) => ({
    value: m.id,
    label: `${m.code} · ${m.name}`,
    unit: m.unit.name,
    onHand: m.quantityOnHand.toString(),
    unitPrice: lastPrice.get(m.id) ?? m.unitPrice.toString(),
    min: m.minQuantity.toString(),
    category: m.category.name,
    location: m.locationId ? (places.get(m.locationId) ?? null) : null,
    photoId: cover.get(m.id) ?? null,
    packs: m.packUnits.map((u) => ({ name: u.name, factor: Number(u.factor) })),
  }));
}

/** Users holding a permission (e.g. technicians for maintenance:work). */
export async function usersWithPermission(code: string): Promise<Option[]> {
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      roles: {
        some: { role: { permissions: { some: { permission: { code } } } } },
      },
    },
    orderBy: { fullName: "asc" },
    select: { id: true, fullName: true },
  });
  return users.map((u) => ({ value: u.id, label: u.fullName }));
}
