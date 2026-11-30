/**
 * What a repair is for: a piece of equipment or a vehicle (exactly one). One place to turn either into the same
 * code / name / link, so lists, prints, reports and expense lines all read alike.
 */
export interface RepairTargetSource {
  equipment?: { id?: string; code: string; name: string } | null;
  vehicle?: { id?: string; plateNo: string; brand?: string | null; model?: string | null } | null;
}

export function repairTarget(m: RepairTargetSource) {
  if (m.vehicle) {
    const v = m.vehicle;
    return { kind: "vehicle" as const, code: v.plateNo, name: [v.brand, v.model].filter(Boolean).join(" ") || "รถยนต์", href: v.id ? `/vehicles/${v.id}` : undefined };
  }
  if (m.equipment) return { kind: "equipment" as const, code: m.equipment.code, name: m.equipment.name, href: m.equipment.id ? `/equipment/${m.equipment.id}` : undefined };
  return { kind: "equipment" as const, code: "-", name: "-", href: undefined };
}

/** Prisma include for the vehicle side, matching RepairTargetSource. */
export const REPAIR_VEHICLE = { select: { id: true, plateNo: true, brand: true, model: true } } as const;
