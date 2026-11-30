import type { Permission } from "@/lib/permissions";

export type IconName =
  | "dashboard"
  | "equipment"
  | "maintenance"
  | "materials"
  | "stocktake"
  | "requisition"
  | "job"
  | "loan"
  | "return"
  | "purchase"
  | "vehicle"
  | "fuel"
  | "depreciation"
  | "calendar"
  | "report"
  | "expense"
  | "bell"
  | "history"
  | "settings"
  | "book"
  | "layers"
  | "garage";

/**
 * Sidebar headings (v1.46, phase 5 of the v2 structure): work first, then the things the company owns, then the
 * documents that move them, then reports and the system. A heading starts where the group changes.
 */
export const NAV_GROUP_LABEL = {
  work: "งาน",
  asset: "ทรัพย์สิน",
  doc: "เอกสาร",
  report: "รายงาน",
  system: "ระบบ",
  /** Compact sidebar only: reports and system share one heading (each is a single section there). */
  more: "รายงานและระบบ",
} as const;
export type NavGroup = keyof typeof NAV_GROUP_LABEL;

export interface NavItem {
  href: string;
  label: string;
  description: string;
  icon: IconName;
  group: NavGroup;
  /** Menu entry is shown only to users holding this permission (pages re-check server-side). */
  permission?: Permission;
  /** Development phase that delivers the screen; undefined = available now. */
  plannedIn?: string;
  /** Compact sidebar section entry: the pages it stands for (active on any of them). */
  match?: string[];
  /** Sidebar section (v1.39): its pages, shown nested under the section when it has more than one. */
  children?: NavItem[];
}

/** Full sidebar order: งาน · ทรัพย์สิน · เอกสาร · รายงาน · ระบบ (v1.46). */
export const NAV: NavItem[] = [
  {
    href: "/my-work",
    label: "งานของฉัน",
    description: "งานที่รอคุณจากทุกเมนู และสิ่งที่คุณขอไว้",
    icon: "bell",
    group: "work",
  },
  {
    href: "/dashboard",
    label: "Dashboard",
    description: "ภาพรวมอุปกรณ์ วัสดุ การเบิก การยืม การซ่อม การจัดซื้อ และค่าใช้จ่าย",
    icon: "dashboard",
    group: "work",
  },
  {
    href: "/equipment",
    label: "ทะเบียนอุปกรณ์",
    description: "ทะเบียนอุปกรณ์และเครื่องมือรายชิ้น",
    icon: "equipment",
    group: "asset",
    permission: "equipment:read",
  },
  {
    href: "/equipment-depreciation",
    label: "ค่าเสื่อมอุปกรณ์",
    description: "มูลค่าอุปกรณ์และค่าเสื่อมตามอายุการใช้งานของแต่ละประเภท",
    icon: "depreciation",
    group: "asset",
    permission: "expense:read",
  },
  {
    href: "/materials",
    label: "วัสดุสิ้นเปลือง",
    description: "วัสดุสิ้นเปลืองคงเหลือ รูปวัสดุ จุดจัดเก็บ และประวัติการเคลื่อนไหวของสต็อก",
    icon: "materials",
    group: "asset",
    permission: "material:read",
  },
  {
    href: "/warehouse-map",
    label: "แผนที่คลัง",
    description: "แผนที่ 3 มิติของคลัง วัสดุและอุปกรณ์บนชั้นวาง ค้นหาแล้วพาไปหา",
    icon: "layers",
    group: "asset",
    permission: "material:read",
  },
  {
    href: "/vehicles",
    label: "ทะเบียนรถยนต์",
    description: "ข้อมูลรถยนต์ของบริษัท รูปรถ ประวัติการใช้และค่าน้ำมัน",
    icon: "vehicle",
    group: "asset",
    permission: "vehicle:read",
  },
  {
    href: "/garage-map",
    label: "แผนที่โรงจอดรถ",
    description: "โรงจอดรถ 3 มิติ ดูว่ารถคันไหนจอดอยู่ ออกใช้งาน หรือซ่อม",
    icon: "garage",
    group: "asset",
    permission: "vehicle:read",
  },
  {
    href: "/vehicle-depreciation",
    label: "ค่าเสื่อมรถยนต์",
    description: "มูลค่ารถแต่ละคัน และค่าเสื่อมตามอายุการใช้งาน",
    icon: "depreciation",
    group: "asset",
    permission: "expense:read",
  },
  {
    href: "/requisitions",
    label: "เบิกวัสดุและอุปกรณ์",
    description: "ใบเบิกต่องาน: วัสดุ อุปกรณ์ที่ยืม และค่าใช้จ่ายของงาน",
    icon: "requisition",
    group: "doc",
    permission: "requisition:create",
  },
  {
    href: "/loans",
    label: "ยืมและคืนอุปกรณ์",
    description: "ติดตามอุปกรณ์ที่ยืมตามใบเบิก กำหนดคืน และการรับคืน",
    icon: "loan",
    group: "doc",
    permission: "loan:create",
  },
  {
    href: "/material-returns",
    label: "คืนวัสดุเหลือใช้",
    description: "รับวัสดุที่เหลือจากการเบิกกลับเข้าคลัง",
    icon: "return",
    group: "doc",
    permission: "return:create",
  },
  {
    href: "/jobs",
    label: "สรุปงาน",
    description: "รวมใบเบิกหลายใบของงานเดียว และค่าใช้จ่ายทั้งหมดของงานนั้น",
    icon: "job",
    group: "doc",
    permission: "requisition:read_all",
  },
  // Everyone may report repairs; users without maintenance:read see only their own reports.
  {
    href: "/maintenance",
    label: "แจ้งซ่อมและบำรุงรักษา",
    description: "ติดตามปัญหา การซ่อม และค่าใช้จ่ายซ่อม",
    icon: "maintenance",
    group: "doc",
    permission: "maintenance:create",
  },
  {
    href: "/purchase-orders",
    label: "จัดซื้อ",
    description: "ใบสั่งซื้อและการรับสินค้าเข้าคลัง",
    icon: "purchase",
    group: "doc",
    permission: "po:read",
  },
  {
    href: "/stocktakes",
    label: "ตรวจนับทรัพย์สิน",
    description: "ตรวจนับและเปรียบเทียบยอดในระบบกับของจริง",
    icon: "stocktake",
    group: "doc",
    permission: "stocktake:read",
  },
  {
    href: "/vehicle-trips",
    label: "เบิกรถและน้ำมัน",
    description: "ใบเบิกรถ คนขับ เงินสำรองจ่าย และบิลน้ำมัน",
    icon: "fuel",
    group: "doc",
    permission: "vehicle:read",
  },
  {
    href: "/weekly",
    label: "สรุปประจำสัปดาห์",
    description: "ภาพรวมทุกระบบรายสัปดาห์ เทียบกับสัปดาห์ก่อน พิมพ์และส่งออกได้",
    icon: "calendar",
    group: "report",
    permission: "report:read",
  },
  {
    href: "/reports",
    label: "รายงาน",
    description: "รายงานทะเบียน สต็อก การเบิก การยืม การจัดซื้อ และการตรวจนับ",
    icon: "report",
    group: "report",
    permission: "report:read",
  },
  {
    href: "/expenses",
    label: "ค่าใช้จ่ายประจำเดือน",
    description: "สรุปค่าใช้จ่ายตามเดือนสำหรับติดตามงบประมาณ",
    icon: "expense",
    group: "report",
    permission: "expense:read",
  },
  {
    href: "/notifications",
    label: "การแจ้งเตือน",
    description: "รายการที่ต้องดำเนินการ",
    icon: "bell",
    group: "system",
  },
  {
    href: "/audit-logs",
    label: "ประวัติการดำเนินการ",
    description: "บันทึกกิจกรรมสำคัญเพื่อตรวจสอบย้อนหลัง",
    icon: "history",
    group: "system",
    permission: "audit:read",
  },
  {
    href: "/backdate",
    label: "ลงข้อมูลย้อนหลัง",
    description: "เลือกเอกสารที่ต้องการลงย้อนหลังจากที่เดียว รายการที่ลงย้อนหลังมีป้ายสีเหลือง",
    icon: "history",
    group: "system",
  },
  {
    href: "/settings/manual",
    label: "คู่มือการใช้งาน",
    description: "คู่มือฉบับเต็ม ทุกเมนูทีละขั้นตอน พร้อมภาพหน้าจอ พิมพ์และดาวน์โหลด PDF ได้",
    icon: "book",
    group: "system",
  },
  {
    href: "/settings",
    label: "ตั้งค่าระบบ",
    description: "ข้อมูลบริษัท ข้อมูลพื้นฐาน รหัสเอกสาร ผู้ใช้และสิทธิ์ สำรองข้อมูล",
    icon: "settings",
    group: "system",
    permission: "settings:manage",
  },
];

export const navFor = (pathname: string) =>
  NAV.filter(
    (n) => pathname === n.href || pathname.startsWith(n.href + "/"),
  ).sort((a, b) => b.href.length - a.href.length)[0];

/**
 * Compact layout: the sidebar shows these sections instead of every page, under the headings งาน · ทรัพย์สิน · เอกสาร ·
 * รายงานและระบบ; a section's pages are nested under it and are tabs at the top of the page (SectionTabs). A section with
 * one page the user may open shows that page's own name.
 */
export const SECTIONS: { label: string; icon: IconName; group: NavGroup; hrefs: string[] }[] = [
  { label: "งานของฉัน", icon: "bell", group: "work", hrefs: ["/my-work"] },
  { label: "Dashboard", icon: "dashboard", group: "work", hrefs: ["/dashboard"] },
  { label: "อุปกรณ์", icon: "equipment", group: "asset", hrefs: ["/equipment", "/equipment-depreciation"] },
  { label: "วัสดุ", icon: "materials", group: "asset", hrefs: ["/materials", "/warehouse-map"] },
  { label: "รถยนต์", icon: "vehicle", group: "asset", hrefs: ["/vehicles", "/garage-map", "/vehicle-depreciation"] },
  { label: "ใบเบิก", icon: "requisition", group: "doc", hrefs: ["/requisitions", "/loans", "/material-returns", "/jobs"] },
  { label: "งานซ่อม", icon: "maintenance", group: "doc", hrefs: ["/maintenance"] },
  { label: "จัดซื้อ", icon: "purchase", group: "doc", hrefs: ["/purchase-orders"] },
  { label: "ตรวจนับ", icon: "stocktake", group: "doc", hrefs: ["/stocktakes"] },
  { label: "เบิกรถ", icon: "fuel", group: "doc", hrefs: ["/vehicle-trips"] },
  { label: "รายงาน", icon: "report", group: "more", hrefs: ["/weekly", "/reports", "/expenses"] },
  {
    label: "ระบบ",
    icon: "settings",
    group: "more",
    hrefs: ["/notifications", "/audit-logs", "/backdate", "/settings/manual", "/settings"],
  },
];

/** The pages of each section this user may open (from their permission-filtered menu), sections with none dropped. */
export function sectionsFor(nav: NavItem[]) {
  return SECTIONS.map((s) => {
    const items = s.hrefs
      .map((h) => nav.find((n) => n.href === h))
      .filter((n): n is NavItem => !!n);
    return { ...s, items };
  }).filter((s) => s.items.length > 0);
}

/** One sidebar entry per section: links to its first page and is active on any of its pages. */
export function sectionNav(nav: NavItem[]): NavItem[] {
  return sectionsFor(nav).map((s) => ({
    ...s.items[0],
    label: s.items.length > 1 ? s.label : s.items[0].label,
    icon: s.items.length > 1 ? s.icon : s.items[0].icon,
    group: s.group,
    match: s.items.map((i) => i.href),
    children: s.items.length > 1 ? s.items : undefined,
  }));
}
