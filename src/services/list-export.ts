import type { Actor } from "@/lib/authz";
import { assertCan } from "@/lib/authz";
import type { Permission } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { fmtDay } from "@/lib/format";
import {
  EQUIPMENT_STATUS,
  LOAN_STATUS,
  MAINTENANCE_STATUS,
  PO_STATUS,
  REQUISITION_STATUS,
  STOCK_STATUS,
  URGENCY,
} from "@/lib/status-labels";
import { writeXlsx, type SheetSpec } from "@/lib/xlsx";
import { listEquipment } from "./equipment";
import { listLoans } from "./loan";
import { listMaintenance } from "./maintenance";
import { listMaterials } from "./material";
import { listPurchaseOrders } from "./purchasing";
import { listRequisitions } from "./requisition";

/**
 * Excel export of a list page (v1.33): exactly the rows the page shows with its current search and filters,
 * every page of them (up to MAX_ROWS). Same visibility rules as the page; every export is audit-logged by the route.
 */
const MAX_ROWS = 5000;
type Cell = string | number | null;
const lbl = (m: Record<string, { label: string }>, v: string) => m[v]?.label ?? v;
const num = (v: { toString(): string } | null | undefined) => (v == null ? null : Number(v.toString()));

async function all<T>(query: URLSearchParams, fetch: (q: URLSearchParams) => Promise<{ items: T[]; totalPages: number }>) {
  const out: T[] = [];
  for (let page = 1; out.length < MAX_ROWS; page++) {
    const q = new URLSearchParams(query);
    q.set("page", String(page));
    q.set("pageSize", "100");
    const r = await fetch(q);
    out.push(...r.items);
    if (page >= r.totalPages) break;
  }
  return out.slice(0, MAX_ROWS);
}

async function names(ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  const rows = list.length ? await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } }) : [];
  const m = new Map(rows.map((u) => [u.id, u.fullName]));
  return (id: string | null | undefined) => (id ? (m.get(id) ?? "") : "");
}

interface ListDef {
  title: string;
  permission: Permission;
  build(actor: Actor, q: URLSearchParams): Promise<{ head: string[]; widths: number[]; rows: Cell[][] }>;
}

export const LIST_EXPORTS: Record<string, ListDef> = {
  equipment: {
    title: "ทะเบียนอุปกรณ์",
    permission: "equipment:read",
    async build(_a, q) {
      const rows = await all(q, (x) => listEquipment(x, { byCategory: !q.get("categoryId") }));
      const loc = new Map((await prisma.location.findMany()).map((l) => [l.id, l.name]));
      const who = await names(rows.map((e) => e.custodianId));
      return {
        head: ["รหัสอุปกรณ์", "ชื่ออุปกรณ์", "ประเภท", "Serial No.", "ยี่ห้อ", "รุ่น", "สถานะ", "สถานที่จัดเก็บ", "ผู้รับผิดชอบ", "วันที่ขึ้นทะเบียน"],
        widths: [16, 34, 18, 16, 14, 16, 14, 20, 20, 14],
        rows: rows.map((e) => [
          e.code,
          e.name,
          e.category.name,
          e.serialNumber,
          e.brand,
          e.model,
          lbl(EQUIPMENT_STATUS, e.status),
          e.locationId ? (loc.get(e.locationId) ?? "") : "",
          who(e.custodianId),
          fmtDay(e.registeredAt),
        ]),
      };
    },
  },
  materials: {
    title: "วัสดุสิ้นเปลือง",
    permission: "material:read",
    async build(_a, q) {
      const rows = await all(q, (x) => listMaterials(x, { byCategory: !q.get("categoryId") }));
      const loc = new Map((await prisma.location.findMany()).map((l) => [l.id, l.name]));
      return {
        head: ["รหัสวัสดุ", "ชื่อวัสดุ", "ประเภท", "หน่วย", "คงเหลือ", "ขั้นต่ำ", "ราคา/หน่วย", "มูลค่าคงเหลือ", "จุดจัดเก็บ", "สถานะสต็อก"],
        widths: [16, 34, 18, 10, 12, 10, 12, 14, 20, 16],
        rows: rows.map((m) => [
          m.code,
          m.name,
          m.category.name,
          m.unit.name,
          num(m.quantityOnHand),
          num(m.minQuantity),
          num(m.unitPrice),
          num(m.stockValue),
          m.locationId ? (loc.get(m.locationId) ?? "") : "",
          m.reuseOfId ? "ของใช้ซ้ำ" : lbl(STOCK_STATUS, m.stockStatus),
        ]),
      };
    },
  },
  requisitions: {
    title: "ใบเบิก",
    permission: "requisition:create",
    async build(actor, q) {
      const rows = await all(q, (x) => listRequisitions(actor, x));
      const who = await names(rows.map((r) => r.requesterId));
      return {
        head: ["เลขที่", "วันที่ขอเบิก", "ผู้ขอเบิก", "วัตถุประสงค์", "งาน", "วัสดุ", "อุปกรณ์ที่ยืม", "สถานะ"],
        widths: [18, 14, 20, 34, 18, 40, 12, 16],
        rows: rows.map((r) => [
          r.docNo,
          fmtDay(r.requestedAt),
          who(r.requesterId),
          r.purpose,
          r.job ? `${r.job.docNo} ${r.job.name}` : "",
          r.items.map((i) => `${i.material.name} ×${Number(i.requestedQty)}`).join(", "),
          r.loan ? r.loan.items.length : null,
          lbl(REQUISITION_STATUS, r.status),
        ]),
      };
    },
  },
  "purchase-orders": {
    title: "ใบสั่งซื้อ",
    permission: "po:read",
    async build(_a, q) {
      const rows = await all(q, (x) => listPurchaseOrders(x));
      const who = await names(rows.map((p) => p.preparedById));
      return {
        head: ["เลขที่", "วันที่สั่งซื้อ", "ผู้จำหน่าย", "จำนวนรายการ", "ยอดรวม (บาท)", "รับแล้ว (บาท)", "ผู้จัดทำ", "สถานะ"],
        widths: [18, 14, 28, 12, 14, 14, 20, 16],
        rows: rows.map((p) => [
          p.docNo,
          fmtDay(p.orderDate),
          p.supplier.name,
          p.items.length,
          num(p.grandTotal),
          p.receipts.reduce((s, r) => s + Number(r.totalValue), 0),
          who(p.preparedById),
          lbl(PO_STATUS, p.status),
        ]),
      };
    },
  },
  maintenance: {
    title: "งานซ่อม",
    permission: "maintenance:create",
    async build(actor, q) {
      const rows = await all(q, (x) => listMaintenance(actor, x));
      const who = await names(rows.flatMap((o) => [o.reporterId, o.technicianId]));
      return {
        head: ["เลขที่", "วันที่แจ้ง", "อุปกรณ์/รถ", "ประเภทงาน", "อาการ", "ความเร่งด่วน", "ผู้แจ้ง", "ช่าง", "ค่าใช้จ่ายรวม", "สถานะ"],
        widths: [18, 14, 30, 16, 36, 12, 18, 18, 14, 16],
        rows: rows.map((o) => [
          o.docNo,
          fmtDay(o.reportedAt),
          o.equipment ? `${o.equipment.code} ${o.equipment.name}` : o.vehicle ? `รถ ${o.vehicle.plateNo}` : "",
          o.repairType,
          o.symptom,
          lbl(URGENCY, o.urgency),
          who(o.reporterId),
          who(o.technicianId),
          num(o.totalCost),
          lbl(MAINTENANCE_STATUS, o.status),
        ]),
      };
    },
  },
  loans: {
    title: "ยืมและคืนอุปกรณ์",
    permission: "loan:create",
    async build(actor, q) {
      const rows = await all(q, (x) => listLoans(actor, x));
      const who = await names(rows.map((l) => l.borrowerId));
      return {
        head: ["เลขที่", "ผู้ยืม", "วัตถุประสงค์", "อุปกรณ์", "วันที่ยืม", "กำหนดคืน", "สถานะ"],
        widths: [18, 20, 30, 44, 14, 14, 16],
        rows: rows.map((l) => [
          l.docNo,
          who(l.borrowerId),
          l.purpose,
          l.items.map((i) => `${i.equipment.code} ${i.equipment.name}`).join(", "),
          l.loanedAt ? fmtDay(l.loanedAt) : "",
          fmtDay(l.dueAt),
          l.displayStatus === "OVERDUE" ? "เกินกำหนดคืน" : lbl(LOAN_STATUS, l.displayStatus),
        ]),
      };
    },
  },
};

export async function exportList(actor: Actor, list: string, query: URLSearchParams) {
  const def = LIST_EXPORTS[list];
  assertCan(actor, def.permission);
  const { head, widths, rows } = await def.build(actor, query);
  const sheet: SheetSpec = { name: def.title, rows: [head, ...rows], widths, boldRows: [0] };
  return { title: def.title, count: rows.length, truncated: rows.length >= MAX_ROWS, file: writeXlsx([sheet]) };
}
