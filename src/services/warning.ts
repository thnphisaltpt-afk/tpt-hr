import { z } from "zod";
import { inTransaction, prisma } from "@/lib/db";
import { assertCan, can, type Actor } from "@/lib/authz";
import { forbidden, invalid, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { nextDocNo } from "@/lib/docnumber";
import { bangkokNow } from "@/lib/clock";
import { LATE_LIMIT, WARNING_TYPES, levelText, suggestedLevel, suspension } from "@/lib/warning";
import { addDays, dayOf, ymd } from "@/lib/workday";
import { dayOffCalendar } from "./requests";

const ymdSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง");
const optDate = z.preprocess((v) => (v === "" ? null : v), ymdSchema.nullable().optional());

export const warningSchema = z
  .object({
    employeeId: z.string().min(1, "กรุณาเลือกพนักงาน"),
    issuedByName: z.string().trim().min(1, "กรุณาระบุผู้ออกหนังสือ").max(120),
    date: ymdSchema,
    type: z.enum(WARNING_TYPES),
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    incidentDate: optDate,
    details: z.string().trim().min(1, "กรุณาระบุรายละเอียดข้อเท็จจริง").max(3000),
    suspendDays: z.number().int().min(1).max(30).nullable().optional(),
    suspendFrom: optDate,
    alertKey: z.string().max(120).nullable().optional(),
  })
  .refine((w) => w.level !== 3 || (w.suspendDays ?? 0) > 0, { message: "กรุณาระบุจำนวนวันพักงาน", path: ["suspendDays"] });

/** Letters still in force for someone: issued in the year before `date` and not cancelled. */
export async function lettersInPastYear(employeeId: string, date: string) {
  return prisma.warningLetter.count({ where: { employeeId, status: { not: "CANCELLED" }, date: { gt: addDays(dayOf(date), -365), lte: dayOf(date) } } });
}

export async function listWarnings(actor: Actor, q: { employeeId?: string; status?: string } = {}) {
  const own = can(actor, "warning:read") ? null : await prisma.employee.findUnique({ where: { userId: actor.id }, select: { id: true } });
  if (!own) assertCan(actor, "warning:read", "ดูหนังสือตักเตือน");
  return prisma.warningLetter.findMany({
    where: { ...(own ? { employeeId: own.id } : q.employeeId ? { employeeId: q.employeeId } : {}), ...(q.status ? { status: q.status as never } : {}) },
    orderBy: [{ date: "desc" }, { docNo: "desc" }],
    include: { employee: { select: { id: true, code: true, fullName: true, nickname: true, position: true, userId: true, department: { select: { name: true } } } } },
  });
}

/** One letter: HR/supervisors, or the employee it was issued to. */
export async function getWarning(actor: Actor, id: string) {
  const w = await prisma.warningLetter.findUnique({ where: { id }, include: { employee: { include: { department: { select: { name: true } } } } } });
  if (!w) throw notFound("หนังสือตักเตือน");
  if (w.employee.userId !== actor.id) assertCan(actor, "warning:read", "ดูหนังสือตักเตือน");
  return w;
}

export async function issueWarning(actor: Actor, input: z.input<typeof warningSchema>) {
  assertCan(actor, "warning:write", "ออกหนังสือตักเตือน");
  const d = warningSchema.parse(input);
  const sus = d.level === 3 ? suspension(d.suspendFrom ?? d.date, d.suspendDays!) : null;
  return inTransaction(async (tx) => {
    const e = await tx.employee.findUnique({ where: { id: d.employeeId } });
    if (!e) throw notFound("พนักงาน");
    const w = await tx.warningLetter.create({
      data: {
        docNo: await nextDocNo(tx, "WRN", dayOf(d.date)),
        employeeId: e.id,
        issuedByName: d.issuedByName,
        date: dayOf(d.date),
        type: d.type,
        level: d.level,
        levelText: levelText(d.level, sus ? d.suspendDays : null),
        incidentDate: d.incidentDate ? dayOf(d.incidentDate) : null,
        details: d.details,
        suspendDays: sus ? d.suspendDays! : null,
        suspendFrom: sus ? dayOf(sus.from) : null,
        suspendTo: sus ? dayOf(sus.to) : null,
        alertKey: d.alertKey ?? null,
        createdById: actor.id,
      },
    });
    await writeAudit(tx, actor, { action: "CREATE", module: "warning", refId: w.id, refDocNo: w.docNo, newValue: { employee: e.code, type: w.type, level: w.levelText } });
    return { id: w.id, docNo: w.docNo };
  });
}

export const ackSchema = z.object({ refused: z.boolean().default(false), witness: z.string().trim().max(120).optional() });

/** Signed for (the employee themself, or HR recording it), or refused with a witness's name (old ackWarn). */
export async function acknowledgeWarning(actor: Actor, id: string, input: z.input<typeof ackSchema>) {
  const d = ackSchema.parse(input);
  return inTransaction(async (tx) => {
    const w = await tx.warningLetter.findUnique({ where: { id }, include: { employee: { select: { userId: true, code: true } } } });
    if (!w) throw notFound("หนังสือตักเตือน");
    const self = w.employee.userId === actor.id;
    if (!self && !can(actor, "warning:write")) throw forbidden("บันทึกการรับทราบหนังสือตักเตือน");
    if (w.status !== "ISSUED") throw invalid("หนังสือฉบับนี้บันทึกการรับทราบไปแล้ว หรือถูกยกเลิก");
    if (d.refused && !d.witness) throw invalid("กรุณาระบุชื่อพยาน");
    if (d.refused && self) throw invalid("การปฏิเสธลงชื่อต้องบันทึกโดย HR พร้อมพยาน");
    const today = bangkokNow().date;
    await tx.warningLetter.update({ where: { id }, data: { status: d.refused ? "REFUSED" : "ACKNOWLEDGED", acknowledgedAt: dayOf(today), witness: d.refused ? d.witness : null } });
    await writeAudit(tx, actor, { action: "STATUS_CHANGE", module: "warning", refId: id, refDocNo: w.docNo, newValue: d.refused ? { status: "ปฏิเสธลงชื่อ", witness: d.witness } : { status: "รับทราบ" } });
    return { ok: true };
  });
}

/** Cancel keeps the letter on record (not counted for the next level); delete removes it entirely. */
export async function cancelWarning(actor: Actor, id: string, reason?: string) {
  assertCan(actor, "warning:write", "ยกเลิกหนังสือตักเตือน");
  return inTransaction(async (tx) => {
    const w = await tx.warningLetter.findUnique({ where: { id } });
    if (!w) throw notFound("หนังสือตักเตือน");
    if (w.status === "CANCELLED") throw invalid("ยกเลิกไปแล้ว");
    await tx.warningLetter.update({ where: { id }, data: { status: "CANCELLED" } });
    await writeAudit(tx, actor, { action: "STATUS_CHANGE", module: "warning", refId: id, refDocNo: w.docNo, newValue: { status: "ยกเลิก" }, note: reason ?? null });
    return { ok: true };
  });
}

export async function deleteWarning(actor: Actor, id: string) {
  assertCan(actor, "warning:write", "ลบหนังสือตักเตือน");
  return inTransaction(async (tx) => {
    const w = await tx.warningLetter.findUnique({ where: { id }, include: { employee: { select: { code: true } } } });
    if (!w) throw notFound("หนังสือตักเตือน");
    await tx.warningLetter.delete({ where: { id } });
    await writeAudit(tx, actor, { action: "DELETE", module: "warning", refId: id, refDocNo: w.docNo, oldValue: { employee: w.employee.code, date: ymd(w.date), type: w.type, level: w.levelText, details: w.details } });
    return { ok: true };
  });
}

export interface WarningSuggestion { key: string; employeeId: string; employeeName: string; code: string; type: (typeof WARNING_TYPES)[number]; reason: string; details: string }

/**
 * Who may need a letter (old alertList): late 3+ times this month, each recorded absence, and 3 work days absent in a row
 * (ม.119(5)). A suggestion disappears once a letter answers it or it is dismissed.
 */
export async function warningSuggestions(actor: Actor, opts: { now?: Date } = {}): Promise<WarningSuggestion[]> {
  assertCan(actor, "warning:write", "ดูรายการที่ควรออกหนังสือเตือน");
  return computeSuggestions(opts.now);
}

export async function computeSuggestions(now?: Date): Promise<WarningSuggestion[]> {
  const today = bangkokNow(now).date;
  const ym = today.slice(0, 7);
  const first = dayOf(`${ym}-01`);
  const yearStart = dayOf(`${today.slice(0, 4)}-01-01`);
  const [emps, lates, absences, used, dismissed] = await Promise.all([
    prisma.employee.findMany({ where: { status: "ACTIVE" }, select: { id: true, legacyId: true, code: true, fullName: true } }),
    prisma.timeLog.groupBy({ by: ["employeeId"], where: { kind: "IN", status: "มาสาย", workDate: { gte: first, lte: dayOf(today) } }, _count: { _all: true } }),
    prisma.leaveRecord.findMany({ where: { type: "ขาดงาน", status: "APPROVED", fromDate: { gte: yearStart } }, orderBy: { fromDate: "asc" } }),
    prisma.warningLetter.findMany({ where: { alertKey: { not: null } }, select: { alertKey: true } }),
    prisma.hrSetting.findUnique({ where: { key: "legacy.dismissedAlerts" } }),
  ]);
  const skip = new Set<string>([...used.map((u) => u.alertKey!), ...((dismissed?.value as string[] | null) ?? [])]);
  const byId = new Map(emps.map((e) => [e.id, e]));
  const ref = (e: { id: string; legacyId: number | null }) => String(e.legacyId ?? e.id);
  const th = (d: Date | string) => new Date(typeof d === "string" ? `${d}T00:00:00Z` : d).toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const out: WarningSuggestion[] = [];
  const add = (e: (typeof emps)[number], key: string, type: WarningSuggestion["type"], reason: string, details: string) => {
    if (!skip.has(key)) out.push({ key, employeeId: e.id, employeeName: e.fullName, code: e.code, type, reason, details });
  };
  const monthTh = new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("th-TH", { month: "long", year: "numeric", timeZone: "UTC" });
  for (const l of lates) {
    const e = byId.get(l.employeeId);
    const n = l._count._all;
    if (e && n >= LATE_LIMIT)
      add(e, `${ref(e)}|LATE|${ym}`, "มาสาย/ขาดงานบ่อย", `มาสาย ${n} ครั้งในเดือนนี้ (หลัง 08:15 น.)`,
        `ลงเวลาเข้างานล่าช้าเกิน 15 นาที จำนวน ${n} ครั้ง ในเดือน${monthTh} ซึ่งขัดต่อข้อบังคับเกี่ยวกับการทำงาน (เวลาทำงาน จันทร์-เสาร์ 08:00-17:00 น. เข้างานได้ไม่เกิน 08:15 น. ออกงานได้ตั้งแต่ 16:45 น.)`);
  }
  const absentDays = new Map<string, Set<string>>();
  const cal = absences.length ? await dayOffCalendar(prisma, absences[0].fromDate, absences.reduce((a, x) => (x.toDate > a ? x.toDate : a), absences[0].toDate)) : null;
  for (const a of absences) {
    const e = byId.get(a.employeeId);
    if (!e || !cal) continue;
    add(e, `${ref(e)}|ABS|${a.legacyId ?? a.id}`, "บกพร่องต่อหน้าที่/ละทิ้งหน้าที่", `ขาดงาน ${Number(a.days)} วัน ตั้งแต่ ${th(a.fromDate)}`,
      `ขาดงานโดยไม่ได้รับอนุญาต ตั้งแต่วันที่ ${th(a.fromDate)} จำนวน ${Number(a.days)} วันทำงาน โดยไม่แจ้งเหตุอันสมควร`);
    const set = absentDays.get(e.id) ?? new Set<string>();
    for (let d = a.fromDate; d <= a.toDate; d = addDays(d, 1)) if (cal.isWorkday(d)) set.add(ymd(d));
    absentDays.set(e.id, set);
  }
  for (const [id, set] of absentDays) {
    if (set.size < 3 || !cal) continue;
    const ds = [...set].sort();
    let run = 0;
    let start = "";
    for (let d = dayOf(ds[0]); d <= dayOf(ds[ds.length - 1]); d = addDays(d, 1)) {
      if (!cal.isWorkday(d)) continue;
      if (set.has(ymd(d))) { if (!run) start = ymd(d); run++; } else run = 0;
      if (run === 3) {
        const e = byId.get(id)!;
        add(e, `${ref(e)}|119-5|${start}`, "บกพร่องต่อหน้าที่/ละทิ้งหน้าที่", "ขาดงานติดต่อกัน 3 วันทำงานขึ้นไป (เข้า ม.119(5) หากไม่มีเหตุอันสมควร)",
          `ละทิ้งหน้าที่เป็นเวลา 3 วันทำงานติดต่อกันตั้งแต่วันที่ ${th(start)} โดยไม่มีเหตุอันสมควร`);
        break;
      }
    }
  }
  return out;
}

/** Hide a suggestion without issuing a letter. */
export async function dismissSuggestion(actor: Actor, key: string) {
  assertCan(actor, "warning:write", "ซ่อนรายการแนะนำ");
  const row = await prisma.hrSetting.findUnique({ where: { key: "legacy.dismissedAlerts" } });
  const list = [...new Set([...((row?.value as string[] | null) ?? []), key])];
  await prisma.hrSetting.upsert({ where: { key: "legacy.dismissedAlerts" }, update: { value: list }, create: { key: "legacy.dismissedAlerts", value: list } });
  return { ok: true };
}
