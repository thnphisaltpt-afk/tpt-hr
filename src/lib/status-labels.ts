/**
 * Thai labels and colour tones for every status in the system, so a status always looks the same
 * on every page (SRS 2.1). Tone is always paired with text — never colour alone (SRS 2.3).
 */
export type Tone = "neutral" | "info" | "warning" | "success" | "danger" | "brand";
type Map = Record<string, { label: string; tone: Tone }>;

export const DEPRECIATION_STATUS: Record<string, { label: string; tone: Tone }> = {
  ACTIVE: { label: "กำลังคิดค่าเสื่อม", tone: "success" },
  FULLY_DEPRECIATED: { label: "ครบอายุแล้ว", tone: "neutral" },
  INCOMPLETE: { label: "ข้อมูลไม่ครบ", tone: "warning" },
  NOT_STARTED: { label: "ยังไม่เริ่มใช้งาน", tone: "info" },
  DISPOSED: { label: "ขาย / เลิกใช้แล้ว", tone: "neutral" },
};

export const STOCK_STATUS: Map = {
  NORMAL: { label: "ปกติ", tone: "success" },
  AT_MIN: { label: "ถึงขั้นต่ำ", tone: "danger" },
  BELOW_MIN: { label: "ต่ำกว่าขั้นต่ำ", tone: "danger" },
  OUT_OF_STOCK: { label: "หมดสต็อก", tone: "danger" },
};

export const REQUISITION_STATUS: Map = {
  DRAFT: { label: "ร่าง", tone: "neutral" },
  PENDING_APPROVAL: { label: "รออนุมัติ", tone: "warning" },
  APPROVED: { label: "อนุมัติแล้ว / รอจ่าย", tone: "info" },
  REJECTED: { label: "ไม่อนุมัติ", tone: "danger" },
  PARTIALLY_ISSUED: { label: "จ่ายบางส่วน", tone: "warning" },
  ISSUED: { label: "จ่ายครบแล้ว", tone: "success" },
  CANCELLED: { label: "ยกเลิก", tone: "neutral" },
};

export const PO_STATUS: Map = {
  DRAFT: { label: "ร่าง", tone: "neutral" },
  PENDING_APPROVAL: { label: "รออนุมัติ", tone: "warning" },
  APPROVED: { label: "อนุมัติแล้ว", tone: "info" },
  ORDERED: { label: "สั่งซื้อแล้ว", tone: "info" },
  PARTIALLY_RECEIVED: { label: "รับสินค้าบางส่วน", tone: "warning" },
  RECEIVED: { label: "รับสินค้าครบแล้ว", tone: "success" },
  CANCELLED: { label: "ยกเลิก", tone: "neutral" },
};

export const EQUIPMENT_STATUS: Map = {
  AVAILABLE: { label: "พร้อมใช้งาน", tone: "success" },
  IN_USE: { label: "ใช้งานประจำ", tone: "info" },
  ON_LOAN: { label: "ถูกยืม", tone: "info" },
  UNDER_REPAIR: { label: "อยู่ระหว่างซ่อม", tone: "warning" },
  UNAVAILABLE: { label: "ไม่พร้อมใช้งาน", tone: "danger" },
  RETIRED: { label: "เลิกใช้งาน", tone: "neutral" },
  LOST: { label: "สูญหาย", tone: "danger" },
};

export const MAINTENANCE_STATUS: Map = {
  NEW: { label: "แจ้งซ่อมใหม่", tone: "brand" },
  INSPECTING: { label: "รอตรวจสอบ", tone: "warning" },
  PENDING_APPROVAL: { label: "รออนุมัติ", tone: "warning" },
  IN_PROGRESS: { label: "กำลังซ่อม", tone: "info" },
  WAITING_PARTS: { label: "รออะไหล่", tone: "warning" },
  COMPLETED: { label: "ซ่อมเสร็จ", tone: "success" },
  UNREPAIRABLE: { label: "ซ่อมไม่ได้", tone: "danger" },
  CANCELLED: { label: "ยกเลิก", tone: "neutral" },
};

export const URGENCY: Map = {
  LOW: { label: "ต่ำ", tone: "neutral" },
  NORMAL: { label: "ปกติ", tone: "info" },
  HIGH: { label: "สูง", tone: "warning" },
  CRITICAL: { label: "เร่งด่วนมาก", tone: "danger" },
};

export const COST_TYPE: Record<string, string> = { LABOR: "ค่าแรง", PARTS: "ค่าอะไหล่", OTHER: "ค่าใช้จ่ายอื่น" };

export const LOAN_STATUS: Map = {
  DRAFT: { label: "ร่าง", tone: "neutral" },
  PENDING_APPROVAL: { label: "รออนุมัติ", tone: "warning" },
  APPROVED: { label: "อนุมัติแล้ว", tone: "info" },
  ON_LOAN: { label: "กำลังยืม", tone: "info" },
  PARTIALLY_RETURNED: { label: "คืนบางส่วน", tone: "warning" },
  RETURNED: { label: "คืนครบแล้ว", tone: "success" },
  OVERDUE: { label: "เกินกำหนด", tone: "danger" },
  CANCELLED: { label: "ยกเลิก", tone: "neutral" },
};

export const MATERIAL_RETURN_STATUS: Map = {
  DRAFT: { label: "ร่าง", tone: "neutral" },
  SUBMITTED: { label: "รอตรวจรับ", tone: "warning" },
  ACCEPTED: { label: "ตรวจรับแล้ว", tone: "success" },
  REJECTED: { label: "ไม่รับคืน", tone: "danger" },
  CANCELLED: { label: "ยกเลิก", tone: "neutral" },
};

export const STOCKTAKE_STATUS: Map = {
  DRAFT: { label: "ร่าง", tone: "neutral" },
  COUNTING: { label: "กำลังนับ", tone: "info" },
  SUBMITTED: { label: "รอตรวจสอบ/อนุมัติ", tone: "warning" },
  APPROVED: { label: "อนุมัติแล้ว", tone: "success" },
  REJECTED: { label: "ไม่อนุมัติ", tone: "danger" },
  CANCELLED: { label: "ยกเลิก", tone: "neutral" },
};

export const MATERIAL_CONDITION: Map = {
  USABLE: { label: "นำกลับมาใช้ใหม่ได้", tone: "success" },
  DAMAGED: { label: "เสียหาย", tone: "danger" },
};

export const CONDITION: Map = {
  GOOD: { label: "ดี", tone: "success" },
  FAIR: { label: "พอใช้", tone: "info" },
  DAMAGED: { label: "ชำรุด", tone: "danger" },
  LOST: { label: "สูญหาย", tone: "danger" },
};

export const STOCK_TX_TYPE: Map = {
  RECEIPT: { label: "รับเข้า", tone: "success" },
  ISSUE: { label: "จ่ายออก", tone: "brand" },
  RETURN: { label: "รับคืน", tone: "info" },
  ADJUSTMENT: { label: "ปรับยอด", tone: "warning" },
};

export const statusOf = (map: Map, key: string) => map[key] ?? { label: key, tone: "neutral" as Tone };

export const VEHICLE_TRIP_STATUS: Map = {
  OUT: { label: "กำลังใช้รถ", tone: "info" },
  RETURNED: { label: "คืนรถแล้ว", tone: "success" },
  CANCELLED: { label: "ยกเลิก", tone: "neutral" },
};

export const JOB_STATUS: Map = {
  OPEN: { label: "กำลังดำเนินการ", tone: "info" },
  CLOSED: { label: "ปิดงานแล้ว", tone: "success" },
};
