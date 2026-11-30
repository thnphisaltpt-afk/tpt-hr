import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { bangkokNow } from "@/lib/clock";
import { prisma } from "@/lib/db";
import { hrSettings } from "@/lib/hr-settings";
import { employeeOptions } from "@/lib/options";
import { param, type SearchParams } from "@/lib/search-params";
import { addDays, dayOf, ymd } from "@/lib/workday";
import { OtForm } from "./ot-form";

export const metadata: Metadata = { title: "ขอ OT" };

export default async function NewOtPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("ot:request");
  const sp = await searchParams;
  const today = bangkokNow().date;
  const approver = can(actor, "ot:approve");
  const from = addDays(dayOf(today), -62);
  const to = addDays(dayOf(today), 62);
  const [me, emps, settings, hols] = await Promise.all([
    prisma.employee.findUnique({ where: { userId: actor.id }, select: { code: true, fullName: true } }),
    approver ? employeeOptions() : [],
    hrSettings(),
    prisma.holiday.findMany({ where: { date: { gte: from, lte: to } }, select: { date: true } }),
  ]);
  const off: string[] = hols.map((h) => ymd(h.date));
  for (let d = from; d <= to; d = addDays(d, 1)) if (settings.weeklyOff.includes(d.getUTCDay())) off.push(ymd(d));
  return (
    <>
      <PageHeader title="ขอ OT" description={approver ? "บันทึกให้ผู้อื่นจะอนุมัติทันที · ของตัวเองต้องให้ผู้อื่นอนุมัติ" : "ส่งคำขอแล้วรอหัวหน้าอนุมัติ ติดตามได้ที่ งานของฉัน"} />
      <OtForm employees={emps} me={me ? `${me.code} · ${me.fullName}` : null} approver={approver} today={today} dayEnd={settings.payDay.end} offDays={off} preselect={approver ? param(sp, "employee") : undefined} />
    </>
  );
}
