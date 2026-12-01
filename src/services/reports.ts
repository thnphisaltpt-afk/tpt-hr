import { prisma } from "@/lib/db";
import { assertCan, can, type Actor } from "@/lib/authz";
import { invalid } from "@/lib/errors";
import { bangkokNow } from "@/lib/clock";
import { LEAVE_TYPES, paidCap } from "@/lib/ot";
import { certStatus, CERT_STATUS, supersededIds, TRAINING_SOON_DAYS } from "@/lib/training";
import type { Permission } from "@/lib/permissions";
import { dayOf, ymd } from "@/lib/workday";
import { monthGrid } from "./attendance";
import { payroll } from "./payroll";
import { otFigures } from "./requests";

/**
 * Reports (P8). Each one returns the same shape — columns, rows, a totals row — so the screen, the CSV for Excel and
 * the A4 printout are drawn from one set of figures.
 */
export type Cell = string | number | null;
export interface ReportColumn { header: string; align?: "right"; money?: boolean }
export interface Report { title: string; subtitle: string; columns: ReportColumn[]; rows: Cell[][]; totals?: Cell[]; note?: string }
export type ReportPeriod = "month" | "year" | "none";
export interface ReportDef { key: string; title: string; description: string; period: ReportPeriod; permission: Permission; icon: string }

export const REPORTS: ReportDef[] = [
  { key: "attendance", title: "สรุปการมาทำงานรายเดือน", description: "วันมาทำงาน มาสาย ลา ขาด และชั่วโมง OT ที่อนุมัติ ของทุกคนในเดือน", period: "month", permission: "time:read_all", icon: "grid" },
  { key: "leave", title: "สรุปการลารายปี", description: "วันลาที่อนุมัติแยกประเภท เทียบสิทธิ์ที่ได้รับค่าจ้างตามกฎหมาย", period: "year", permission: "leave:read_all", icon: "leave" },
  { key: "ot", title: "สรุป OT รายเดือน", description: "ชั่วโมง แรง และเงิน OT ที่อนุมัติ แยกวันปกติ/วันหยุด", period: "month", permission: "ot:read_all", icon: "timer" },
  { key: "payroll", title: "สรุปเงินเดือนตามแผนก", description: "จำนวนคน รายได้ ประกันสังคม ภาษี และยอดจ่ายสุทธิ รวมรายแผนก", period: "month", permission: "payroll:read", icon: "wallet" },
  { key: "expiry", title: "วันหมดอายุใบเซอร์", description: `ใบเซอร์ที่หมดอายุแล้วและจะหมดใน ${TRAINING_SOON_DAYS} วัน เรียงจากใกล้หมดก่อน`, period: "none", permission: "training:read", icon: "award" },
  { key: "headcount", title: "อัตรากำลังคน", description: "พนักงานปัจจุบันแยกแผนก ไซต์ และประเภทค่าจ้าง พร้อมเข้าใหม่/ลาออกในปี", period: "year", permission: "employee:read", icon: "users" },
];
export const reportDef = (key: string) => REPORTS.find((r) => r.key === key);
export const visibleReports = (actor: Actor) => (can(actor, "report:read") ? REPORTS.filter((r) => can(actor, r.permission)) : []);

const r2 = (n: number) => Math.round(n * 100) / 100;
const monthTh = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("th-TH", { month: "long", year: "numeric", timeZone: "UTC" });
const sum = (rows: Cell[][], i: number) => r2(rows.reduce((a, r) => a + (Number(r[i]) || 0), 0));

export async function runReport(actor: Actor, key: string, p: { month?: string; year?: number; now?: Date }): Promise<Report> {
  const def = reportDef(key);
  if (!def) throw invalid("ไม่พบรายงาน");
  assertCan(actor, "report:read", "ดูรายงาน");
  assertCan(actor, def.permission, def.title);
  const today = bangkokNow(p.now).date;
  const month = p.month && /^\d{4}-\d{2}$/.test(p.month) ? p.month : today.slice(0, 7);
  const year = p.year && p.year > 2000 && p.year < 2200 ? p.year : Number(today.slice(0, 4));
  const first = dayOf(`${month}-01`);
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));

  switch (key) {
    case "attendance": {
      const [grid, ots] = await Promise.all([
        monthGrid(actor, month, { now: p.now }),
        prisma.otRequest.groupBy({ by: ["employeeId"], where: { status: "APPROVED", workDate: { gte: first, lt: next } }, _sum: { hours: true } }),
      ]);
      const otBy = new Map(ots.map((o) => [o.employeeId, Number(o._sum.hours ?? 0)]));
      const rows: Cell[][] = grid.rows.map((r) => [r.employee.code, r.employee.fullName, r.employee.department ?? "-", r.totals.worked, r.totals.late, r.totals.leave, r.totals.absent, r2(otBy.get(r.employee.id) ?? 0)]);
      return {
        title: def.title, subtitle: monthTh(month),
        columns: [{ header: "รหัส" }, { header: "ชื่อ-นามสกุล" }, { header: "แผนก" }, { header: "มาทำงาน (วัน)", align: "right" }, { header: "มาสาย (ครั้ง)", align: "right" }, { header: "ลา (วัน)", align: "right" }, { header: "ขาด (วัน)", align: "right" }, { header: "OT (ชม.)", align: "right" }],
        rows, totals: ["", `รวม ${rows.length} คน`, "", sum(rows, 3), sum(rows, 4), sum(rows, 5), sum(rows, 6), sum(rows, 7)],
      };
    }
    case "leave": {
      const types = LEAVE_TYPES.filter((t) => t.type !== "วันพัก").map((t) => t.type);
      const [emps, recs] = await Promise.all([
        prisma.employee.findMany({ where: { OR: [{ status: "ACTIVE" }, { endDate: { gte: dayOf(`${year}-01-01`) } }] }, orderBy: { code: "asc" }, select: { id: true, code: true, fullName: true } }),
        prisma.leaveRecord.groupBy({ by: ["employeeId", "type"], where: { status: "APPROVED", fromDate: { gte: dayOf(`${year}-01-01`), lt: dayOf(`${year + 1}-01-01`) } }, _sum: { days: true } }),
      ]);
      const used = (id: string, t: string) => Number(recs.find((r) => r.employeeId === id && r.type === t)?._sum.days ?? 0);
      const shown = types.filter((t) => recs.some((r) => r.type === t) || ["ลาป่วย", "ลากิจ", "ลาพักร้อน", "ขาดงาน"].includes(t));
      const rows: Cell[][] = emps
        .map((e) => {
          const u = shown.map((t) => used(e.id, t));
          const over = shown.filter((t, i) => Number.isFinite(paidCap(t)) && paidCap(t) > 0 && u[i] > paidCap(t)).map((t) => `${t} เกิน ${r2(u[shown.indexOf(t)] - paidCap(t))} วัน`);
          return [e.code, e.fullName, ...u, r2(u.reduce((a, b) => a + b, 0)), over.join(", ") || "-"] as Cell[];
        })
        .filter((r) => Number(r[2 + shown.length]) > 0);
      return {
        title: def.title, subtitle: `ปี ${year + 543}`,
        columns: [{ header: "รหัส" }, { header: "ชื่อ-นามสกุล" }, ...shown.map((t) => ({ header: `${t}${Number.isFinite(paidCap(t)) && paidCap(t) > 0 ? ` (สิทธิ์ ${paidCap(t)})` : ""}`, align: "right" as const })), { header: "รวม (วัน)", align: "right" }, { header: "เกินสิทธิ์ (หักค่าจ้าง)" }],
        rows, totals: ["", `รวม ${rows.length} คน`, ...shown.map((_, i) => sum(rows, 2 + i)), sum(rows, 2 + shown.length), ""],
        note: "นับเฉพาะใบลาที่อนุมัติแล้ว วันลาที่เกินสิทธิ์ได้รับค่าจ้างจะไม่ได้ค่าจ้างในส่วนที่เกิน (ตามการคำนวณเงินเดือน)",
      };
    }
    case "ot": {
      const pay = can(actor, "payroll:read");
      const ots = await prisma.otRequest.findMany({ where: { status: "APPROVED", workDate: { gte: first, lt: next } }, include: { employee: { select: { id: true, code: true, fullName: true, payType: true, payRate: true } } }, orderBy: { workDate: "asc" } });
      const figs = await otFigures(ots, pay);
      const by = new Map<string, { code: string; name: string; n: number; hWork: number; hOff: number; units: number; amount: number }>();
      ots.forEach((o, i) => {
        const x = by.get(o.employeeId) ?? { code: o.employee.code, name: o.employee.fullName, n: 0, hWork: 0, hOff: 0, units: 0, amount: 0 };
        x.n++;
        if (figs[i].dayOff) x.hOff += Number(o.hours); else x.hWork += Number(o.hours);
        x.units += figs[i].units;
        x.amount += figs[i].amount ?? 0;
        by.set(o.employeeId, x);
      });
      const rows: Cell[][] = [...by.values()].sort((a, b) => a.code.localeCompare(b.code)).map((x) => [x.code, x.name, x.n, r2(x.hWork), r2(x.hOff), r2(x.units), ...(pay ? [r2(x.amount)] : [])]);
      return {
        title: def.title, subtitle: monthTh(month),
        columns: [{ header: "รหัส" }, { header: "ชื่อ-นามสกุล" }, { header: "จำนวนครั้ง", align: "right" }, { header: "ชม. วันปกติ", align: "right" }, { header: "ชม. วันหยุด", align: "right" }, { header: "แรง", align: "right" }, ...(pay ? [{ header: "เงิน OT (บาท)", align: "right" as const, money: true }] : [])],
        rows, totals: ["", `รวม ${rows.length} คน`, sum(rows, 2), sum(rows, 3), sum(rows, 4), sum(rows, 5), ...(pay ? [sum(rows, 6)] : [])],
      };
    }
    case "payroll": {
      const list = (await payroll(month, 0, { now: p.now })).filter((r) => r.pay.gross > 0 || r.pay.days > 0);
      const by = new Map<string, number[]>();
      for (const r of list) {
        const k = r.employee.department ?? "ไม่ระบุแผนก";
        const a = by.get(k) ?? [0, 0, 0, 0, 0, 0, 0, 0];
        const v = [1, r.pay.base, r.pay.otAmt, r.pay.allow + r.pay.dil, r.pay.gross, r.pay.sso, r.pay.tax + r.pay.fund + r.pay.advDed + r.pay.oth, r.pay.net];
        by.set(k, a.map((x, i) => x + v[i]));
      }
      const rows: Cell[][] = [...by.entries()].sort((a, b) => a[0].localeCompare(b[0], "th")).map(([d, a]) => [d, ...a.map(r2)]);
      return {
        title: def.title, subtitle: `${monthTh(month)} (ทั้งเดือน)`,
        columns: [{ header: "แผนก" }, { header: "จำนวนคน", align: "right" }, { header: "ค่าแรง/เงินเดือน", align: "right", money: true }, { header: "OT", align: "right", money: true }, { header: "เบี้ยเลี้ยง/ค่าตำแหน่ง/เบี้ยขยัน", align: "right", money: true }, { header: "รวมรายได้", align: "right", money: true }, { header: "ประกันสังคม", align: "right", money: true }, { header: "ภาษี กองทุน เงินเบิก หักอื่น", align: "right", money: true }, { header: "สุทธิ", align: "right", money: true }],
        rows, totals: ["รวมทั้งบริษัท", ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => sum(rows, i))],
        note: "ตัวเลขเดียวกับหน้าเงินเดือน (รวมตัวเลขที่แก้ด้วยมือ) นายจ้างนำส่งประกันสังคมเพิ่มเท่ากับส่วนของลูกจ้าง",
      };
    }
    case "expiry": {
      const recs = await prisma.trainingRecord.findMany({ where: { employee: { status: "ACTIVE" } }, include: { employee: { select: { code: true, fullName: true, department: { select: { name: true } } } } } });
      const old = supersededIds(recs);
      const rows: Cell[][] = recs
        .filter((r) => r.expiryDate && !old.has(r.id))
        .map((r) => ({ r, exp: ymd(r.expiryDate!) }))
        .filter(({ exp }) => certStatus(exp, today) === "expired" || certStatus(exp, today) === "soon")
        .sort((a, b) => a.exp.localeCompare(b.exp))
        .map(({ r, exp }) => {
          const days = Math.round((Date.parse(exp) - Date.parse(today)) / 864e5);
          return [r.employee.code, r.employee.fullName, r.employee.department?.name ?? "-", r.course, r.certificateNo ?? "-", exp, CERT_STATUS[certStatus(exp, today)].label, days < 0 ? `เลยมา ${-days} วัน` : `อีก ${days} วัน`];
        });
      return {
        title: def.title, subtitle: `ณ ${new Date(`${today}T00:00:00Z`).toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`,
        columns: [{ header: "รหัส" }, { header: "ชื่อ-นามสกุล" }, { header: "แผนก" }, { header: "หลักสูตร" }, { header: "เลขที่" }, { header: "หมดอายุ" }, { header: "สถานะ" }, { header: "เหลือ" }],
        rows, note: "ใบที่ต่ออายุหลักสูตรเดียวกันแล้วไม่แสดง",
      };
    }
    case "headcount": {
      const ys = dayOf(`${year}-01-01`), ye = dayOf(`${year + 1}-01-01`);
      const [emps, hired, left] = await Promise.all([
        prisma.employee.findMany({ where: { status: "ACTIVE" }, include: { department: { select: { name: true } }, site: { select: { name: true } } } }),
        prisma.employee.groupBy({ by: ["departmentId"], where: { hireDate: { gte: ys, lt: ye } }, _count: { _all: true } }),
        prisma.employee.groupBy({ by: ["departmentId"], where: { status: "RESIGNED", endDate: { gte: ys, lt: ye } }, _count: { _all: true } }),
      ]);
      const depts = await prisma.department.findMany({ select: { id: true, name: true } });
      const nameOf = (id: string | null) => depts.find((d) => d.id === id)?.name ?? "ไม่ระบุแผนก";
      const keys = [...new Set([...emps.map((e) => e.department?.name ?? "ไม่ระบุแผนก"), ...hired.map((h) => nameOf(h.departmentId)), ...left.map((h) => nameOf(h.departmentId))])].sort((a, b) => a.localeCompare(b, "th"));
      const rows: Cell[][] = keys.map((k) => {
        const es = emps.filter((e) => (e.department?.name ?? "ไม่ระบุแผนก") === k);
        const sites = [...new Set(es.map((e) => e.site?.name).filter(Boolean))].join(", ") || "-";
        return [k, es.length, es.filter((e) => e.payType === "MONTHLY").length, es.filter((e) => e.payType === "DAILY").length, hired.filter((h) => nameOf(h.departmentId) === k).reduce((a, h) => a + h._count._all, 0), left.filter((h) => nameOf(h.departmentId) === k).reduce((a, h) => a + h._count._all, 0), sites];
      });
      return {
        title: def.title, subtitle: `พนักงานปัจจุบัน · เข้า/ออกในปี ${year + 543}`,
        columns: [{ header: "แผนก" }, { header: "พนักงานปัจจุบัน", align: "right" }, { header: "รายเดือน", align: "right" }, { header: "รายวัน", align: "right" }, { header: "เข้าใหม่ในปี", align: "right" }, { header: "ลาออกในปี", align: "right" }, { header: "ไซต์งาน" }],
        rows, totals: ["รวม", sum(rows, 1), sum(rows, 2), sum(rows, 3), sum(rows, 4), sum(rows, 5), ""],
      };
    }
  }
  throw invalid("ไม่พบรายงาน");
}
