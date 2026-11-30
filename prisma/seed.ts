import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { seedBase } from "./seed-base";

/**
 * Development seed: reference data, one user per role, and a small made-up company (fictional people, not anyone's
 * real records) with this month's attendance, leave and OT so every screen has something to show.
 * Refuses to run in production.
 */
const DAY = 86_400_000;
const bkkToday = () => new Date(`${new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" })}T00:00:00Z`);
const qrKey = () => randomBytes(8).toString("base64url").slice(0, 10).toLowerCase();

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_SEED_IN_PRODUCTION !== "true") {
    throw new Error("Refusing to seed sample data in production. Use scripts/create-admin.ts instead.");
  }
  const prisma = new PrismaClient();
  try {
    const password = process.env.DEV_SEED_PASSWORD ?? "Passw0rd!";
    await seedBase(prisma, { users: { password } });
    if (await prisma.employee.count()) {
      console.log("Sample employees already exist; reference data refreshed.");
      return;
    }

    const office = await prisma.department.upsert({ where: { code: "OFFICE" }, update: {}, create: { code: "OFFICE", name: "ธุรการออฟฟิศ" } });
    const site = await prisma.department.upsert({ where: { code: "SITE" }, update: {}, create: { code: "SITE", name: "Site Construction" } });
    const hq = await prisma.site.upsert({ where: { code: "HQ" }, update: {}, create: { code: "HQ", name: "สำนักงานใหญ่", radiusM: 150 } });
    const fa = await prisma.site.upsert({ where: { code: "FA" }, update: {}, create: { code: "FA", name: "โรงงาน 3", radiusM: 300 } });

    const people: [string, string, "MONTHLY" | "DAILY", number, string, string][] = [
      ["อารีย์ ตัวอย่าง", "เจ้าหน้าที่บุคคล", "MONTHLY", 18000, office.id, hq.id],
      ["บุญมี ทดสอบ", "บัญชี", "MONTHLY", 20000, office.id, hq.id],
      ["ชาญ ตัวอย่าง", "หัวหน้าช่าง", "MONTHLY", 25000, site.id, fa.id],
      ["ดวงใจ ทดลอง", "พนักงานสโตร์", "DAILY", 450, site.id, fa.id],
      ["เอก สมมติ", "ช่างเชื่อม", "DAILY", 600, site.id, fa.id],
      ["ฟ้า ตัวอย่าง", "ช่างเชื่อม", "DAILY", 565, site.id, fa.id],
      ["กล้า ทดสอบ", "ผู้ช่วยช่าง", "DAILY", 400, site.id, fa.id],
      ["ใหม่ สมมติ", "ผู้ช่วยช่าง", "DAILY", 400, site.id, fa.id],
      ["นที ตัวอย่าง", "ช่างปูน-ไม้", "DAILY", 500, site.id, fa.id],
      ["รุ้ง ทดลอง", "งานทั่วไป", "DAILY", 360, site.id, fa.id],
    ];
    const employees = [];
    for (const [i, [fullName, position, payType, payRate, departmentId, siteId]] of people.entries()) {
      employees.push(
        await prisma.employee.create({
          data: { code: `EMP${String(i + 1).padStart(3, "0")}`, fullName, position, payType, payRate, departmentId, siteId, qrKey: qrKey(), hireDate: new Date("2025-01-06T00:00:00Z") },
        }),
      );
    }
    await prisma.documentSequence.create({ data: { docType: "EMP", year: new Date().getUTCFullYear(), prefix: "EMP", pattern: "{PREFIX}{SEQ:3}", lastNumber: employees.length } });
    const me = await prisma.user.findUniqueOrThrow({ where: { username: "employee" } });
    await prisma.employee.update({ where: { id: employees[6].id }, data: { userId: me.id } });

    // Attendance for the days of this month so far (Mon–Sat), a few late, the last few people not in yet today.
    const today = bkkToday();
    const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    for (let d = first; d <= today; d = new Date(d.getTime() + DAY)) {
      if (d.getUTCDay() === 0) continue;
      const isToday = d.getTime() === today.getTime();
      for (const [i, e] of employees.entries()) {
        if (isToday && i >= 7) continue;
        if ((d.getUTCDate() + i) % 11 === 0) continue; // the odd day off
        const late = (d.getUTCDate() * 3 + i) % 13 === 0;
        const site = e.siteId === hq.id ? hq : fa;
        await prisma.timeLog.create({ data: { employeeId: e.id, workDate: d, kind: "IN", time: late ? "08:24" : `07:${String(40 + ((i * 7) % 19)).padStart(2, "0")}`, method: i % 2 ? "QR" : "GPS", siteId: site.id, siteName: site.name, status: late ? "มาสาย" : "ปกติ" } });
        if (!isToday && !(i === 4 && d.getTime() === today.getTime() - DAY))
          await prisma.timeLog.create({ data: { employeeId: e.id, workDate: d, kind: "OUT", time: "17:0" + (i % 6), method: i % 2 ? "QR" : "GPS", siteId: site.id, siteName: site.name, status: "ปกติ" } });
      }
    }
    await prisma.leaveRecord.createMany({
      data: [
        { employeeId: employees[3].id, type: "ลาป่วย", fromDate: new Date(first.getTime() + 2 * DAY), toDate: new Date(first.getTime() + 2 * DAY), days: 1, status: "APPROVED" },
        { employeeId: employees[8].id, type: "ลากิจ", fromDate: today, toDate: today, days: 1, status: "APPROVED", note: "ธุระที่อำเภอ" },
        { employeeId: employees[5].id, type: "ลาพักร้อน", fromDate: new Date(today.getTime() + 3 * DAY), toDate: new Date(today.getTime() + 4 * DAY), days: 2, status: "PENDING", requestedById: me.id },
      ],
    });
    await prisma.otRequest.createMany({
      data: [
        { employeeId: employees[4].id, workDate: new Date(today.getTime() - DAY), startTime: "17:00", endTime: "20:00", hours: 3, location: "โรงงาน 3", reason: "เร่งงานตามออเดอร์", orderedBy: "ชาญ ตัวอย่าง", status: "APPROVED" },
        { employeeId: employees[6].id, workDate: today, startTime: "17:00", endTime: "19:00", hours: 2, location: "โรงงาน 3", reason: "เก็บงานเชื่อม", orderedBy: "ชาญ ตัวอย่าง", status: "PENDING", requestedById: me.id },
      ],
    });
    await prisma.holiday.createMany({ data: [{ date: new Date("2026-12-05T00:00:00Z"), name: "วันพ่อแห่งชาติ" }, { date: new Date("2026-12-31T00:00:00Z"), name: "วันสิ้นปี" }], skipDuplicates: true });
    console.log(`Seeded. Dev users: admin, hr, supervisor, accounting, employee, auditor (password: ${password}); ${employees.length} sample employees.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
