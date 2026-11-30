import { z } from "zod";
import { inTransaction, prisma } from "@/lib/db";
import { assertCan, type Actor } from "@/lib/authz";
import { invalid, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";

/** The three charts of the old app (OCN). */
export const CHARTS = { MANAGEMENT: "ผังบริหาร", WORK: "ผังการทำงาน", INTERN: "ผังนักศึกษาฝึกงาน" } as const;
export type Chart = keyof typeof CHARTS;
export const isChart = (c: string): c is Chart => c in CHARTS;

export interface OrgNodeView {
  id: string;
  parentId: string | null;
  title: string;
  /** The employee's name when linked, else the typed name. */
  name: string | null;
  employeeId: string | null;
  employeeCode: string | null;
  personName: string | null;
  phone: string | null;
  email: string | null;
  note: string | null;
  /** The chart's own photo, else the employee's. */
  photoId: string | null;
  ownPhotoId: string | null;
}

export async function orgChart(actor: Actor, chart: Chart): Promise<OrgNodeView[]> {
  assertCan(actor, "org:read", "ดูผังองค์กร");
  const rows = await prisma.orgNode.findMany({ where: { chart }, orderBy: [{ sortOrder: "asc" }, { title: "asc" }] });
  const emps = await prisma.employee.findMany({ where: { id: { in: rows.flatMap((r) => (r.employeeId ? [r.employeeId] : [])) } }, select: { id: true, code: true, fullName: true, photoId: true, status: true } });
  const byId = new Map(emps.map((e) => [e.id, e]));
  const ids = new Set(rows.map((r) => r.id));
  return rows.map((r) => {
    const e = r.employeeId ? byId.get(r.employeeId) : undefined;
    return {
      id: r.id,
      // A parent in another chart or missing shows the box at the top (old orgHTML did the same).
      parentId: r.parentId && ids.has(r.parentId) ? r.parentId : null,
      title: r.title,
      name: e && e.status === "ACTIVE" ? e.fullName : r.personName,
      employeeId: r.employeeId,
      employeeCode: e?.code ?? null,
      personName: r.personName,
      phone: r.phone,
      email: r.email,
      note: r.note,
      photoId: r.photoId ?? e?.photoId ?? null,
      ownPhotoId: r.photoId,
    };
  });
}

const opt = (max: number) => z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(max).nullable().optional());
export const orgNodeSchema = z.object({
  chart: z.enum(["MANAGEMENT", "WORK", "INTERN"]),
  title: z.string().trim().min(1, "กรุณาระบุตำแหน่ง / หน่วยงาน").max(120),
  employeeId: opt(40),
  personName: opt(120),
  parentId: opt(40),
  phone: opt(60),
  email: opt(120),
  note: opt(300),
});

/** Every box under `id` (and itself), so a box is never moved under its own subordinates. */
async function descendants(chart: string, id: string) {
  const all = await prisma.orgNode.findMany({ where: { chart }, select: { id: true, parentId: true } });
  const out = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const n of all) if (n.parentId && out.has(n.parentId) && !out.has(n.id)) { out.add(n.id); grew = true; }
  }
  return out;
}

export async function saveOrgNode(actor: Actor, id: string | null, input: z.input<typeof orgNodeSchema>) {
  assertCan(actor, "org:write", "แก้ไขผังองค์กร");
  const d = orgNodeSchema.parse(input);
  if (d.parentId) {
    const p = await prisma.orgNode.findUnique({ where: { id: d.parentId } });
    if (!p || p.chart !== d.chart) throw invalid("ตำแหน่งที่ขึ้นตรงต่อไม่อยู่ในผังนี้");
    if (id && (await descendants(d.chart, id)).has(d.parentId)) throw invalid("ให้ขึ้นตรงต่อตัวเอง หรือตำแหน่งที่อยู่ใต้บังคับบัญชาของตัวเองไม่ได้");
  }
  const data = {
    chart: d.chart,
    title: d.title,
    employeeId: d.employeeId ?? null,
    personName: d.employeeId ? null : (d.personName ?? null),
    parentId: d.parentId ?? null,
    phone: d.phone ?? null,
    email: d.email ?? null,
    note: d.note ?? null,
  };
  return inTransaction(async (tx) => {
    if (id) {
      const before = await tx.orgNode.findUnique({ where: { id } });
      if (!before) throw notFound("ตำแหน่งในผัง");
      await tx.orgNode.update({ where: { id }, data });
      await writeAudit(tx, actor, { action: "UPDATE", module: "org", refId: id, refDocNo: d.title, oldValue: { title: before.title, parentId: before.parentId, employeeId: before.employeeId, personName: before.personName }, newValue: { title: d.title, parentId: data.parentId, employeeId: data.employeeId, personName: data.personName } });
      return { id };
    }
    const last = await tx.orgNode.aggregate({ where: { chart: d.chart }, _max: { sortOrder: true } });
    const row = await tx.orgNode.create({ data: { ...data, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
    await writeAudit(tx, actor, { action: "CREATE", module: "org", refId: row.id, refDocNo: d.title, newValue: { chart: CHARTS[d.chart], title: d.title } });
    return { id: row.id };
  });
}

/** Remove a box; the boxes under it move up to its own superior (old orgDel). With `withChildren`, the whole branch goes. */
export async function deleteOrgNode(actor: Actor, id: string, withChildren = false) {
  assertCan(actor, "org:write", "แก้ไขผังองค์กร");
  const n = await prisma.orgNode.findUnique({ where: { id } });
  if (!n) throw notFound("ตำแหน่งในผัง");
  const branch = withChildren ? await descendants(n.chart, id) : new Set([id]);
  return inTransaction(async (tx) => {
    if (!withChildren) await tx.orgNode.updateMany({ where: { parentId: id }, data: { parentId: n.parentId } });
    // Children first, so no row is left pointing at a deleted one.
    const order = [...branch].reverse();
    for (const x of order) await tx.orgNode.updateMany({ where: { parentId: x, id: { notIn: order } }, data: { parentId: n.parentId } });
    await tx.orgNode.updateMany({ where: { id: { in: order } }, data: { parentId: null } });
    await tx.orgNode.deleteMany({ where: { id: { in: order } } });
    await writeAudit(tx, actor, { action: "DELETE", module: "org", refId: id, refDocNo: n.title, oldValue: { chart: n.chart, title: n.title, removed: order.length } });
    return { removed: order.length };
  });
}

/** Build the work chart from departments and positions (old orgAuto); the management chart is untouched. */
export async function rebuildWorkChart(actor: Actor) {
  assertCan(actor, "org:write", "แก้ไขผังองค์กร");
  const [company, emps, existing] = await Promise.all([
    prisma.companySetting.findUnique({ where: { id: 1 } }),
    prisma.employee.findMany({ where: { status: "ACTIVE" }, orderBy: { code: "asc" }, include: { department: { select: { name: true } } } }),
    prisma.orgNode.findMany({ where: { chart: "WORK" }, select: { id: true } }),
  ]);
  const isHead = (p: string | null) => /ผู้จัดการ|หัวหน้า|ผู้อำนวยการ|manager|supervisor/i.test(p ?? "");
  return inTransaction(async (tx) => {
    await tx.orgNode.updateMany({ where: { chart: "WORK" }, data: { parentId: null } });
    await tx.orgNode.deleteMany({ where: { chart: "WORK" } });
    let order = 0;
    const root = await tx.orgNode.create({ data: { chart: "WORK", title: company?.name ?? "บริษัท", sortOrder: order++ } });
    const depts = [...new Set(emps.map((e) => e.department?.name ?? "ไม่ระบุแผนก"))];
    for (const d of depts) {
      const dn = await tx.orgNode.create({ data: { chart: "WORK", title: d, parentId: root.id, sortOrder: order++ } });
      const es = emps.filter((e) => (e.department?.name ?? "ไม่ระบุแผนก") === d);
      const head = es.find((e) => isHead(e.position));
      const hn = head ? await tx.orgNode.create({ data: { chart: "WORK", title: head.position ?? "หัวหน้า", employeeId: head.id, parentId: dn.id, sortOrder: order++ } }) : null;
      for (const e of es) if (e !== head) await tx.orgNode.create({ data: { chart: "WORK", title: e.position ?? "พนักงาน", employeeId: e.id, parentId: (hn ?? dn).id, sortOrder: order++ } });
    }
    await writeAudit(tx, actor, { action: "UPDATE", module: "org", refId: "WORK", note: `สร้างผังการทำงานใหม่จากแผนกและตำแหน่ง (แทนที่ ${existing.length} ตำแหน่งเดิม)` });
    return { created: order };
  });
}
