import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { inTransaction, prisma } from "@/lib/db";
import { assertCan, can, type Actor } from "@/lib/authz";
import { conflict, invalid, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { nextFreeCode } from "@/lib/docnumber";
import { dayOf } from "@/lib/workday";

/** A new QR key: 10 lowercase letters/digits, the same shape as the old app's keys. */
export const newQrKey = () => {
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  return [...randomBytes(10)].map((b) => abc[b % abc.length]).join("");
};

const optText = (max: number) => z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(max).nullable().optional());
const optDate = z.preprocess((v) => (v === "" ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง").nullable().optional());
const money = z.coerce.number().min(0, "ต้องไม่ติดลบ").max(10_000_000);

export const employeeSchema = z.object({
  code: optText(20),
  fullName: z.string().trim().min(1, "กรุณากรอกชื่อ-นามสกุล").max(120),
  nickname: optText(40),
  position: optText(80),
  positionAlt: optText(80),
  departmentId: optText(40),
  siteId: optText(40),
  payType: z.enum(["MONTHLY", "DAILY"]),
  payRate: money,
  allowance: money.default(0),
  positionAllowance: money.default(0),
  diligence: money.default(0),
  noSocialSecurity: z.boolean().default(false),
  nationalId: z.preprocess((v) => (v === "" ? null : typeof v === "string" ? v.replace(/[\s-]/g, "") : v), z.string().regex(/^\d{13}$/, "เลขบัตรประชาชนต้องเป็นตัวเลข 13 หลัก").nullable().optional()),
  birthDate: optDate,
  phone: optText(40),
  address: optText(500),
  hireDate: optDate,
});

/** Fields only employee:read_sensitive (or the employee themself) may see or change. */
const SENSITIVE = ["nationalId", "birthDate", "phone", "address"] as const;
const PAY = ["payRate", "allowance", "positionAllowance", "diligence"] as const;

function shape(e: Prisma.EmployeeGetPayload<{ include: { department: true; site: true; user: { select: { id: true; username: true } } } }>, actor: Actor) {
  const self = e.userId === actor.id;
  const sensitive = self || can(actor, "employee:read_sensitive");
  const pay = self || can(actor, "payroll:read") || can(actor, "employee:write");
  return {
    id: e.id,
    code: e.code,
    fullName: e.fullName,
    nickname: e.nickname,
    position: e.position,
    positionAlt: e.positionAlt,
    department: e.department ? { id: e.department.id, name: e.department.name } : null,
    site: e.site ? { id: e.site.id, name: e.site.name } : null,
    payType: e.payType,
    payRate: pay ? e.payRate.toString() : null,
    allowance: pay ? e.allowance.toString() : null,
    positionAllowance: pay ? e.positionAllowance.toString() : null,
    diligence: pay ? e.diligence.toString() : null,
    noSocialSecurity: e.noSocialSecurity,
    nationalId: sensitive ? e.nationalId : null,
    birthDate: sensitive ? e.birthDate : null,
    phone: sensitive ? e.phone : null,
    address: sensitive ? e.address : null,
    hireDate: e.hireDate,
    endDate: e.endDate,
    status: e.status,
    photoId: e.photoId,
    qrIssuedAt: e.qrIssuedAt,
    user: e.user,
    canSeeSensitive: sensitive,
    canSeePay: pay,
  };
}
export type EmployeeView = ReturnType<typeof shape>;

const include = { department: true, site: true, user: { select: { id: true, username: true } } } as const;

/** One employee as this user may see them (employee:read, or their own record). */
export async function getEmployee(actor: Actor, id: string) {
  const e = await prisma.employee.findUnique({ where: { id }, include });
  if (!e) throw notFound("พนักงาน");
  if (e.userId !== actor.id) assertCan(actor, "employee:read", "ดูข้อมูลพนักงาน");
  return shape(e, actor);
}

/** The badge text (with the secret key) — HR printing badges, or the employee viewing their own. */
export async function badgeOf(actor: Actor, id: string) {
  const e = await prisma.employee.findUnique({ where: { id }, select: { code: true, qrKey: true, userId: true } });
  if (!e) throw notFound("พนักงาน");
  if (e.userId !== actor.id) assertCan(actor, "employee:write", "ดูหรือพิมพ์ QR ของพนักงาน");
  return `HRQR|${e.code}|${e.qrKey}`;
}

export async function listEmployees(actor: Actor, q: { search?: string; departmentId?: string; siteId?: string; payType?: "MONTHLY" | "DAILY"; status?: "ACTIVE" | "RESIGNED" }) {
  assertCan(actor, "employee:read", "ดูรายชื่อพนักงาน");
  const like = q.search ? { contains: q.search.trim(), mode: "insensitive" as const } : undefined;
  const rows = await prisma.employee.findMany({
    where: {
      status: q.status ?? "ACTIVE",
      ...(q.departmentId ? { departmentId: q.departmentId } : {}),
      ...(q.siteId ? { siteId: q.siteId } : {}),
      ...(q.payType ? { payType: q.payType } : {}),
      ...(like ? { OR: [{ code: like }, { fullName: like }, { nickname: like }, { position: like }] } : {}),
    },
    orderBy: { code: "asc" },
    include,
  });
  return rows.map((e) => shape(e, actor));
}

function toData(d: z.infer<typeof employeeSchema>) {
  return {
    fullName: d.fullName,
    nickname: d.nickname ?? null,
    position: d.position ?? null,
    positionAlt: d.positionAlt ?? null,
    departmentId: d.departmentId ?? null,
    siteId: d.siteId ?? null,
    payType: d.payType,
    payRate: new Prisma.Decimal(d.payRate),
    allowance: new Prisma.Decimal(d.allowance),
    positionAllowance: new Prisma.Decimal(d.positionAllowance),
    diligence: new Prisma.Decimal(d.diligence),
    noSocialSecurity: d.noSocialSecurity,
    nationalId: d.nationalId ?? null,
    birthDate: d.birthDate ? dayOf(d.birthDate) : null,
    phone: d.phone ?? null,
    address: d.address ?? null,
    hireDate: d.hireDate ? dayOf(d.hireDate) : null,
  };
}

/** New employee: code typed or the next EMP number, and a fresh QR key. */
export async function createEmployee(actor: Actor, input: z.input<typeof employeeSchema>) {
  assertCan(actor, "employee:write", "เพิ่มพนักงาน");
  const d = employeeSchema.parse(input);
  return inTransaction(async (tx) => {
    const taken = async (code: string) => !!(await tx.employee.findUnique({ where: { code }, select: { id: true } }));
    const code = d.code ?? (await nextFreeCode(tx, "EMP", taken));
    if (d.code && (await taken(d.code))) throw conflict("CODE_TAKEN", `รหัส ${d.code} มีอยู่แล้ว`);
    const e = await tx.employee.create({ data: { ...toData(d), code, qrKey: newQrKey(), qrIssuedAt: new Date() } });
    await writeAudit(tx, actor, { action: "CREATE", module: "employee", refId: e.id, refDocNo: e.code, newValue: { code, fullName: e.fullName, payType: e.payType } });
    return e;
  });
}

/** Edit an employee. Changing ID card / address / phone needs employee:read_sensitive as well. */
export async function updateEmployee(actor: Actor, id: string, input: z.input<typeof employeeSchema>) {
  assertCan(actor, "employee:write", "แก้ไขแฟ้มพนักงาน");
  const d = employeeSchema.parse(input);
  return inTransaction(async (tx) => {
    const before = await tx.employee.findUnique({ where: { id } });
    if (!before) throw notFound("พนักงาน");
    const data: Record<string, unknown> = toData(d);
    if (!can(actor, "employee:read_sensitive")) for (const k of SENSITIVE) delete data[k];
    if (d.code && d.code !== before.code) {
      if (await tx.employee.findUnique({ where: { code: d.code } })) throw conflict("CODE_TAKEN", `รหัส ${d.code} มีอยู่แล้ว`);
      data.code = d.code;
    }
    const after = await tx.employee.update({ where: { id }, data });
    const changed = Object.keys(data).filter((k) => String((before as Record<string, unknown>)[k]) !== String((after as Record<string, unknown>)[k]));
    // Personal details are logged as "changed", never with their values.
    const val = (o: Record<string, unknown>, k: string) => ((SENSITIVE as readonly string[]).includes(k) ? "(ข้อมูลส่วนบุคคล)" : o[k]);
    if (changed.length)
      await writeAudit(tx, actor, {
        action: "UPDATE",
        module: "employee",
        refId: id,
        refDocNo: after.code,
        oldValue: Object.fromEntries(changed.map((k) => [k, val(before as Record<string, unknown>, k)])),
        newValue: Object.fromEntries(changed.map((k) => [k, val(after as Record<string, unknown>, k)])),
        note: changed.some((k) => (PAY as readonly string[]).includes(k)) ? "เปลี่ยนค่าจ้าง" : null,
      });
    return after;
  });
}

/** Lost badge: a new key; the old badge is refused by every scanner from now on. */
export async function reissueQr(actor: Actor, id: string) {
  assertCan(actor, "employee:write", "ออก QR ใหม่");
  return inTransaction(async (tx) => {
    const e = await tx.employee.findUnique({ where: { id } });
    if (!e) throw notFound("พนักงาน");
    await tx.employee.update({ where: { id }, data: { qrKey: newQrKey(), qrIssuedAt: new Date() } });
    await writeAudit(tx, actor, { action: "UPDATE", module: "employee", refId: id, refDocNo: e.code, note: "ออก QR ใหม่ บัตรเดิมใช้ไม่ได้แล้ว" });
    return { ok: true };
  });
}

export const resignSchema = z.object({ endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง"), note: optText(300) });

/** Leaving: the record and history stay; they drop off lists, scanning stops, and their account is closed. */
export async function resignEmployee(actor: Actor, id: string, input: z.input<typeof resignSchema>) {
  assertCan(actor, "employee:resign", "บันทึกพนักงานลาออก");
  const d = resignSchema.parse(input);
  return inTransaction(async (tx) => {
    const e = await tx.employee.findUnique({ where: { id } });
    if (!e) throw notFound("พนักงาน");
    if (e.status === "RESIGNED") throw invalid("พนักงานคนนี้ลาออกแล้ว");
    await tx.employee.update({ where: { id }, data: { status: "RESIGNED", endDate: dayOf(d.endDate) } });
    if (e.userId) await tx.user.update({ where: { id: e.userId }, data: { isActive: false } });
    await writeAudit(tx, actor, { action: "STATUS_CHANGE", module: "employee", refId: id, refDocNo: e.code, newValue: { status: "RESIGNED", endDate: d.endDate }, note: d.note ?? null });
    return { ok: true };
  });
}

/** Link a user account to an employee record (one each). */
export async function linkUser(actor: Actor, id: string, userId: string | null) {
  assertCan(actor, "user:manage", "ผูกบัญชีผู้ใช้");
  return inTransaction(async (tx) => {
    const e = await tx.employee.findUnique({ where: { id } });
    if (!e) throw notFound("พนักงาน");
    if (userId && (await tx.employee.findFirst({ where: { userId, id: { not: id } } }))) throw conflict("USER_LINKED", "บัญชีนี้ผูกกับพนักงานคนอื่นอยู่แล้ว");
    await tx.employee.update({ where: { id }, data: { userId } });
    await writeAudit(tx, actor, { action: "UPDATE", module: "employee", refId: id, refDocNo: e.code, newValue: { userId } });
    return { ok: true };
  });
}

