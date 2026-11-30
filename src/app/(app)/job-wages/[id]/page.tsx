import type { Metadata } from "next";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { getJobSheet } from "@/services/job-wage";
import { JobEditor } from "./job-editor";

export const metadata: Metadata = { title: "ตารางค่าแรงงานซ่อม" };

export default async function JobWagePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("payroll:read");
  const { id } = await params;
  const [{ sheet, calendar }, emps, holidays] = await Promise.all([
    getJobSheet(actor, id),
    prisma.employee.findMany({ where: { status: "ACTIVE" }, orderBy: { code: "asc" }, select: { fullName: true, nickname: true, position: true, payType: true, payRate: true } }),
    // The whole calendar, so changing the dates in the editor colours new days right away.
    prisma.holiday.findMany({ select: { date: true, name: true } }),
  ]);
  return (
    <JobEditor
      initial={sheet}
      holidays={holidays.map((h) => [h.date.toISOString().slice(0, 10), h.name] as [string, string])}
      weeklyOff={calendar.weeklyOff}
      employees={emps.map((e) => ({ name: e.fullName, nickname: e.nickname ?? "", position: e.position ?? "", dailyRate: e.payType === "DAILY" ? Number(e.payRate) : 0 }))}
      writer={can(actor, "payroll:write")}
    />
  );
}
