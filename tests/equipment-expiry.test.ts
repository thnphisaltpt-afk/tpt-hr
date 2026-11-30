import { beforeEach, describe, expect, it } from "vitest";
import { equipmentExpiryDate, equipmentHasExpired } from "@/lib/equipment-expiry";
import { prisma } from "@/lib/db";
import { resetDb } from "./helpers";
import { REPORTS } from "@/services/reports";
import { syncNotifications } from "@/services/notification";

describe("three calendar month equipment expiry", () => {
  it.each([
    ["2026-11-06", "2027-02-06"],
    ["2026-01-31", "2026-04-30"],
    ["2025-11-30", "2026-02-28"],
    ["2023-11-30", "2024-02-29"],
    ["2024-02-29", "2024-05-31"],
    ["2026-09-30", "2026-12-31"],
    ["2026-06-30", "2026-09-30"],
    ["2026-02-28", "2026-05-31"],
    ["2026-09-29", "2026-12-29"],
  ])("%s expires on %s", (registered, expected) => {
    expect(equipmentExpiryDate(registered).toISOString().slice(0, 10)).toBe(expected);
  });
  it("changes state at Bangkok midnight, not UTC midnight", () => {
    expect(equipmentHasExpired("2026-11-06", new Date("2027-02-05T16:59:59.999Z"))).toBe(false);
    expect(equipmentHasExpired("2026-11-06", new Date("2027-02-05T17:00:00.000Z"))).toBe(true);
  });
});

describe("equipment expiration notifications", () => {
  beforeEach(resetDb);
  it("appears only when due, deduplicates, preserves read state and resolves after a date edit or retirement", async () => {
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: "admin" } });
    const category = await prisma.equipmentCategory.findFirstOrThrow();
    const outsider = await prisma.user.create({ data: { username:"expiry-no-role", fullName:"No access", passwordHash:admin.passwordHash } });
    const eq = await prisma.equipment.create({ data: { code:"EXPIRY-TEST",name:"อุปกรณ์ทดสอบวันหมดอายุ",categoryId:category.id,registeredAt:new Date("2026-01-31T00:00:00Z") } });
    const report=REPORTS.find(r=>r.key==="equipment-register")!;
    const reportRows=await report.run({},100);
    expect(reportRows[0]).toHaveLength(report.columns.length);
    expect((reportRows[0].at(-1) as Date).toISOString().slice(0,10)).toBe("2026-04-30");
    const find = () => prisma.notification.findMany({ where: { type:"EQUIPMENT_EXPIRED",refId:eq.id,recipientId:admin.id,resolvedAt:null } });
    await syncNotifications({ force:true,now:new Date("2026-04-29T16:59:59Z") });
    expect(await find()).toHaveLength(0);
    await syncNotifications({ force:true,now:new Date("2026-04-29T17:00:00Z") });
    await syncNotifications({ force:true,now:new Date("2026-04-30T03:00:00Z") });
    const alerts=await find();
    expect(alerts).toHaveLength(1);
    expect(alerts[0].link).toBe(`/equipment/${eq.id}`);
    expect(alerts[0].title).toContain("หมดอายุ");
    expect(await prisma.notification.count({where:{recipientId:outsider.id,type:"EQUIPMENT_EXPIRED"}})).toBe(0);
    await prisma.notification.update({where:{id:alerts[0].id},data:{readAt:new Date()}});
    await syncNotifications({force:true,now:new Date("2026-04-30T04:00:00Z")});
    expect((await find())[0].readAt).not.toBeNull();
    await prisma.equipment.update({where:{id:eq.id},data:{registeredAt:new Date("2026-04-01T00:00:00Z")}});
    await syncNotifications({force:true,now:new Date("2026-04-30T04:00:00Z")});
    expect(await find()).toHaveLength(0);
    await syncNotifications({force:true,now:new Date("2026-07-01T00:00:00Z")});
    expect(await find()).toHaveLength(1);
    await prisma.equipment.update({where:{id:eq.id},data:{status:"RETIRED"}});
    await syncNotifications({force:true,now:new Date("2026-07-02T00:00:00Z")});
    expect(await find()).toHaveLength(0);
  });
});
