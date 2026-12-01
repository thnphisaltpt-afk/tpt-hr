import type { HrDocument } from "@prisma/client";
import { z } from "zod";
import { inTransaction, prisma } from "@/lib/db";
import { assertCan, can, type Actor } from "@/lib/authz";
import { invalid, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { nextDocNo } from "@/lib/docnumber";
import { FORMS, FORM_ELSEWHERE, FORM_TAX_50TAWI, FORM_TIME_EXCEPTIONS, FORM_TIME_HOURS, renderForm, type FormEmployee, type FormExtras, type Snapshot } from "@/lib/hr-forms";
import { dayOf, ymd } from "@/lib/workday";
import { payroll } from "./payroll";

const ymdSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง");
const opt = (max: number) => z.string().trim().max(max).optional().default("");

export const hrFormSchema = z.object({
  form: z.number().int().min(0).max(FORMS.length - 1),
  employeeId: z.string().nullable().optional(),
  name: z.string().trim().min(1, "กรุณาระบุชื่อ-นามสกุล").max(120),
  pos: opt(120),
  dept: opt(120),
  pay: opt(20),
  hire: z.union([ymdSchema, z.literal("")]).optional().default(""),
  date: ymdSchema,
  extra: z.record(z.string(), z.string().max(2000)).default({}),
});

/** Which form a saved document is: the snapshot's index, or by title for anything without one. */
export function formOf(doc: Pick<HrDocument, "type" | "snapshot">) {
  const s = (doc.snapshot ?? {}) as unknown as Snapshot;
  const i = Number(s.dForm);
  if (Number.isInteger(i) && FORMS[i] && FORMS[i].title === doc.type) return FORMS[i];
  return FORMS.find((f) => f.title === doc.type) ?? (Number.isInteger(i) ? FORMS[i] : undefined);
}

export async function listHrDocuments(actor: Actor, q: { search?: string; form?: number; employeeId?: string } = {}) {
  assertCan(actor, "document:write", "ดูแบบฟอร์ม HR");
  const like = q.search?.trim() ? { contains: q.search.trim(), mode: "insensitive" as const } : undefined;
  return prisma.hrDocument.findMany({
    where: {
      ...(q.form !== undefined && FORMS[q.form] ? { type: FORMS[q.form].title } : {}),
      ...(q.employeeId ? { employeeId: q.employeeId } : {}),
      ...(like ? { OR: [{ docNo: like }, { personName: like }, { type: like }] } : {}),
    },
    orderBy: [{ date: "desc" }, { docNo: "desc" }],
    take: 500,
  });
}

/** One document, rendered from its snapshot with the employee's current file (as the old app re-opened them). */
export async function getHrDocument(actor: Actor, id: string) {
  assertCan(actor, "document:write", "ดูแบบฟอร์ม HR");
  const doc = await prisma.hrDocument.findUnique({ where: { id } });
  if (!doc) throw notFound("เอกสาร");
  const form = formOf(doc);
  if (!form) throw invalid("ไม่รู้จักแบบฟอร์มของเอกสารนี้");
  const s = (doc.snapshot ?? {}) as unknown as Snapshot;
  const [company, emp] = await Promise.all([
    prisma.companySetting.findUnique({ where: { id: 1 } }),
    doc.employeeId ? prisma.employee.findUnique({ where: { id: doc.employeeId } }) : null,
  ]);
  const sensitive = can(actor, "employee:read_sensitive");
  const e: FormEmployee | null = emp
    ? {
        payType: emp.payType, positionAllowance: Number(emp.positionAllowance), allowance: Number(emp.allowance), diligence: Number(emp.diligence),
        birthDate: sensitive && emp.birthDate ? ymd(emp.birthDate) : null, nationalId: sensitive ? emp.nationalId : null, address: sensitive ? emp.address : null,
      }
    : null;
  const x: FormExtras = {};
  const month = (s.dDate ?? ymd(doc.date)).slice(0, 7);
  if (emp && form.index === FORM_TAX_50TAWI) {
    const [row] = await payroll(month, 0, { employeeId: emp.id });
    if (row) x.pay = { gross: row.pay.gross, tax: row.pay.tax, sso: row.pay.sso };
  }
  if (emp && (form.index === FORM_TIME_HOURS || form.index === FORM_TIME_EXCEPTIONS)) {
    const first = dayOf(`${month}-01`);
    const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
    const [logs, ots] = await Promise.all([
      prisma.timeLog.findMany({ where: { employeeId: emp.id, workDate: { gte: first, lt: next } }, orderBy: [{ workDate: "asc" }, { time: "asc" }] }),
      prisma.otRequest.findMany({ where: { employeeId: emp.id, status: "APPROVED", workDate: { gte: first, lt: next } } }),
    ]);
    x.logs = logs.map((l) => ({ date: ymd(l.workDate), kind: l.kind, time: l.time, status: l.status, reason: l.reason }));
    x.otHours = ots.reduce<Record<string, number>>((a, o) => { const d = ymd(o.workDate); a[d] = (a[d] ?? 0) + Number(o.hours); return a; }, {});
    x.employeeLabel = { code: emp.code, name: emp.fullName, pos: emp.position ?? "" };
  }
  return { doc, form, company: company?.name ?? "บริษัท", rendered: renderForm(form, s, company?.name ?? "บริษัท", e, x), snapshot: s };
}

export async function createHrDocument(actor: Actor, input: z.input<typeof hrFormSchema>) {
  assertCan(actor, "document:write", "ออกแบบฟอร์ม HR");
  const d = hrFormSchema.parse(input);
  const form = FORMS[d.form];
  if (FORM_ELSEWHERE[d.form]) throw invalid(FORM_ELSEWHERE[d.form].note);
  if ((d.form === FORM_TIME_HOURS || d.form === FORM_TIME_EXCEPTIONS || d.form === FORM_TAX_50TAWI) && !d.employeeId) throw invalid("แบบฟอร์มนี้ดึงข้อมูลจากระบบ กรุณาเลือกพนักงาน");
  const keys = new Set(form.fields.map((f) => f.key));
  // The same keys the old app saved, so old and new documents re-open through one path.
  const snapshot: Snapshot = { dForm: String(d.form), dName: d.name, dPos: d.pos, dDept: d.dept, dPay: d.pay, dHire: d.hire, dDate: d.date };
  for (const [k, v] of Object.entries(d.extra)) if (keys.has(k)) snapshot[`x_${k}`] = v.trim();
  return inTransaction(async (tx) => {
    if (d.employeeId && !(await tx.employee.findUnique({ where: { id: d.employeeId }, select: { id: true } }))) throw notFound("พนักงาน");
    const row = await tx.hrDocument.create({
      data: { docNo: await nextDocNo(tx, "HR", dayOf(d.date)), type: form.title, employeeId: d.employeeId ?? null, personName: d.name, date: dayOf(d.date), snapshot: snapshot as object, createdById: actor.id },
    });
    await writeAudit(tx, actor, { action: "CREATE", module: "hr_document", refId: row.id, refDocNo: row.docNo, newValue: { form: form.title, name: d.name } });
    return { id: row.id, docNo: row.docNo };
  });
}

export async function deleteHrDocument(actor: Actor, id: string) {
  assertCan(actor, "document:write", "ลบแบบฟอร์ม HR");
  return inTransaction(async (tx) => {
    const d = await tx.hrDocument.findUnique({ where: { id } });
    if (!d) throw notFound("เอกสาร");
    await tx.hrDocument.delete({ where: { id } });
    await writeAudit(tx, actor, { action: "DELETE", module: "hr_document", refId: id, refDocNo: d.docNo, oldValue: { type: d.type, name: d.personName, date: ymd(d.date) } });
    return { ok: true };
  });
}
