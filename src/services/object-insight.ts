import { prisma } from "@/lib/db";
import { accumulated, bookValue, endOfMonth, type DepInput } from "@/lib/vehicle-depreciation";
import { warrantyDaysLeft } from "@/lib/equipment-warranty";
import { tzParts } from "@/lib/time";
import { SALVAGE } from "./equipment-depreciation";

/**
 * Object page (v1.44, phase 3 of the v2 structure): the figures that answer "what is the state of this thing" in one
 * strip, plus a plain recommendation. Read-only; every figure comes from records already in the system.
 */

export type Advice = { tone: "success" | "warning" | "danger" | "info"; title: string; why: string };

export async function equipmentInsight(id: string) {
  const eq = await prisma.equipment.findUnique({
    where: { id },
    include: {
      category: { select: { usefulLifeYears: true } },
      maintenanceOrders: { select: { status: true, totalCost: true, reportedAt: true, isPreventive: true } },
      loanItems: { select: { id: true } },
    },
  });
  if (!eq) return null;
  const now = new Date();
  const done = eq.maintenanceOrders.filter((m) => m.status === "COMPLETED" || m.status === "UNREPAIRABLE");
  const repairCost = done.reduce((n, m) => n + Number(m.totalCost), 0);
  const yearAgo = new Date(now.getTime() - 365 * 86_400_000);
  const repairsYear = eq.maintenanceOrders.filter((m) => !m.isPreventive && m.reportedAt >= yearAgo && m.status !== "CANCELLED").length;
  const cost = eq.purchasePrice == null ? null : Number(eq.purchasePrice);
  const years = eq.category.usefulLifeYears;
  const t = tzParts(now);
  const asOf = endOfMonth(t.year, t.month);
  const dep: DepInput | null =
    cost && cost > SALVAGE && years ? { cost, salvage: SALVAGE, years, start: eq.purchasedAt ?? eq.registeredAt } : null;
  const book = dep ? bookValue(dep, asOf) : null;
  const ageDays = Math.max(0, Math.floor((now.getTime() - (eq.purchasedAt ?? eq.registeredAt).getTime()) / 86_400_000));

  // Repair or replace: repair spend against what the item is worth, and how often it breaks.
  let advice: Advice;
  if (eq.status === "RETIRED") advice = { tone: "info", title: "เลิกใช้งานแล้ว", why: "ไม่คิดค่าเสื่อมและไม่เตือนรอบบำรุงรักษาอีก" };
  else if (cost && repairCost >= cost * 0.6)
    advice = { tone: "danger", title: "ควรพิจารณาเปลี่ยนใหม่", why: `ค่าซ่อมสะสม ${pct(repairCost, cost)} ของราคาซื้อ` };
  else if (book != null && book > SALVAGE && repairCost >= book)
    advice = { tone: "danger", title: "ควรพิจารณาเปลี่ยนใหม่", why: "ค่าซ่อมสะสมเกินมูลค่าคงเหลือแล้ว" };
  else if (repairsYear >= 3)
    advice = { tone: "warning", title: "เสียบ่อย ควรเฝ้าระวัง", why: `แจ้งซ่อม ${repairsYear} ครั้งใน 12 เดือน` };
  else if (cost && repairCost >= cost * 0.3)
    advice = { tone: "warning", title: "เริ่มมีค่าซ่อมสูง", why: `ค่าซ่อมสะสม ${pct(repairCost, cost)} ของราคาซื้อ` };
  else if (!cost)
    advice = { tone: "info", title: "ยังประเมินความคุ้มค่าไม่ได้", why: "ยังไม่มีราคาซื้อในทะเบียน" };
  else advice = { tone: "success", title: "ยังคุ้มซ่อม", why: repairCost ? `ค่าซ่อมสะสม ${pct(repairCost, cost)} ของราคาซื้อ` : "ยังไม่เคยมีค่าซ่อม" };

  return {
    cost,
    book,
    accumulated: dep ? accumulated(dep, asOf) : null,
    repairCost,
    repairs: done.length,
    repairsYear,
    loans: eq.loanItems.length,
    ageDays,
    warrantyDays: warrantyDaysLeft(eq.warrantyUntil, now),
    advice,
  };
}

const pct = (a: number, b: number) => `${Math.round((a / b) * 100)}%`;

export async function materialInsight(id: string) {
  const m = await prisma.material.findUnique({ where: { id }, include: { unit: true } });
  if (!m) return null;
  const now = new Date();
  const since = new Date(now.getTime() - 90 * 86_400_000);
  const [issued, lastIn] = await Promise.all([
    prisma.stockTransaction.aggregate({
      _sum: { qtyChange: true },
      where: { materialId: id, qtyChange: { lt: 0 }, occurredAt: { gte: since }, type: "ISSUE" },
    }),
    prisma.stockTransaction.findFirst({
      where: { materialId: id, type: "RECEIPT" },
      orderBy: { occurredAt: "desc" },
      select: { occurredAt: true, unitCost: true, refDocNo: true },
    }),
  ]);
  const used90 = Math.abs(Number(issued._sum.qtyChange ?? 0));
  const perMonth = used90 / 3;
  const onHand = Number(m.quantityOnHand);
  const daysLeft = perMonth > 0 ? Math.floor(onHand / (perMonth / 30)) : null;
  const min = Number(m.minQuantity);

  let advice: Advice;
  if (onHand <= 0) advice = { tone: "danger", title: "หมดสต็อก", why: "ควรสั่งซื้อทันที" };
  else if (onHand <= min) advice = { tone: "danger", title: "ถึงจุดสั่งซื้อแล้ว", why: `คงเหลือ ≤ ขั้นต่ำ ${fmt(min)} ${m.unit.name}` };
  else if (daysLeft != null && daysLeft <= 30) advice = { tone: "warning", title: `จะหมดในราว ${daysLeft} วัน`, why: `ใช้เฉลี่ย ${fmt(perMonth)} ${m.unit.name}/เดือน (3 เดือนล่าสุด)` };
  else if (perMonth === 0) advice = { tone: "info", title: "ไม่มีการเบิกใน 3 เดือน", why: "ตรวจว่ายังจำเป็นต้องเก็บหรือไม่" };
  else advice = { tone: "success", title: "สต็อกพอใช้", why: daysLeft != null ? `พอใช้อีกราว ${daysLeft} วัน` : "" };

  return {
    perMonth,
    daysLeft,
    lastReceivedAt: lastIn?.occurredAt ?? null,
    lastCost: lastIn?.unitCost == null ? null : Number(lastIn.unitCost),
    lastDoc: lastIn?.refDocNo ?? null,
    advice,
  };
}

const fmt = (n: number) => n.toLocaleString("th-TH", { maximumFractionDigits: 2 });
