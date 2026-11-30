/**
 * Permission catalogue and default role grants.
 * The database is the source of truth at runtime (roles ↔ permissions are editable by ADMIN);
 * this file seeds it and gives the codebase a typed list of codes.
 */
export const PERMISSIONS = {
  "employee:read": "ดูรายชื่อพนักงาน",
  "employee:read_sensitive": "ดูเลขบัตรประชาชน ที่อยู่ และเอกสารแนบของพนักงาน",
  "employee:write": "เพิ่ม/แก้ไขแฟ้มพนักงาน และออก QR ใหม่",
  "employee:resign": "บันทึกพนักงานลาออก",
  "org:read": "ดูผังองค์กร",
  "org:write": "แก้ไขผังองค์กร",
  "time:clock_self": "ลงเวลาเข้า-ออกงานของตนเอง",
  "time:read_all": "ดูเวลาทำงานของทุกคน",
  "time:write": "ลงเวลาแทน แก้ไขเวลา ติ๊กตารางมาทำงาน ลงเวลาออกหลายคน",
  "time:devices": "จัดการเครื่องสแกน QR",
  "ot:request": "ขอ OT ของตนเอง",
  "ot:read_all": "ดูคำขอ OT ของทุกคน",
  "ot:approve": "อนุมัติ/ไม่อนุมัติ OT",
  "leave:request": "แจ้งลาของตนเอง",
  "leave:read_all": "ดูการลาของทุกคน",
  "leave:approve": "อนุมัติการลา และบันทึกขาด/ลาแทน",
  "holiday:read": "ดูวันหยุดประจำปี",
  "holiday:manage": "แก้ไขวันหยุดประจำปี",
  "payroll:read": "ดูเงินเดือน ใบจ่ายค่าแรง และประกันสังคม",
  "payroll:write": "แก้ตัวเลขเงินเดือน เงินเบิก และค่าแรงงานซ่อม",
  "payroll:close": "เก็บข้อมูลเดือนที่จบแล้ว และแก้ไขข้อมูลย้อนหลัง",
  "payslip:self": "ดูสลิปเงินเดือนของตนเอง",
  "warning:read": "ดูหนังสือตักเตือน",
  "warning:write": "ออก/ยกเลิกหนังสือตักเตือน",
  "document:write": "ออกแบบฟอร์ม HR",
  "training:read": "ดูการอบรมและใบเซอร์",
  "training:write": "บันทึกการอบรมและใบเซอร์",
  "report:read": "ดูรายงาน",
  "report:export": "ส่งออกรายงาน",
  "audit:read": "ดูประวัติการดำเนินการ",
  "settings:manage": "ตั้งค่าระบบ ไซต์งาน และข้อมูลพื้นฐาน",
  "user:manage": "จัดการผู้ใช้และสิทธิ์ อนุมัติผู้สมัคร",
  "backup:manage": "สำรองและกู้คืนข้อมูล",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

/** What every employee account can do for themselves (old app: qr, ot, lv, hol). */
const EMPLOYEE_BASE: Permission[] = [
  "time:clock_self",
  "ot:request",
  "leave:request",
  "holiday:read",
  "payslip:self",
  "org:read",
];

const READ_PEOPLE: Permission[] = ["employee:read", "time:read_all", "ot:read_all", "leave:read_all", "training:read", "report:read"];

export const DEFAULT_ROLES: Record<string, { name: string; permissions: Permission[] }> = {
  ADMIN: { name: "ผู้ดูแลระบบ", permissions: ALL_PERMISSIONS },
  HR: {
    name: "ฝ่ายบุคคล (HR)",
    permissions: ALL_PERMISSIONS.filter((p) => p !== "backup:manage"),
  },
  SUPERVISOR: {
    name: "หัวหน้างาน",
    permissions: [...EMPLOYEE_BASE, ...READ_PEOPLE, "time:write", "ot:approve", "leave:approve", "warning:read"],
  },
  ACCOUNTING: {
    name: "บัญชี",
    permissions: [...EMPLOYEE_BASE, ...READ_PEOPLE, "payroll:read", "payroll:write", "report:export"],
  },
  EMPLOYEE: { name: "พนักงาน", permissions: EMPLOYEE_BASE },
  AUDITOR: {
    name: "ผู้ตรวจสอบ (ดูอย่างเดียว)",
    permissions: [...READ_PEOPLE, "org:read", "holiday:read", "payroll:read", "warning:read", "audit:read", "report:export"],
  },
};
