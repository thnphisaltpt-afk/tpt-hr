/**
 * Permission catalogue and default role grants (SRS 16.2).
 * The database is the source of truth at runtime (roles ↔ permissions are editable by ADMIN);
 * this file seeds it and gives the codebase a typed list of codes.
 */
export const PERMISSIONS = {
  "equipment:read": "ดูทะเบียนอุปกรณ์",
  "equipment:write": "เพิ่ม/แก้ไขทะเบียนอุปกรณ์",
  "equipment:retire": "ลบหรือเลิกใช้งานอุปกรณ์",
  "maintenance:read": "ดูงานซ่อม",
  "maintenance:create": "แจ้งซ่อม",
  "maintenance:work": "รับงานซ่อม อัปเดตสถานะ บันทึกค่าใช้จ่าย",
  "maintenance:approve": "อนุมัติงานซ่อม",
  "material:read": "ดูวัสดุสิ้นเปลือง",
  "material:write": "เพิ่ม/แก้ไขข้อมูลวัสดุ",
  "stock:issue": "จ่ายวัสดุตามใบเบิก",
  "stock:adjust": "ปรับยอดสต็อกด้วยตนเอง",
  "stocktake:read": "ดูใบตรวจนับ",
  "stocktake:count": "สร้างใบตรวจนับและบันทึกผลนับ",
  "stocktake:approve": "อนุมัติผลตรวจนับและปรับยอด",
  "requisition:create": "สร้างใบเบิกของตนเอง",
  "requisition:read_all": "ดูใบเบิกของทุกคน",
  "requisition:approve": "อนุมัติ/ไม่อนุมัติใบเบิก",
  "loan:create": "สร้างใบยืมของตนเอง",
  "loan:read_all": "ดูใบยืมของทุกคน",
  "loan:approve": "อนุมัติใบยืม",
  "loan:handle": "จ่ายและรับคืนอุปกรณ์",
  "return:create": "สร้างใบคืนวัสดุเหลือใช้ของตนเอง",
  "return:read_all": "ดูใบคืนวัสดุทั้งหมด",
  "return:inspect": "ตรวจรับวัสดุคืน",
  "po:read": "ดูใบสั่งซื้อ",
  "po:write": "สร้าง/แก้ไขใบสั่งซื้อ",
  "po:approve": "อนุมัติใบสั่งซื้อ",
  "po:receive": "รับสินค้าตามใบสั่งซื้อ",
  "report:read": "ดูรายงาน",
  "report:export": "ส่งออกรายงาน",
  "expense:read": "ดูค่าใช้จ่ายประจำเดือน",
  "audit:read": "ดูประวัติการดำเนินการ",
  "settings:manage": "ตั้งค่าระบบและข้อมูลพื้นฐาน",
  "user:manage": "จัดการผู้ใช้และสิทธิ์",
  "backup:manage": "สำรองและกู้คืนข้อมูล",
  "vehicle:read": "ดูทะเบียนรถยนต์ การเบิกรถ และค่าน้ำมัน",
  "vehicle:use": "เบิกรถ คืนรถ และบันทึกบิลน้ำมัน",
  "vehicle:manage": "เพิ่ม/แก้ไข/ลบทะเบียนรถยนต์ และจัดการใบเบิกรถของทุกคน",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

const READ_ALL: Permission[] = [
  "equipment:read",
  "maintenance:read",
  "material:read",
  "stocktake:read",
  "requisition:read_all",
  "loan:read_all",
  "return:read_all",
  "po:read",
  "report:read",
  "expense:read",
  "vehicle:read",
];

const EMPLOYEE_BASE: Permission[] = [
  "equipment:read",
  "material:read",
  "maintenance:create",
  "requisition:create",
  "loan:create",
  "return:create",
  "vehicle:read",
  "vehicle:use",
];

export const DEFAULT_ROLES: Record<string, { name: string; permissions: Permission[] }> = {
  ADMIN: { name: "ผู้ดูแลระบบ", permissions: ALL_PERMISSIONS },
  MANAGER: {
    name: "ผู้จัดการ",
    permissions: [
      ...READ_ALL,
      ...EMPLOYEE_BASE,
      "requisition:approve",
      "loan:approve",
      "po:approve",
      "maintenance:approve",
      "stocktake:approve",
      "vehicle:manage",
      "report:export",
      "audit:read",
    ],
  },
  ASSET_OFFICER: {
    name: "เจ้าหน้าที่ทะเบียนอุปกรณ์",
    permissions: [...EMPLOYEE_BASE, "equipment:write", "equipment:retire", "maintenance:read", "loan:read_all", "loan:handle", "stocktake:read", "stocktake:count", "vehicle:manage"],
  },
  WAREHOUSE: {
    name: "เจ้าหน้าที่คลังสินค้า",
    permissions: [
      ...EMPLOYEE_BASE,
      "material:write",
      "stock:issue",
      "requisition:read_all",
      "return:read_all",
      "return:inspect",
      "po:read",
      "po:receive",
      "stocktake:read",
      "stocktake:count",
    ],
  },
  PURCHASING: {
    name: "เจ้าหน้าที่จัดซื้อ",
    permissions: [...EMPLOYEE_BASE, "po:read", "po:write", "po:receive"],
  },
  TECHNICIAN: {
    name: "ช่างซ่อมบำรุง",
    permissions: [...EMPLOYEE_BASE, "maintenance:read", "maintenance:work"],
  },
  EMPLOYEE: { name: "พนักงานทั่วไป", permissions: EMPLOYEE_BASE },
  AUDITOR: { name: "ผู้ตรวจสอบ", permissions: [...READ_ALL, "audit:read", "report:export"] },
};
