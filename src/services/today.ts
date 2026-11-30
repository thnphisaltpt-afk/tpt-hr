import { certificatesNeedingAttention } from "./training";
import { prisma } from "@/lib/db";
import { can, type Actor } from "@/lib/authz";
import { addDays, todayDate } from "@/lib/workday";

/** One line of "งานวันนี้": what to do, how many, where to do it. */
export interface TodayTask {
  key: string;
  label: string;
  count: number;
  unit: string;
  href: string;
  icon: string;
  /** Late work (expired certificates) is listed first and marked red. */
  urgent?: boolean;
}

/** Days before a certificate expires that it shows up as "ใกล้หมดอายุ". */
export const TRAINING_SOON_DAYS = 60; // as the old app (trnSt)
/** How far back a missing clock-out is still chased. */
export const MISSING_OUT_DAYS = 7;
/** Device clock off by more than this many seconds is reported to HR. */
export const CLOCK_SKEW_LIMIT_S = 120;

/** Employees with a clock-in but no clock-out on a past day of the last week: [{ employeeId, workDate }]. */
export async function missingClockOuts(now = new Date()) {
  const today = todayDate(now);
  return prisma.$queryRaw<{ employee_id: string; work_date: Date }[]>`
    SELECT i.employee_id, i.work_date FROM time_logs i
    WHERE i.kind = 'IN' AND i.work_date >= ${addDays(today, -MISSING_OUT_DAYS)} AND i.work_date < ${today}
      AND NOT EXISTS (SELECT 1 FROM time_logs o WHERE o.kind = 'OUT' AND o.employee_id = i.employee_id AND o.work_date = i.work_date)
    GROUP BY i.employee_id, i.work_date`;
}

/** Active employees with no clock-in today and no leave covering today. */
export async function notClockedInToday(now = new Date()) {
  const today = todayDate(now);
  return prisma.employee.count({
    where: {
      status: "ACTIVE",
      timeLogs: { none: { workDate: today, kind: "IN" } },
      leaves: { none: { fromDate: { lte: today }, toDate: { gte: today }, status: { in: ["APPROVED", "PENDING"] } } },
    },
  });
}

/**
 * The work waiting for this user today, from live data and only for what their role may act on.
 * Shown once a day as a popup after sign-in, from the "งานวันนี้" button, and on "งานของฉัน".
 * Counts only: each line links to the list where the work is done. Lines with nothing to do are left out.
 */
export async function todayTasks(actor: Actor, now = new Date()): Promise<TodayTask[]> {
  const has = (p: Parameters<typeof can>[1]) => can(actor, p);
  const today = todayDate(now);
  const soon = addDays(today, TRAINING_SOON_DAYS);
  const notMine = { OR: [{ requestedById: null }, { requestedById: { not: actor.id } }] };
  const isHoliday = await prisma.holiday.findUnique({ where: { date: today }, select: { id: true } });

  const [otPending, leavePending, signups, missingOut, notIn, trainExpired, trainSoon, skewed] = await Promise.all([
    has("ot:approve") ? prisma.otRequest.count({ where: { status: "PENDING", ...notMine } }) : 0,
    has("leave:approve") ? prisma.leaveRecord.count({ where: { status: "PENDING", ...notMine } }) : 0,
    has("user:manage") ? prisma.user.count({ where: { isActive: false, signupRequestedAt: { not: null } } }) : 0,
    has("time:write") ? missingClockOuts(now).then((r) => r.length) : 0,
    has("time:read_all") && !isHoliday ? notClockedInToday(now) : 0,
    has("training:write") ? certificatesNeedingAttention(now).then((r) => r.filter((x) => x.expired).length) : 0,
    has("training:write") ? certificatesNeedingAttention(now).then((r) => r.filter((x) => !x.expired).length) : 0,
    has("time:devices")
      ? prisma.scanDevice.count({ where: { isActive: true, OR: [{ clockSkewS: { gt: CLOCK_SKEW_LIMIT_S } }, { clockSkewS: { lt: -CLOCK_SKEW_LIMIT_S } }] } })
      : 0,
  ]);

  const tasks: TodayTask[] = [
    // Not urgent: as in the old app, a past day without a clock-out is counted up to the end of the work day.
    { key: "missing-out", label: "ไม่มีเวลาออกงาน (ระบบนับถึง 17:00)", count: missingOut, unit: "รายการ", href: "/attendance?missing=out", icon: "pin" },
    { key: "training-expired", label: "ใบเซอร์หมดอายุแล้ว", count: trainExpired, unit: "ใบ", href: "/training?expiry=expired", icon: "award", urgent: true },
    { key: "ot-pending", label: "OT รออนุมัติ", count: otPending, unit: "ใบ", href: "/ot?status=PENDING", icon: "timer" },
    { key: "leave-pending", label: "ใบลารออนุมัติ", count: leavePending, unit: "ใบ", href: "/leave?status=PENDING", icon: "leave" },
    { key: "signup", label: "ผู้สมัครใช้งานรออนุมัติ", count: signups, unit: "คน", href: "/settings/users?status=pending", icon: "users" },
    { key: "not-in", label: "ยังไม่ลงเวลาเข้างานวันนี้", count: notIn, unit: "คน", href: "/time?show=absent", icon: "pin" },
    { key: "training-soon", label: `ใบเซอร์หมดอายุใน ${TRAINING_SOON_DAYS} วัน`, count: trainSoon, unit: "ใบ", href: "/training?expiry=soon", icon: "award" },
    { key: "device-clock", label: "นาฬิกาเครื่องสแกนไม่ตรง", count: skewed, unit: "เครื่อง", href: "/scan", icon: "device" },
  ];
  return tasks.filter((t) => t.count > 0);
}
