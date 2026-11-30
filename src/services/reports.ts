import { repairTarget, REPAIR_VEHICLE } from "@/lib/repair-target";
import { equipmentExpiryDate } from "@/lib/equipment-expiry";
import type {
  EquipmentStatus,
  LoanStatus,
  MaintenanceStatus,
  MaterialReturnStatus,
  Prisma,
  PurchaseOrderStatus,
  RequisitionStatus,
  StockTxType,
  StocktakeStatus,
  VehicleTripStatus,
} from "@prisma/client";
import { dateRange } from "@/lib/api";
import { prisma } from "@/lib/db";
import { D, sum } from "@/lib/decimal";
import type { Permission } from "@/lib/permissions";
import { dateOnly, tzParts } from "@/lib/time";
import {
  CONDITION,
  DEPRECIATION_STATUS,
  EQUIPMENT_STATUS,
  LOAN_STATUS,
  MAINTENANCE_STATUS,
  MATERIAL_CONDITION,
  MATERIAL_RETURN_STATUS,
  PO_STATUS,
  REQUISITION_STATUS,
  STOCK_STATUS,
  STOCK_TX_TYPE,
  STOCKTAKE_STATUS,
  VEHICLE_TRIP_STATUS,
  JOB_STATUS,
} from "@/lib/status-labels";
import { depreciationOverview } from "./vehicle-depreciation";
import { displayLoanStatus } from "./loan";
import { stockStatus } from "./stock";
import { jobCostRows } from "./job";
import {
  EXPENSE_TYPE_LABEL,
  monthlyExpenseReport,
  type ExpenseType,
} from "./expense";

/**
 * Report registry (SRS 13). Each report declares its filters, columns and query once; the screen,
 * the print page and the CSV export all use the same definition with the same filters (SRS 13.3).
 */
export type ColKind =
  "text" | "code" | "number" | "money" | "date" | "datetime";
export type CellValue = string | number | Date | null;

export interface ReportColumn {
  header: string;
  kind?: ColKind;
  /** Summed in the footer row. */
  total?: boolean;
  /**
   * On the A4 printout, print this value beneath the named column's value instead of in a column of its own, so
   * wide reports stay readable in portrait (e.g. the date under the document number). The screen and exports
   * keep every column. Never set on a total column.
   */
  under?: string;
}

export type FilterKey =
  | "date"
  | "month"
  | "q"
  | "status"
  | "equipmentCategory"
  | "materialCategory"
  | "location"
  | "supplier"
  | "department"
  | "kind"
  | "txType"
  | "expenseType"
  | "varianceOnly";

export interface ReportFilters {
  range?: { gte: Date; lt: Date };
  year?: number;
  month?: number;
  q?: string;
  status?: string;
  categoryId?: string;
  locationId?: string;
  supplierId?: string;
  departmentId?: string;
  kind?: string;
  txType?: string;
  expenseType?: string;
  varianceOnly?: boolean;
}

export interface ReportDef {
  key: string;
  title: string;
  description: string;
  permission: Permission;
  filters: FilterKey[];
  /** What the date filter applies to, shown next to the filter. */
  dateField?: string;
  statusOptions?: { value: string; label: string }[];
  columns: ReportColumn[];
  run(f: ReportFilters, limit: number): Promise<CellValue[][]>;
}

export const REPORT_ROW_LIMIT = 5000;

const num = (v: Prisma.Decimal | number | null | undefined) =>
  v == null ? null : Number(v.toString());
const opts = (map: Record<string, { label: string }>) =>
  Object.entries(map).map(([value, s]) => ({ value, label: s.label }));
const label = (
  map: Record<string, { label: string }>,
  v: string | null | undefined,
) => (v ? (map[v]?.label ?? v) : null);
const ci = (q: string) => ({ contains: q, mode: "insensitive" as const });

async function userNames(ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, fullName: true },
  });
  const m = new Map(users.map((u) => [u.id, u.fullName]));
  return (id: string | null | undefined) => (id ? (m.get(id) ?? null) : null);
}

async function lookup<T extends { id: string }>(
  rows: T[],
  f: (r: T) => string,
) {
  return new Map(rows.map((r) => [r.id, f(r)]));
}

export const REPORTS: ReportDef[] = [
  {
    key: "equipment-register",
    title: "รายงานทะเบียนอุปกรณ์",
    description: "รายการอุปกรณ์ทั้งหมดพร้อมข้อมูลการจัดซื้อ สถานที่ และผู้รับผิดชอบ",
    permission: "report:read",
    filters: [
      "date",
      "q",
      "status",
      "equipmentCategory",
      "location",
      "department",
    ],
    dateField: "วันที่ขึ้นทะเบียน",
    statusOptions: opts(EQUIPMENT_STATUS),
    columns: [
      { header: "รหัสอุปกรณ์", kind: "code" },
      { header: "ชื่ออุปกรณ์" },
      { header: "ประเภท", under: "ชื่ออุปกรณ์" },
      { header: "ยี่ห้อ / รุ่น" },
      { header: "Serial Number", under: "รหัสอุปกรณ์", kind: "code" },
      { header: "วันที่ขึ้นทะเบียน", kind: "date" },
      { header: "ราคาซื้อ", kind: "money", total: true },
      { header: "สถานที่จัดเก็บ" },
      { header: "ผู้รับผิดชอบ", under: "สถานที่จัดเก็บ" },
      { header: "สถานะ" },
      { header: "วันหมดอายุ (ครบ 3 เดือน)", under: "วันที่ขึ้นทะเบียน", kind: "date" },
    ],
    async run(f, limit) {
      const rows = await prisma.equipment.findMany({
        where: {
          ...(f.range ? { registeredAt: f.range } : {}),
          ...(f.status ? { status: f.status as EquipmentStatus } : {}),
          ...(f.categoryId ? { categoryId: f.categoryId } : {}),
          ...(f.locationId ? { locationId: f.locationId } : {}),
          ...(f.departmentId ? { departmentId: f.departmentId } : {}),
          ...(f.q
            ? {
                OR: [
                  { code: ci(f.q) },
                  { name: ci(f.q) },
                  { serialNumber: ci(f.q) },
                ],
              }
            : {}),
        },
        orderBy: { code: "asc" },
        take: limit,
        include: { category: true },
      });
      const loc = await lookup(
        await prisma.location.findMany(),
        (l) => `${l.code} · ${l.name}`,
      );
      const user = await userNames(rows.map((r) => r.custodianId));
      return rows.map((e) => [
        e.code,
        e.name,
        e.category.name,
        [e.brand, e.model].filter(Boolean).join(" / ") || null,
        e.serialNumber,
        e.registeredAt,
        num(e.purchasePrice),
        e.locationId ? (loc.get(e.locationId) ?? null) : null,
        user(e.custodianId),
        label(EQUIPMENT_STATUS, e.status),
        equipmentExpiryDate(e.registeredAt),
      ]);
    },
  },
  {
    key: "equipment-status",
    title: "รายงานสถานะอุปกรณ์",
    description:
      "จำนวนอุปกรณ์แยกตามประเภทและสถานะ (ไม่รวมที่เลิกใช้งาน เว้นแต่เลือกสถานะนั้น)",
    permission: "report:read",
    filters: ["status", "equipmentCategory", "location"],
    statusOptions: opts(EQUIPMENT_STATUS),
    columns: [
      { header: "ประเภทอุปกรณ์" },
      { header: "สถานะ" },
      { header: "จำนวน", kind: "number", total: true },
    ],
    async run(f) {
      const groups = await prisma.equipment.groupBy({
        by: ["categoryId", "status"],
        _count: true,
        where: {
          status: f.status ? (f.status as EquipmentStatus) : { not: "RETIRED" },
          ...(f.categoryId ? { categoryId: f.categoryId } : {}),
          ...(f.locationId ? { locationId: f.locationId } : {}),
        },
      });
      const cat = await lookup(
        await prisma.equipmentCategory.findMany(),
        (c) => c.name,
      );
      return groups
        .map(
          (g) =>
            [
              cat.get(g.categoryId) ?? "-",
              label(EQUIPMENT_STATUS, g.status),
              g._count,
            ] as CellValue[],
        )
        .sort(
          (a, b) =>
            String(a[0]).localeCompare(String(b[0])) ||
            String(a[1]).localeCompare(String(b[1])),
        );
    },
  },
  {
    key: "maintenance-history",
    title: "รายงานประวัติการซ่อม",
    description: "ใบแจ้งซ่อมพร้อมค่าใช้จ่ายแยกค่าแรง ค่าอะไหล่ และค่าใช้จ่ายอื่น",
    permission: "report:read",
    filters: ["date", "q", "status", "department"],
    dateField: "วันที่แจ้งซ่อม",
    statusOptions: opts(MAINTENANCE_STATUS),
    columns: [
      { header: "เลขที่ใบแจ้งซ่อม", kind: "code" },
      { header: "วันที่แจ้ง", under: "เลขที่ใบแจ้งซ่อม", kind: "datetime" },
      { header: "รหัสอุปกรณ์", under: "ชื่ออุปกรณ์", kind: "code" },
      { header: "ชื่ออุปกรณ์" },
      { header: "อาการเสีย" },
      { header: "ผู้แจ้ง" },
      { header: "ผู้รับผิดชอบ", under: "ผู้แจ้ง" },
      { header: "ค่าแรง", kind: "money", total: true },
      { header: "ค่าอะไหล่", kind: "money", total: true },
      { header: "ค่าใช้จ่ายอื่น", kind: "money", total: true },
      { header: "รวม", kind: "money", total: true },
      { header: "วันที่ซ่อมเสร็จ", under: "สถานะ", kind: "datetime" },
      { header: "สถานะ" },
    ],
    async run(f, limit) {
      const rows = await prisma.maintenanceOrder.findMany({
        where: {
          ...(f.range ? { reportedAt: f.range } : {}),
          ...(f.status ? { status: f.status as MaintenanceStatus } : {}),
          ...(f.departmentId ? { departmentId: f.departmentId } : {}),
          ...(f.q
            ? {
                OR: [
                  { docNo: ci(f.q) },
                  { symptom: ci(f.q) },
                  { equipment: { code: ci(f.q) } },
                  { equipment: { name: ci(f.q) } },
                  { vehicle: { plateNo: ci(f.q) } },
                ],
              }
            : {}),
        },
        orderBy: { reportedAt: "asc" },
        take: limit,
        include: {
          equipment: { select: { code: true, name: true } },
          vehicle: REPAIR_VEHICLE,
        },
      });
      const user = await userNames(
        rows.flatMap((r) => [r.reporterId, r.technicianId]),
      );
      return rows.map((m) => [
        m.docNo,
        m.reportedAt,
        repairTarget(m).code,
        repairTarget(m).name,
        m.symptom,
        user(m.reporterId),
        m.vendorName || user(m.technicianId),
        num(m.laborCost),
        num(m.partsCost),
        num(m.otherCost),
        num(m.totalCost),
        m.completedAt,
        label(MAINTENANCE_STATUS, m.status),
      ]);
    },
  },
  {
    key: "stock-on-hand",
    title: "รายงานวัสดุคงเหลือ",
    description:
      "ยอดคงเหลือ ณ ปัจจุบัน และมูลค่าโดยประมาณ (จำนวน × ราคาต่อหน่วยโดยประมาณ)",
    permission: "report:read",
    filters: ["q", "materialCategory", "location", "status"],
    statusOptions: opts(STOCK_STATUS),
    columns: [
      { header: "รหัสวัสดุ", kind: "code" },
      { header: "ชื่อวัสดุ" },
      { header: "ประเภท", under: "ชื่อวัสดุ" },
      { header: "หน่วย" },
      { header: "คงเหลือ", kind: "number" },
      { header: "ขั้นต่ำ", kind: "number" },
      { header: "ราคา/หน่วย", kind: "money" },
      { header: "มูลค่าคงเหลือ", kind: "money", total: true },
      { header: "จุดจัดเก็บ", under: "สถานะสต็อก" },
      { header: "สถานะสต็อก" },
    ],
    async run(f, limit) {
      return materialRows(f, limit, false);
    },
  },
  {
    key: "low-stock",
    title: "รายงานวัสดุต่ำกว่าขั้นต่ำ",
    description: "วัสดุที่คงเหลือถึงหรือต่ำกว่าจำนวนขั้นต่ำ พร้อมจำนวนที่ควรสั่งเพิ่มอย่างน้อย",
    permission: "report:read",
    filters: ["q", "materialCategory", "location"],
    columns: [
      { header: "รหัสวัสดุ", kind: "code" },
      { header: "ชื่อวัสดุ" },
      { header: "ประเภท", under: "ชื่อวัสดุ" },
      { header: "หน่วย" },
      { header: "คงเหลือ", kind: "number" },
      { header: "ขั้นต่ำ", kind: "number" },
      { header: "ราคา/หน่วย", kind: "money" },
      { header: "มูลค่าคงเหลือ", kind: "money", total: true },
      { header: "จุดจัดเก็บ", under: "สถานะสต็อก" },
      { header: "สถานะสต็อก" },
      { header: "ขาดจากขั้นต่ำ", kind: "number" },
    ],
    async run(f, limit) {
      return materialRows(f, limit, true);
    },
  },
  {
    key: "stock-movements",
    title: "รายงานการเคลื่อนไหวสต็อก",
    description: "ธุรกรรมรับเข้า จ่ายออก คืน และปรับยอด พร้อมยอดก่อนและหลังทำรายการ",
    permission: "report:read",
    filters: ["date", "q", "txType", "materialCategory"],
    dateField: "วันที่ทำรายการ",
    columns: [
      { header: "วันเวลา", kind: "datetime" },
      { header: "เลขที่ธุรกรรม", under: "วันเวลา", kind: "code" },
      { header: "รหัสวัสดุ", under: "ชื่อวัสดุ", kind: "code" },
      { header: "ชื่อวัสดุ" },
      { header: "ประเภท" },
      { header: "ก่อน", kind: "number" },
      { header: "เปลี่ยนแปลง", kind: "number" },
      { header: "หลัง", kind: "number" },
      { header: "เอกสารอ้างอิง", kind: "code" },
      { header: "ผู้ดำเนินการ", under: "ประเภท" },
      { header: "หมายเหตุ", under: "เอกสารอ้างอิง" },
    ],
    async run(f, limit) {
      const rows = await prisma.stockTransaction.findMany({
        where: {
          ...(f.range ? { occurredAt: f.range } : {}),
          ...(f.txType ? { type: f.txType as StockTxType } : {}),
          ...(f.categoryId ? { material: { categoryId: f.categoryId } } : {}),
          ...(f.q
            ? {
                OR: [
                  { txNo: ci(f.q) },
                  { refDocNo: ci(f.q) },
                  { material: { code: ci(f.q) } },
                  { material: { name: ci(f.q) } },
                ],
              }
            : {}),
        },
        orderBy: [{ occurredAt: "asc" }, { txNo: "asc" }],
        take: limit,
        include: { material: { select: { code: true, name: true } } },
      });
      const user = await userNames(rows.map((r) => r.performedById));
      return rows.map((t) => [
        t.occurredAt,
        t.txNo,
        t.material.code,
        t.material.name,
        label(STOCK_TX_TYPE, t.type),
        num(t.qtyBefore),
        num(t.qtyChange),
        num(t.qtyAfter),
        t.refDocNo,
        user(t.performedById),
        t.note,
      ]);
    },
  },
  {
    key: "requisitions",
    title: "รายงานการเบิกวัสดุ",
    description: "รายการวัสดุในใบเบิก: จำนวนที่ขอ อนุมัติ จ่ายจริง และรับคืน",
    permission: "report:read",
    filters: ["date", "q", "status", "department"],
    dateField: "วันที่ขอเบิก",
    statusOptions: opts(REQUISITION_STATUS),
    columns: [
      { header: "เลขที่ใบเบิก", kind: "code" },
      { header: "วันที่ขอเบิก", under: "เลขที่ใบเบิก", kind: "datetime" },
      { header: "ผู้ขอเบิก" },
      { header: "แผนก", under: "ผู้ขอเบิก" },
      { header: "วัตถุประสงค์" },
      { header: "รหัสวัสดุ", under: "ชื่อวัสดุ", kind: "code" },
      { header: "ชื่อวัสดุ" },
      { header: "ขอ", kind: "number" },
      { header: "อนุมัติ", kind: "number" },
      { header: "จ่ายจริง", kind: "number" },
      { header: "รับคืน", kind: "number" },
      { header: "สถานะ" },
    ],
    async run(f, limit) {
      const rows = await prisma.requisitionItem.findMany({
        where: {
          requisition: {
            ...(f.range ? { requestedAt: f.range } : {}),
            ...(f.status ? { status: f.status as RequisitionStatus } : {}),
            ...(f.departmentId ? { departmentId: f.departmentId } : {}),
          },
          ...(f.q
            ? {
                OR: [
                  { requisition: { docNo: ci(f.q) } },
                  { requisition: { purpose: ci(f.q) } },
                  { material: { code: ci(f.q) } },
                  { material: { name: ci(f.q) } },
                ],
              }
            : {}),
        },
        orderBy: [{ requisition: { requestedAt: "asc" } }, { id: "asc" }],
        take: limit,
        include: {
          requisition: true,
          material: { select: { code: true, name: true } },
        },
      });
      const user = await userNames(rows.map((r) => r.requisition.requesterId));
      const dept = await lookup(
        await prisma.department.findMany(),
        (d) => d.name,
      );
      return rows.map((i) => [
        i.requisition.docNo,
        i.requisition.requestedAt,
        user(i.requisition.requesterId),
        i.requisition.departmentId
          ? (dept.get(i.requisition.departmentId) ?? null)
          : null,
        i.requisition.purpose,
        i.material.code,
        i.material.name,
        num(i.requestedQty),
        num(i.approvedQty),
        num(i.issuedQty),
        num(i.returnedQty),
        label(REQUISITION_STATUS, i.requisition.status),
      ]);
    },
  },
  {
    key: "loans",
    title: "รายงานการยืมและคืนอุปกรณ์",
    description: "อุปกรณ์แต่ละชิ้นในใบยืม วันที่ยืม กำหนดคืน วันที่คืนจริง และสภาพก่อน/หลัง",
    permission: "report:read",
    filters: ["date", "q", "status"],
    dateField: "วันที่ยืม (หรือวันที่ขอ ถ้ายังไม่จ่าย)",
    statusOptions: [
      { value: "OVERDUE", label: "เกินกำหนดคืน" },
      ...opts(LOAN_STATUS).filter((o) => o.value !== "OVERDUE"),
    ],
    columns: [
      { header: "เลขที่ใบยืม", kind: "code" },
      { header: "ผู้ยืม" },
      { header: "วัตถุประสงค์", under: "ผู้ยืม" },
      { header: "รหัสอุปกรณ์", under: "ชื่ออุปกรณ์", kind: "code" },
      { header: "ชื่ออุปกรณ์" },
      { header: "วันที่ยืม", kind: "datetime" },
      { header: "กำหนดคืน", under: "วันที่ยืม", kind: "datetime" },
      { header: "วันที่คืนจริง", kind: "datetime" },
      { header: "สภาพก่อนยืม" },
      { header: "สภาพหลังคืน", under: "สภาพก่อนยืม" },
      { header: "สถานะ" },
    ],
    async run(f, limit) {
      const now = new Date();
      const statusWhere: Prisma.LoanWhereInput =
        f.status === "OVERDUE"
          ? {
              status: { in: ["ON_LOAN", "PARTIALLY_RETURNED"] },
              dueAt: { lt: now },
            }
          : f.status
            ? { status: f.status as LoanStatus }
            : {};
      const rows = await prisma.loanItem.findMany({
        where: {
          loan: {
            ...statusWhere,
            ...(f.range
              ? {
                  OR: [
                    { loanedAt: f.range },
                    { loanedAt: null, createdAt: f.range },
                  ],
                }
              : {}),
          },
          ...(f.q
            ? {
                OR: [
                  { loan: { docNo: ci(f.q) } },
                  { equipment: { code: ci(f.q) } },
                  { equipment: { name: ci(f.q) } },
                ],
              }
            : {}),
        },
        orderBy: [{ loan: { createdAt: "asc" } }, { id: "asc" }],
        take: limit,
        include: {
          loan: true,
          equipment: { select: { code: true, name: true } },
        },
      });
      const user = await userNames(rows.map((r) => r.loan.borrowerId));
      return rows.map((i) => [
        i.loan.docNo,
        user(i.loan.borrowerId),
        i.loan.purpose,
        i.equipment.code,
        i.equipment.name,
        i.loan.loanedAt,
        i.loan.dueAt,
        i.returnedAt,
        label(CONDITION, i.conditionBefore),
        label(CONDITION, i.conditionAfter),
        label(LOAN_STATUS, displayLoanStatus(i.loan, now)),
      ]);
    },
  },
  {
    key: "material-returns",
    title: "รายงานวัสดุเหลือใช้ที่รับคืน",
    description: "รายการคืนวัสดุ จำนวนที่นำมาคืน รับคืนจริง และสภาพ",
    permission: "report:read",
    filters: ["date", "q", "status"],
    dateField: "วันที่คืน",
    statusOptions: opts(MATERIAL_RETURN_STATUS),
    columns: [
      { header: "เลขที่ใบคืน", kind: "code" },
      { header: "วันที่คืน", under: "เลขที่ใบคืน", kind: "datetime" },
      { header: "ผู้คืน" },
      { header: "ใบเบิกอ้างอิง", under: "ผู้คืน", kind: "code" },
      { header: "รหัสวัสดุ", under: "ชื่อวัสดุ", kind: "code" },
      { header: "ชื่อวัสดุ" },
      { header: "นำมาคืน", kind: "number" },
      { header: "รับคืนจริง", kind: "number" },
      { header: "สภาพ" },
      { header: "ผู้ตรวจรับ", under: "สถานะ" },
      { header: "สถานะ" },
    ],
    async run(f, limit) {
      const rows = await prisma.materialReturnItem.findMany({
        where: {
          materialReturn: {
            ...(f.range ? { returnedAt: f.range } : {}),
            ...(f.status ? { status: f.status as MaterialReturnStatus } : {}),
          },
          ...(f.q
            ? {
                OR: [
                  { materialReturn: { docNo: ci(f.q) } },
                  { material: { code: ci(f.q) } },
                  { material: { name: ci(f.q) } },
                ],
              }
            : {}),
        },
        orderBy: [{ materialReturn: { returnedAt: "asc" } }, { id: "asc" }],
        take: limit,
        include: {
          materialReturn: {
            include: { requisition: { select: { docNo: true } } },
          },
          material: { select: { code: true, name: true } },
        },
      });
      const user = await userNames(
        rows.flatMap((r) => [
          r.materialReturn.returnerId,
          r.materialReturn.inspectorId,
        ]),
      );
      return rows.map((i) => [
        i.materialReturn.docNo,
        i.materialReturn.returnedAt,
        user(i.materialReturn.returnerId),
        i.materialReturn.requisition?.docNo ?? "-",
        i.material.code,
        i.material.name,
        num(i.returnQty),
        num(i.acceptedQty),
        label(MATERIAL_CONDITION, i.condition),
        user(i.materialReturn.inspectorId),
        label(MATERIAL_RETURN_STATUS, i.materialReturn.status),
      ]);
    },
  },
  {
    key: "purchase-orders",
    title: "รายงานใบสั่งซื้อ",
    description:
      "ใบสั่งซื้อพร้อมยอดรวม ยอดรับแล้ว และยอดค้างรับ (แยกจากกัน ตาม SRS 11.6)",
    permission: "report:read",
    filters: ["date", "q", "status", "supplier"],
    dateField: "วันที่สั่งซื้อ",
    statusOptions: opts(PO_STATUS),
    columns: [
      { header: "เลขที่ใบสั่งซื้อ", kind: "code" },
      { header: "วันที่สั่งซื้อ", under: "เลขที่ใบสั่งซื้อ", kind: "date" },
      { header: "ผู้จำหน่าย" },
      { header: "จำนวนรายการ", kind: "number" },
      { header: "ยอดรวม", kind: "money", total: true },
      { header: "รับสินค้าแล้ว", kind: "money", total: true },
      { header: "ค้างรับ", kind: "money", total: true },
      { header: "คาดว่าจะได้รับ", under: "สถานะ", kind: "date" },
      { header: "รับล่าสุด", under: "สถานะ", kind: "datetime" },
      { header: "สถานะ" },
    ],
    async run(f, limit) {
      const rows = await prisma.purchaseOrder.findMany({
        where: {
          ...(f.range ? { orderDate: f.range } : {}),
          ...(f.status ? { status: f.status as PurchaseOrderStatus } : {}),
          ...(f.supplierId ? { supplierId: f.supplierId } : {}),
          ...(f.q
            ? {
                OR: [
                  { docNo: ci(f.q) },
                  { items: { some: { description: ci(f.q) } } },
                ],
              }
            : {}),
        },
        orderBy: [{ orderDate: "asc" }, { docNo: "asc" }],
        take: limit,
        include: {
          supplier: { select: { name: true } },
          receipts: { select: { totalValue: true } },
          _count: { select: { items: true } },
        },
      });
      return rows.map((po) => {
        const received = sum(po.receipts.map((r) => r.totalValue));
        const awaiting =
          po.status === "ORDERED" || po.status === "PARTIALLY_RECEIVED";
        return [
          po.docNo,
          po.orderDate,
          po.supplier.name,
          po._count.items,
          num(po.grandTotal),
          num(received),
          awaiting ? num(po.grandTotal.minus(received)) : 0,
          po.expectedAt,
          po.lastReceivedAt,
          label(PO_STATUS, po.status),
        ];
      });
    },
  },
  {
    key: "goods-receipts",
    title: "รายงานการรับสินค้า",
    description:
      "การรับสินค้าแต่ละครั้ง มูลค่าสินค้า ภาษีและค่าขนส่งที่ปันส่วน (เป็นยอดที่นับเป็นค่าใช้จ่ายจัดซื้อ)",
    permission: "report:read",
    filters: ["date", "q", "supplier"],
    dateField: "วันที่รับสินค้า",
    columns: [
      { header: "เลขที่รับสินค้า", kind: "code" },
      { header: "วันเวลารับ", under: "เลขที่รับสินค้า", kind: "datetime" },
      { header: "ใบสั่งซื้อ", under: "เลขที่รับสินค้า", kind: "code" },
      { header: "ผู้จำหน่าย" },
      { header: "รายการที่รับ" },
      { header: "มูลค่าสินค้า", kind: "money", total: true },
      { header: "ภาษีปันส่วน", kind: "money", total: true },
      { header: "ค่าขนส่งปันส่วน", kind: "money", total: true },
      { header: "รวม", kind: "money", total: true },
      { header: "ใบส่งของ", under: "ผู้จำหน่าย", kind: "code" },
      { header: "ผู้รับสินค้า", under: "รายการที่รับ" },
    ],
    async run(f, limit) {
      const rows = await prisma.goodsReceipt.findMany({
        where: {
          ...(f.range ? { receivedAt: f.range } : {}),
          ...(f.supplierId
            ? { purchaseOrder: { supplierId: f.supplierId } }
            : {}),
          ...(f.q
            ? {
                OR: [
                  { docNo: ci(f.q) },
                  { purchaseOrder: { docNo: ci(f.q) } },
                  { invoiceNos: { has: f.q.trim() } },
                ],
              }
            : {}),
        },
        orderBy: [{ receivedAt: "asc" }, { docNo: "asc" }],
        take: limit,
        include: {
          purchaseOrder: {
            select: {
              docNo: true,
              supplier: { select: { name: true } },
              items: { select: { id: true, description: true } },
            },
          },
          items: true,
        },
      });
      const user = await userNames(rows.map((r) => r.receiverId));
      return rows.map((r) => {
        const names = new Map(
          r.purchaseOrder.items.map((i) => [i.id, i.description]),
        );
        return [
          r.docNo,
          r.receivedAt,
          r.purchaseOrder.docNo,
          r.purchaseOrder.supplier.name,
          r.items
            .map(
              (i) =>
                `${names.get(i.purchaseOrderItemId) ?? "-"} × ${Number(i.receivedQty)}`,
            )
            .join(", "),
          num(r.goodsValue),
          num(r.allocatedTax),
          num(r.allocatedShipping),
          num(r.totalValue),
          r.invoiceNos.join(", ") || null,
          user(r.receiverId),
        ];
      });
    },
  },
  {
    key: "monthly-expense",
    title: "รายงานค่าใช้จ่ายประจำเดือน",
    description:
      "ค่าใช้จ่ายที่รับรู้ในเดือน: จัดซื้อที่รับสินค้าแล้ว (ตามวันที่รับ) + ค่าซ่อมบำรุง (ตามวันที่ปิดงาน)",
    permission: "expense:read",
    filters: ["month", "expenseType", "department"],
    columns: [
      { header: "วันที่", kind: "datetime" },
      { header: "ประเภทค่าใช้จ่าย" },
      { header: "เลขที่เอกสาร", kind: "code" },
      { header: "เอกสารอ้างอิง", under: "เลขที่เอกสาร", kind: "code" },
      { header: "รายละเอียด" },
      { header: "ผู้จำหน่าย/ผู้ให้บริการ" },
      { header: "ยอดเงิน", kind: "money", total: true },
      { header: "สถานะ" },
      { header: "หมายเหตุ", under: "รายละเอียด" },
    ],
    async run(f) {
      const now = tzParts(new Date());
      const r = await monthlyExpenseReport({
        year: f.year ?? now.year,
        month: f.month ?? now.month,
        departmentId: f.departmentId,
        type: (f.expenseType as ExpenseType) || null,
      });
      return r.lines.map((l) => [
        l.date,
        EXPENSE_TYPE_LABEL[l.type],
        l.docNo,
        l.refDocNo,
        l.description,
        l.party,
        num(l.amount),
        l.status,
        l.note,
      ]);
    },
  },
  {
    key: "vehicle-depreciation",
    title: "รายงานค่าเสื่อมรถยนต์",
    description:
      "ราคาทุน ค่าเสื่อมของเดือน ค่าเสื่อมสะสม และมูลค่าคงเหลือของรถแต่ละคัน แบบเส้นตรง ณ สิ้นเดือนที่เลือก",
    permission: "expense:read",
    filters: ["month", "q", "status"],
    statusOptions: opts(DEPRECIATION_STATUS),
    columns: [
      { header: "ทะเบียน", kind: "code" },
      { header: "ยี่ห้อ / รุ่น", under: "ทะเบียน" },
      { header: "ราคาทุน", kind: "money", total: true },
      { header: "วันที่เริ่มใช้งาน", under: "ทะเบียน", kind: "date" },
      { header: "อายุ (ปี)", kind: "number" },
      { header: "มูลค่าซาก", kind: "money" },
      { header: "ค่าเสื่อมของเดือน", kind: "money", total: true },
      { header: "ค่าเสื่อมสะสม", kind: "money", total: true },
      { header: "มูลค่าคงเหลือ", kind: "money", total: true },
      { header: "สถานะ" },
    ],
    async run(f, limit) {
      const now = tzParts(new Date());
      const r = await depreciationOverview({
        year: f.year ?? now.year,
        month: f.month ?? now.month,
        q: f.q,
        status: f.status,
      });
      return r.rows.slice(0, limit).map((v) => {
        const off =
          !v.input || v.status === "DISPOSED" || v.status === "NOT_STARTED";
        return [
          v.plateNo,
          [v.brand, v.model].filter(Boolean).join(" ") || null,
          off ? null : v.input!.cost,
          v.input?.start ?? null,
          v.input?.years ?? null,
          v.input?.salvage ?? null,
          v.charge,
          off ? null : v.accumulated,
          off ? null : v.book,
          label(DEPRECIATION_STATUS, v.status),
        ];
      });
    },
  },
  {
    key: "stocktake-results",
    title: "รายงานผลการตรวจนับ",
    description: "ยอดตามระบบ จำนวนที่นับได้ ผลต่าง และสาเหตุ ของแต่ละรายการตรวจนับ",
    permission: "report:read",
    filters: ["date", "q", "status", "kind", "varianceOnly"],
    dateField: "วันที่ตรวจนับ",
    statusOptions: opts(STOCKTAKE_STATUS),
    columns: [
      { header: "เลขที่ใบตรวจนับ", kind: "code" },
      { header: "วันที่ตรวจนับ", under: "เลขที่ใบตรวจนับ", kind: "date" },
      { header: "ประเภท", under: "ชื่อรายการ" },
      { header: "รหัส", under: "ชื่อรายการ", kind: "code" },
      { header: "ชื่อรายการ" },
      { header: "ตามระบบ", kind: "number" },
      { header: "นับได้", kind: "number" },
      { header: "ผลต่าง", kind: "number" },
      { header: "สาเหตุ" },
      { header: "ผู้ตรวจนับ", under: "สาเหตุ" },
      { header: "สถานะ" },
    ],
    async run(f, limit) {
      const rows = await prisma.stocktakeItem.findMany({
        where: {
          session: {
            ...(f.range ? { countDate: dateOnly(f.range) } : {}),
            ...(f.status ? { status: f.status as StocktakeStatus } : {}),
            ...(f.kind
              ? { kind: f.kind === "EQUIPMENT" ? "EQUIPMENT" : "MATERIAL" }
              : {}),
          },
          ...(f.varianceOnly ? { variance: { not: 0 } } : {}),
          ...(f.q
            ? {
                OR: [
                  { session: { docNo: ci(f.q) } },
                  { material: { code: ci(f.q) } },
                  { equipment: { code: ci(f.q) } },
                ],
              }
            : {}),
        },
        orderBy: [{ session: { countDate: "asc" } }, { id: "asc" }],
        take: limit,
        include: {
          session: true,
          material: { select: { code: true, name: true } },
          equipment: { select: { code: true, name: true } },
        },
      });
      const user = await userNames(rows.map((r) => r.session.counterId));
      return rows.map((i) => [
        i.session.docNo,
        i.session.countDate,
        i.session.kind === "MATERIAL" ? "วัสดุ" : "อุปกรณ์",
        i.material?.code ?? i.equipment?.code ?? null,
        i.material?.name ?? i.equipment?.name ?? null,
        num(i.systemQty),
        num(i.countedQty),
        num(i.variance),
        i.varianceReason,
        user(i.session.counterId),
        label(STOCKTAKE_STATUS, i.session.status),
      ]);
    },
  },
  {
    key: "fuel-bills",
    title: "รายงานบิลน้ำมัน",
    description: "บิลน้ำมันทุกใบ: รถ ปั๊ม ลิตร ยอดเงิน เลขไมล์ และใบเบิกรถ/งานที่เกี่ยวข้อง",
    permission: "vehicle:read",
    filters: ["date", "q"],
    dateField: "วันที่เติม",
    columns: [
      { header: "วันที่เติม", kind: "datetime" },
      { header: "ทะเบียนรถ", kind: "code" },
      { header: "ยี่ห้อ / รุ่น", under: "ทะเบียนรถ" },
      { header: "เลขที่บิล", under: "วันที่เติม", kind: "code" },
      { header: "ปั๊ม / สถานี" },
      { header: "ลิตร", kind: "number", total: true },
      { header: "บาท/ลิตร", kind: "money" },
      { header: "ยอดเงิน", kind: "money", total: true },
      { header: "เลขไมล์", kind: "number" },
      { header: "ใบเบิกรถ", under: "งาน", kind: "code" },
      { header: "ผู้ขับ", under: "ปั๊ม / สถานี" },
      { header: "งาน" },
      { header: "ผู้บันทึก", under: "งาน" },
      { header: "หมายเหตุ", under: "งาน" },
    ],
    async run(f, limit) {
      const rows = await prisma.fuelRecord.findMany({
        where: {
          ...(f.range ? { filledAt: f.range } : {}),
          ...(f.q
            ? {
                OR: [
                  { billNo: ci(f.q) },
                  { station: ci(f.q) },
                  { vehicle: { plateNo: ci(f.q) } },
                  { trip: { docNo: ci(f.q) } },
                  { trip: { driverName: ci(f.q) } },
                ],
              }
            : {}),
        },
        orderBy: [{ filledAt: "asc" }, { createdAt: "asc" }],
        take: limit,
        include: {
          vehicle: { select: { plateNo: true, brand: true, model: true } },
          trip: {
            select: {
              docNo: true,
              driverName: true,
              job: { select: { docNo: true, name: true } },
            },
          },
        },
      });
      const user = await userNames(rows.map((r) => r.createdById));
      return rows.map((r) => {
        const liters = num(r.liters)!;
        const amount = num(r.amount)!;
        return [
          r.filledAt,
          r.vehicle.plateNo,
          [r.vehicle.brand, r.vehicle.model].filter(Boolean).join(" ") || null,
          r.billNo,
          r.station,
          liters,
          liters > 0 ? Math.round((amount / liters) * 100) / 100 : null,
          amount,
          r.mileage,
          r.trip?.docNo ?? null,
          r.trip?.driverName ?? null,
          r.trip?.job ? `${r.trip.job.docNo} ${r.trip.job.name}` : null,
          user(r.createdById),
          r.note,
        ];
      });
    },
  },
  {
    key: "vehicle-trips",
    title: "รายงานการใช้รถ",
    description:
      "ใบเบิกรถทุกใบ: ใครใช้รถคันไหน ไปที่ไหน ระยะทาง เงินสำรอง ค่าน้ำมัน และงานที่เกี่ยวข้อง",
    permission: "vehicle:read",
    filters: ["date", "q", "status"],
    dateField: "วันที่ออกรถ",
    statusOptions: opts(VEHICLE_TRIP_STATUS),
    columns: [
      { header: "เลขที่ใบเบิกรถ", kind: "code" },
      { header: "ออกรถ", kind: "datetime" },
      { header: "คืนรถ", under: "ออกรถ", kind: "datetime" },
      { header: "ทะเบียนรถ", under: "เลขที่ใบเบิกรถ", kind: "code" },
      { header: "ผู้ขอ / ผู้ขับ" },
      { header: "วัตถุประสงค์ / ปลายทาง" },
      { header: "เลขไมล์ ออก–กลับ", under: "ระยะทาง (กม.)" },
      { header: "ระยะทาง (กม.)", kind: "number", total: true },
      { header: "เงินสำรอง", kind: "money", total: true },
      { header: "ใช้จริง", kind: "money", total: true },
      { header: "บิลน้ำมัน", kind: "money", total: true },
      { header: "งาน", under: "วัตถุประสงค์ / ปลายทาง" },
      { header: "สถานะ", under: "เลขที่ใบเบิกรถ" },
    ],
    async run(f, limit) {
      const rows = await prisma.vehicleTrip.findMany({
        where: {
          ...(f.range ? { departAt: f.range } : {}),
          ...(f.status ? { status: f.status as VehicleTripStatus } : {}),
          ...(f.q
            ? {
                OR: [
                  { docNo: ci(f.q) },
                  { driverName: ci(f.q) },
                  { purpose: ci(f.q) },
                  { destination: ci(f.q) },
                  { vehicle: { plateNo: ci(f.q) } },
                  { job: { docNo: ci(f.q) } },
                ],
              }
            : {}),
        },
        orderBy: [{ departAt: "asc" }, { docNo: "asc" }],
        take: limit,
        include: {
          vehicle: { select: { plateNo: true } },
          fuels: { select: { amount: true } },
          job: { select: { docNo: true, name: true } },
        },
      });
      const user = await userNames(rows.map((r) => r.requesterId));
      return rows.map((t) => {
        const off = t.status === "CANCELLED";
        return [
          t.docNo,
          t.departAt,
          t.returnedAt,
          t.vehicle.plateNo,
          [user(t.requesterId), t.driverName].filter(Boolean).join(" / "),
          [t.purpose, t.destination].filter(Boolean).join(" → "),
          t.startMileage != null
            ? `${t.startMileage.toLocaleString("en-US")} – ${t.endMileage != null ? t.endMileage.toLocaleString("en-US") : "?"}`
            : null,
          !off && t.startMileage != null && t.endMileage != null
            ? t.endMileage - t.startMileage
            : null,
          off ? null : num(t.advanceAmount),
          off ? null : num(t.advanceUsed),
          off ? null : num(sum(t.fuels.map((x) => x.amount))),
          t.job ? `${t.job.docNo} ${t.job.name}` : null,
          label(VEHICLE_TRIP_STATUS, t.status),
        ];
      });
    },
  },
  {
    key: "job-costs",
    title: "รายงานต้นทุนงาน",
    description:
      "ต้นทุนของแต่ละงาน: วัสดุที่เบิก หักวัสดุรับคืน สำรองจ่าย ซื้อฉุกเฉิน ค่าใช้รถ/น้ำมัน และค่าซ่อม",
    permission: "requisition:read_all",
    filters: ["date", "q", "status"],
    dateField: "วันที่เริ่มงาน",
    statusOptions: opts(JOB_STATUS),
    columns: [
      { header: "เลขที่งาน", under: "ชื่องาน", kind: "code" },
      { header: "ชื่องาน" },
      { header: "สถานที่ / ลูกค้า", under: "ชื่องาน" },
      { header: "เริ่มงาน", kind: "date" },
      { header: "สิ้นสุด", under: "เริ่มงาน", kind: "date" },
      { header: "ใบเบิก", kind: "number", total: true },
      { header: "ใบเบิกรถ", kind: "number", total: true },
      { header: "วัสดุที่เบิก", kind: "money", total: true },
      { header: "หักวัสดุรับคืน", kind: "money", total: true },
      { header: "สำรองจ่าย", kind: "money", total: true },
      { header: "ซื้อฉุกเฉิน", kind: "money", total: true },
      { header: "ค่าใช้รถ/น้ำมัน", kind: "money", total: true },
      { header: "ค่าซ่อม", kind: "money", total: true },
      { header: "ต้นทุนรวม", kind: "money", total: true },
      { header: "สถานะ", under: "เริ่มงาน" },
    ],
    async run(f, limit) {
      const query = new URLSearchParams({ page: "1", pageSize: String(limit) });
      if (f.q) query.set("q", f.q);
      if (f.status) query.set("status", f.status);
      const jobs = await jobCostRows(
        query,
        f.range ? dateOnly(f.range) : undefined,
        limit,
      );
      return jobs.map((j) => [
        j.docNo,
        j.name,
        [j.location, j.customer].filter(Boolean).join(" · ") || null,
        j.startDate,
        j.endDate,
        j.requisitionCount,
        j.tripCount,
        num(j.cost.materials),
        j.cost.returned.isZero() ? null : -num(j.cost.returned)!,
        num(j.cost.advance),
        num(j.cost.emergency),
        num(j.cost.fuel),
        num(j.cost.repair),
        num(j.cost.total),
        label(JOB_STATUS, j.status),
      ]);
    },
  },
];

async function materialRows(
  f: ReportFilters,
  limit: number,
  lowOnly: boolean,
): Promise<CellValue[][]> {
  const rows = await prisma.material.findMany({
    where: {
      status: "ACTIVE",
      ...(f.categoryId ? { categoryId: f.categoryId } : {}),
      ...(f.locationId ? { locationId: f.locationId } : {}),
      ...(f.q ? { OR: [{ code: ci(f.q) }, { name: ci(f.q) }] } : {}),
    },
    orderBy: { code: "asc" },
    include: { category: true, unit: true },
  });
  const loc = await lookup(
    await prisma.location.findMany(),
    (l) => `${l.code} · ${l.name}`,
  );
  return rows
    .map((m) => ({ m, s: stockStatus(m.quantityOnHand, m.minQuantity) }))
    .filter(({ m, s }) =>
      lowOnly
        ? !m.reuseOfId && D(m.quantityOnHand).lte(m.minQuantity)
        : !f.status || s === f.status,
    )
    .slice(0, limit)
    .map(({ m, s }) => {
      const base: CellValue[] = [
        m.code,
        m.name,
        m.category.name,
        m.unit.name,
        num(m.quantityOnHand),
        num(m.minQuantity),
        num(m.unitPrice),
        num(m.quantityOnHand.times(m.unitPrice).toDecimalPlaces(2)),
        m.locationId ? (loc.get(m.locationId) ?? null) : null,
        label(STOCK_STATUS, s),
      ];
      return lowOnly
        ? [...base, num(D(m.minQuantity).minus(m.quantityOnHand))]
        : base;
    });
}

export const findReport = (key: string) => REPORTS.find((r) => r.key === key);

/** Parse the shared query-string filters (same names everywhere: screen, print, CSV). */
export function parseReportFilters(q: URLSearchParams): ReportFilters {
  const get = (k: string) => q.get(k)?.trim() || undefined;
  const year = Number(get("year"));
  const month = Number(get("month"));
  return {
    range: dateRange(q),
    year: Number.isInteger(year) && year > 2000 ? year : undefined,
    month:
      Number.isInteger(month) && month >= 1 && month <= 12 ? month : undefined,
    q: get("q")?.slice(0, 100),
    status: get("status"),
    categoryId: get("categoryId"),
    locationId: get("locationId"),
    supplierId: get("supplierId"),
    departmentId: get("departmentId"),
    kind: get("kind"),
    txType: get("txType"),
    expenseType: get("expenseType"),
    varianceOnly: q.get("varianceOnly") === "1",
  };
}

/** Totals row: sum of every column marked total (empty cell otherwise). */
export function totalsRow(
  def: ReportDef,
  rows: CellValue[][],
): CellValue[] | null {
  if (!def.columns.some((c) => c.total)) return null;
  return def.columns.map((c, i) =>
    c.total
      ? rows.reduce<number>(
          (s, r) => s + (typeof r[i] === "number" ? (r[i] as number) : 0),
          0,
        )
      : null,
  );
}

/** Plain values for CSV: numbers stay numbers; dates in company time; money rounded to 2 dp. */
export function csvValue(
  kind: ColKind | undefined,
  v: CellValue,
): string | number | null {
  if (v == null) return null;
  if (v instanceof Date) {
    const iso = new Intl.DateTimeFormat("sv-SE", {
      timeZone: kind === "date" ? "UTC" : "Asia/Bangkok", // DATE columns are stored as UTC midnight
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      ...(kind === "date" ? {} : { hour: "2-digit", minute: "2-digit" }),
    }).format(v);
    return iso;
  }
  if (typeof v === "number" && kind === "money")
    return Math.round(v * 100) / 100;
  return v;
}
