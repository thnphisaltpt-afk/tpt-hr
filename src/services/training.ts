import { Prisma } from "@prisma/client";
import { z } from "zod";
import { inTransaction, prisma } from "@/lib/db";
import { assertCan, can, type Actor } from "@/lib/authz";
import { invalid, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { bangkokNow } from "@/lib/clock";
import { TRAINING_KINDS, TRAINING_SOON_DAYS, certStatus, supersededIds, type CertStatus } from "@/lib/training";
import { addDays, dayOf, todayDate, ymd } from "@/lib/workday";

const ymdSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง");
const optDate = z.preprocess((v) => (v === "" ? null : v), ymdSchema.nullable().optional());
const opt = (max: number) => z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(max).nullable().optional());
const optNum = (max: number) => z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().min(0).max(max).nullable().optional());

const fields = {
  course: z.string().trim().min(1, "กรุณาระบุชื่อหลักสูตร").max(200),
  kind: z.enum(TRAINING_KINDS).nullable().optional(),
  provider: opt(200),
  date: ymdSchema,
  toDate: optDate,
  hours: optNum(1000),
  cost: optNum(10_000_000),
  certificateNo: opt(80),
  expiryDate: optDate,
  note: opt(300),
};
const check = (d: { date: string; toDate?: string | null; expiryDate?: string | null }) => {
  if (d.toDate && d.toDate < d.date) throw invalid("วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม");
  if (d.expiryDate && d.expiryDate < d.date) throw invalid("วันหมดอายุใบเซอร์ต้องหลังวันที่อบรม");
};
/** One course, several people at once (old addTrn): one record each. */
export const trainingCreateSchema = z.object({ employeeIds: z.array(z.string()).min(1, "กรุณาเลือกผู้เข้าอบรมอย่างน้อย 1 คน").max(500), ...fields });
export const trainingUpdateSchema = z.object(fields);

const toData = (d: z.infer<typeof trainingUpdateSchema>) => ({
  course: d.course,
  kind: d.kind ?? null,
  provider: d.provider ?? null,
  date: dayOf(d.date),
  toDate: d.toDate ? dayOf(d.toDate) : null,
  hours: d.hours != null ? new Prisma.Decimal(d.hours) : null,
  cost: d.cost != null ? new Prisma.Decimal(d.cost) : null,
  certificateNo: d.certificateNo ?? null,
  expiryDate: d.expiryDate ? dayOf(d.expiryDate) : null,
  note: d.note ?? null,
});

export interface TrainingRow {
  id: string; employeeId: string; employeeName: string; employeeCode: string; course: string; kind: string | null; provider: string | null;
  date: string; toDate: string | null; hours: number | null; cost: number | null; certificateNo: string | null; expiryDate: string | null;
  certificateId: string | null; note: string | null; status: CertStatus; superseded: boolean;
}

/** Records with their certificate status; an employee without training:read sees only their own. */
export async function listTraining(actor: Actor, q: { employeeId?: string; status?: CertStatus; course?: string } = {}, now?: Date): Promise<TrainingRow[]> {
  const own = can(actor, "training:read") ? null : await prisma.employee.findUnique({ where: { userId: actor.id }, select: { id: true } });
  if (!own) assertCan(actor, "training:read", "ดูประวัติอบรม");
  const rows = await prisma.trainingRecord.findMany({
    where: { ...(own ? { employeeId: own.id } : q.employeeId ? { employeeId: q.employeeId } : {}), ...(q.course ? { course: q.course } : {}) },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    include: { employee: { select: { code: true, fullName: true } } },
  });
  const today = bangkokNow(now).date;
  const old = supersededIds(rows);
  return rows
    .map((r) => ({
      id: r.id, employeeId: r.employeeId, employeeName: r.employee.fullName, employeeCode: r.employee.code, course: r.course, kind: r.kind, provider: r.provider,
      date: ymd(r.date), toDate: r.toDate ? ymd(r.toDate) : null, hours: r.hours == null ? null : Number(r.hours), cost: r.cost == null ? null : Number(r.cost),
      certificateNo: r.certificateNo, expiryDate: r.expiryDate ? ymd(r.expiryDate) : null, certificateId: r.certificateId, note: r.note,
      status: certStatus(r.expiryDate ? ymd(r.expiryDate) : null, today), superseded: old.has(r.id),
    }))
    .filter((r) => !q.status || (r.status === q.status && !r.superseded));
}

export async function createTraining(actor: Actor, input: z.input<typeof trainingCreateSchema>) {
  assertCan(actor, "training:write", "บันทึกการอบรม");
  const d = trainingCreateSchema.parse(input);
  check(d);
  return inTransaction(async (tx) => {
    const emps = await tx.employee.findMany({ where: { id: { in: d.employeeIds } }, select: { id: true, code: true } });
    if (emps.length !== new Set(d.employeeIds).size) throw notFound("พนักงานบางคน");
    const ids: string[] = [];
    for (const e of emps) {
      const r = await tx.trainingRecord.create({ data: { ...toData(d), employeeId: e.id, createdById: actor.id } });
      ids.push(r.id);
    }
    await writeAudit(tx, actor, { action: "CREATE", module: "training", refId: ids[0], refDocNo: d.course, newValue: { course: d.course, date: d.date, people: emps.map((e) => e.code) } });
    return { ids };
  });
}

export async function updateTraining(actor: Actor, id: string, input: z.input<typeof trainingUpdateSchema>) {
  assertCan(actor, "training:write", "แก้ไขการอบรม");
  const d = trainingUpdateSchema.parse(input);
  check(d);
  return inTransaction(async (tx) => {
    const before = await tx.trainingRecord.findUnique({ where: { id } });
    if (!before) throw notFound("รายการอบรม");
    await tx.trainingRecord.update({ where: { id }, data: toData(d) });
    await writeAudit(tx, actor, { action: "UPDATE", module: "training", refId: id, refDocNo: d.course, oldValue: { course: before.course, date: ymd(before.date), expiry: before.expiryDate ? ymd(before.expiryDate) : null }, newValue: { course: d.course, date: d.date, expiry: d.expiryDate ?? null } });
    return { ok: true };
  });
}

export async function deleteTraining(actor: Actor, id: string) {
  assertCan(actor, "training:write", "ลบการอบรม");
  return inTransaction(async (tx) => {
    const r = await tx.trainingRecord.findUnique({ where: { id }, include: { employee: { select: { code: true } } } });
    if (!r) throw notFound("รายการอบรม");
    await tx.trainingRecord.delete({ where: { id } });
    await writeAudit(tx, actor, { action: "DELETE", module: "training", refId: id, refDocNo: r.course, oldValue: { employee: r.employee.code, course: r.course, date: ymd(r.date) } });
    return { ok: true };
  });
}

/** Certificates of current staff that are expired or expire within 60 days, renewed ones left out (for alerts). */
export async function certificatesNeedingAttention(now?: Date) {
  const today = todayDate(now);
  const rows = await prisma.trainingRecord.findMany({ where: { employee: { status: "ACTIVE" } }, select: { id: true, employeeId: true, course: true, date: true, expiryDate: true, employee: { select: { code: true, fullName: true } } } });
  const old = supersededIds(rows);
  const soon = addDays(today, TRAINING_SOON_DAYS);
  return rows.filter((r) => r.expiryDate && r.expiryDate <= soon && !old.has(r.id)).map((r) => ({ ...r, expired: r.expiryDate! < today }));
}
