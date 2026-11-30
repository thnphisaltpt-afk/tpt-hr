import type { Prisma } from "@prisma/client";
import { dateRange, paged, paging } from "@/lib/api";
import { prisma } from "@/lib/db";

/** Read-only audit trail (SRS 15). There is deliberately no update/delete function anywhere — and the DB refuses both. */
export const AUDIT_ACTION_LABEL: Record<string, string> = {
  LOGIN: "เข้าสู่ระบบ",
  LOGIN_FAILED: "เข้าสู่ระบบไม่สำเร็จ",
  LOGOUT: "ออกจากระบบ",
  CREATE: "เพิ่มข้อมูล",
  UPDATE: "แก้ไขข้อมูล",
  DELETE: "ลบข้อมูล",
  CANCEL: "ยกเลิก",
  SUBMIT: "ส่งอนุมัติ",
  APPROVE: "อนุมัติ",
  REJECT: "ไม่อนุมัติ",
  RECEIVE: "รับสินค้า",
  ISSUE: "จ่าย",
  RETURN: "รับคืน",
  ADJUST: "ปรับสต็อก",
  STATUS_CHANGE: "เปลี่ยนสถานะ",
  PERMISSION_CHANGE: "เปลี่ยนสิทธิ์ผู้ใช้",
  EXPORT: "ส่งออกข้อมูล",
  BACKUP: "สำรองข้อมูล",
  RESTORE: "กู้คืนข้อมูล",
};

export const AUDIT_MODULE_LABEL: Record<string, string> = {
  auth: "การเข้าสู่ระบบ",
  equipment: "ทะเบียนอุปกรณ์",
  maintenance: "แจ้งซ่อม",
  material: "วัสดุ",
  requisition: "เบิกวัสดุ",
  loan: "ยืม–คืนอุปกรณ์",
  material_return: "คืนวัสดุเหลือใช้",
  purchase_order: "จัดซื้อ",
  stocktake: "ตรวจนับ",
  attachment: "ไฟล์แนบ",
  report: "รายงาน",
  user: "ผู้ใช้",
  role: "บทบาทและสิทธิ์",
  settings: "ตั้งค่าระบบ",
  master_data: "ข้อมูลพื้นฐาน",
  backup: "สำรองข้อมูล",
  vehicle: "ทะเบียนรถยนต์",
  vehicle_trip: "เบิกรถ",
  fuel: "บิลน้ำมัน",
};

export function auditWhere(query: URLSearchParams): Prisma.AuditLogWhereInput {
  const range = dateRange(query);
  const q = query.get("q")?.trim();
  return {
    ...(range ? { createdAt: range } : {}),
    ...(query.get("actorId") ? { actorId: query.get("actorId")! } : {}),
    ...(query.get("action") ? { action: query.get("action")! } : {}),
    ...(query.get("module") ? { module: query.get("module")! } : {}),
    ...(q ? { OR: [{ refDocNo: { contains: q, mode: "insensitive" } }, { note: { contains: q, mode: "insensitive" } }, { actorName: { contains: q, mode: "insensitive" } }] } : {}),
  };
}

export async function listAuditLogs(query: URLSearchParams) {
  const p = paging(query);
  const where = auditWhere(query);
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: p.skip, take: p.take }),
    prisma.auditLog.count({ where }),
  ]);
  return paged(items, total, p);
}
