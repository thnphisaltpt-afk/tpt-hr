import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { WarehouseMapLoader, type MapData } from "./map-loader";
import type { ItemState, WhItem } from "./warehouse-scene";

export const metadata: Metadata = { title: "แผนที่คลัง" };

const EQ: Record<string, { state: ItemState; text: string }> = {
  AVAILABLE: { state: "ok", text: "พร้อมใช้งาน" },
  IN_USE: { state: "ok", text: "ใช้งานประจำ" },
  ON_LOAN: { state: "loan", text: "ถูกยืม" },
  UNDER_REPAIR: { state: "repair", text: "อยู่ระหว่างซ่อม" },
  UNAVAILABLE: { state: "bad", text: "ไม่พร้อมใช้งาน" },
  LOST: { state: "bad", text: "สูญหาย" },
};
const fmt = (n: number) => n.toLocaleString("th-TH", { maximumFractionDigits: 2 });

/**
 * Warehouse map (v1.49): every storage location is a zone; its materials and equipment sit on racks laid out
 * automatically (sorted by kind, category and code), because the register records the location, not the shelf.
 * Only problems are coloured: materials at or under their minimum, out of stock, equipment under repair or unusable.
 */
export default async function WarehouseMapPage() {
  const actor = await requireActor();
  const mats = can(actor, "material:read"), eqs = can(actor, "equipment:read");
  // neither register: the usual "no permission" handling of requireActor
  if (!mats && !eqs) await requireActor("equipment:read");
  const since = new Date(Date.now() - 30 * 864e5);
  const [locations, materials, equipment, picks] = await Promise.all([
    prisma.location.findMany({ where: { isActive: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
    mats
      ? prisma.material.findMany({
          where: { status: "ACTIVE" },
          orderBy: [{ category: { name: "asc" } }, { code: "asc" }],
          select: { id: true, code: true, name: true, quantityOnHand: true, minQuantity: true, locationId: true, unit: { select: { name: true } } },
        })
      : [],
    eqs
      ? prisma.equipment.findMany({
          where: { status: { not: "RETIRED" } },
          orderBy: [{ category: { name: "asc" } }, { code: "asc" }],
          select: { id: true, code: true, name: true, status: true, locationId: true },
        })
      : [],
    mats ? prisma.stockTransaction.groupBy({ by: ["materialId"], where: { type: "ISSUE", occurredAt: { gte: since } }, _count: true }) : [],
  ]);
  const pickBy = new Map(picks.map((p) => [p.materialId, p._count]));
  const zoneOf = new Map(locations.map((l, i) => [l.id, i]));
  const zones = locations.map((l) => ({ code: l.code, name: l.name }));
  const NONE = zones.length;
  const items: WhItem[] = [];
  for (const m of materials) {
    const qty = Number(m.quantityOnHand), min = Number(m.minQuantity);
    const ref = min > 0 ? min * 3 : qty > 0 ? qty : 1;
    const state: ItemState = qty <= 0 ? "out" : min > 0 && qty <= min ? "low" : "ok";
    items.push({
      id: m.id,
      kind: "mat",
      code: m.code,
      name: m.name,
      href: `/materials/${m.id}`,
      zone: m.locationId != null ? (zoneOf.get(m.locationId) ?? NONE) : NONE,
      state,
      fill: Math.min(1, Math.max(0, qty / ref)),
      picks: pickBy.get(m.id) ?? 0,
      qtyText: `${fmt(qty)} ${m.unit.name}`,
      stateText: state === "out" ? "หมด" : state === "low" ? `ใกล้หมด · ขั้นต่ำ ${fmt(min)}` : min > 0 ? `ขั้นต่ำ ${fmt(min)}` : "",
    });
  }
  for (const e of equipment) {
    const s = EQ[e.status] ?? { state: "ok" as ItemState, text: e.status };
    items.push({
      id: e.id,
      kind: "eq",
      code: e.code,
      name: e.name,
      href: `/equipment/${e.id}`,
      zone: e.locationId != null ? (zoneOf.get(e.locationId) ?? NONE) : NONE,
      state: s.state,
      fill: 1,
      picks: 0,
      qtyText: "1 ชิ้น",
      stateText: s.text,
    });
  }
  if (items.some((i) => i.zone === NONE)) zones.push({ code: "—", name: "ยังไม่ระบุที่เก็บ" });
  const data: MapData = { zones, items };

  return (
    <>
      <PageHeader
        title="แผนที่คลัง"
        description="วัสดุและอุปกรณ์ทุกรายการบนชั้นวางของจุดจัดเก็บจริง สีเฉพาะจุดที่มีปัญหา · ค้นหาแล้วระบบพาไปหาพร้อมเส้นทางจากประตู"
        help="ทะเบียนเก็บแค่จุดจัดเก็บ ยังไม่เก็บชั้นหรือช่อง ระบบจึงจัดเรียงในชั้นวางให้อัตโนมัติตามประเภท หมวด และรหัส · ความสูงของกล่องวัสดุเทียบกับ 3 เท่าของจำนวนขั้นต่ำ · รายการที่ยังไม่ระบุที่เก็บอยู่ในโซน “ยังไม่ระบุที่เก็บ”"
      />
      <WarehouseMapLoader data={data} />
    </>
  );
}
