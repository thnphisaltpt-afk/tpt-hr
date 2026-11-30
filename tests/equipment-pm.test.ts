import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { addMonths, nextPmAfter, pmStatus } from "@/lib/equipment-pm";
import { todayDateOnly } from "@/lib/vehicle-reminders";
import { createEquipment, updateEquipment } from "@/services/equipment";
import {
  createMaintenanceOrder,
  transitionMaintenance,
} from "@/services/maintenance";
import { pmDueEquipment, syncNotifications } from "@/services/notification";
import { actor, actors, resetDb } from "./helpers";

const ymd = (d: Date | null | undefined) =>
  d?.toISOString().slice(0, 10) ?? null;
const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe("PM dates (pure)", () => {
  it("adds months, keeping month ends sane", () => {
    expect(ymd(addMonths(day("2026-01-31"), 1))).toBe("2026-02-28");
    expect(ymd(addMonths(day("2026-11-18"), 3))).toBe("2027-02-18");
    expect(ymd(nextPmAfter(new Date("2026-11-17T18:00:00Z"), 6))).toBe(
      "2027-05-18",
    ); // 01:00 Bangkok on 18 Nov
  });
  it("is due within 7 days and overdue after", () => {
    const now = new Date("2026-11-18T03:00:00Z");
    expect(pmStatus(day("2026-11-25"), now)).toMatchObject({
      state: "soon",
      days: 7,
    });
    expect(pmStatus(day("2026-11-26"), now)?.state).toBe("ok");
    expect(pmStatus(day("2026-11-16"), now)).toMatchObject({
      state: "overdue",
      text: "เลยกำหนด 2 วัน",
    });
  });
});

describe("preventive maintenance", () => {
  let a: Awaited<ReturnType<typeof actors>>;
  let asset: Awaited<ReturnType<typeof actor>>;
  let tech: Awaited<ReturnType<typeof actor>>;
  let categoryId: string;
  beforeEach(async () => {
    await resetDb();
    a = await actors();
    asset = await actor("asset");
    tech = await actor("tech");
    categoryId = (await prisma.equipmentCategory.findFirstOrThrow()).id;
  });

  it("an interval without a date starts from today", async () => {
    const eq = await createEquipment(asset, {
      name: "แอร์ห้องประชุม",
      categoryId,
      registeredAt: "2026-01-01",
      pmEveryMonths: 3,
    });
    expect(ymd(eq.nextPmAt)).toBe(ymd(addMonths(todayDateOnly(), 3)));
  });

  it("alerts when due, stops once a PM order is open, and completing it rolls the date on", async () => {
    const due = new Date(todayDateOnly().getTime() + 3 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const eq = await createEquipment(asset, {
      name: "เครื่องปั่นไฟ",
      categoryId,
      registeredAt: "2026-01-01",
      pmEveryMonths: 6,
      nextPmAt: due,
      pmChecklist: "เปลี่ยนน้ำมันเครื่อง",
    });
    expect((await pmDueEquipment()).map((e) => e.id)).toEqual([eq.id]);
    await syncNotifications({ force: true });
    const open = () =>
      prisma.notification.findMany({
        where: { type: "EQUIPMENT_PM_DUE", refId: eq.id, resolvedAt: null },
      });
    expect((await open()).map((n) => n.recipientId)).toContain(tech.id);

    const order = await createMaintenanceOrder(a.employee, {
      equipmentId: eq.id,
      repairType: "บำรุงรักษาตามแผน",
      symptom: "เปลี่ยนน้ำมันเครื่อง",
      blocksUsage: false,
      isPreventive: true,
    });
    expect(await pmDueEquipment()).toHaveLength(0);
    await syncNotifications({ force: true });
    expect(await open()).toHaveLength(0);

    await transitionMaintenance(tech, order.id, { to: "IN_PROGRESS" });
    await transitionMaintenance(tech, order.id, {
      to: "COMPLETED",
      note: "เปลี่ยนน้ำมันแล้ว",
    });
    const after = await prisma.equipment.findUniqueOrThrow({
      where: { id: eq.id },
    });
    expect(ymd(after.lastPmAt)).toBe(ymd(todayDateOnly()));
    expect(ymd(after.nextPmAt)).toBe(ymd(addMonths(todayDateOnly(), 6)));
    expect(after.status).toBe("AVAILABLE"); // PM did not take it out of service
  });

  it("an ordinary repair does not move the PM date", async () => {
    const eq = await createEquipment(asset, {
      name: "สว่าน",
      categoryId,
      registeredAt: "2026-01-01",
      pmEveryMonths: 12,
      nextPmAt: "2027-01-10",
    });
    const r = await createMaintenanceOrder(a.employee, {
      equipmentId: eq.id,
      repairType: "ซ่อมแก้ไข (ชำรุด/เสีย)",
      symptom: "ไม่ติด",
    });
    await transitionMaintenance(tech, r.id, { to: "IN_PROGRESS" });
    await transitionMaintenance(tech, r.id, {
      to: "COMPLETED",
      note: "เปลี่ยนสวิตช์",
    });
    expect(
      ymd(
        (await prisma.equipment.findUniqueOrThrow({ where: { id: eq.id } }))
          .nextPmAt,
      ),
    ).toBe("2027-01-10");
    await updateEquipment(asset, eq.id, {
      name: "สว่าน",
      categoryId,
      registeredAt: "2026-01-01",
      pmEveryMonths: "",
      nextPmAt: "",
    });
    expect(
      (await prisma.equipment.findUniqueOrThrow({ where: { id: eq.id } }))
        .nextPmAt,
    ).toBeNull();
  });
});
