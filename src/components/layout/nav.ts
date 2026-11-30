import type { Permission } from "@/lib/permissions";

export type IconName =
  | "dashboard"
  | "bell"
  | "users"
  | "org"
  | "award"
  | "pin"
  | "qr"
  | "grid"
  | "timer"
  | "leave"
  | "calendar"
  | "wallet"
  | "receipt"
  | "shield"
  | "expense"
  | "job"
  | "warning"
  | "file"
  | "report"
  | "history"
  | "settings"
  | "book"
  | "device";

/**
 * Sidebar headings, in the order an HR day runs: today's work, people, time, pay, documents, then reports and the
 * system. A heading starts where the group changes.
 */
export const NAV_GROUP_LABEL = {
  work: "งาน",
  people: "บุคลากร",
  time: "เวลาทำงาน",
  pay: "เงินเดือน",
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
  /** Sidebar section: its pages, shown nested under the section when it has more than one. */
  children?: NavItem[];
}

/** Full sidebar order: งาน · บุคลากร · เวลาทำงาน · เงินเดือน · เอกสาร · รายงาน · ระบบ. */
export const NAV: NavItem[] = [
  { href: "/my-work", label: "งานของฉัน", description: "เรื่องที่รอคุณจากทุกเมนู และสิ่งที่คุณขอไว้", icon: "bell", group: "work" },
  { href: "/dashboard", label: "Dashboard", description: "ภาพรวมคนมาทำงาน การลา OT และค่าแรง", icon: "dashboard", group: "work" },

  { href: "/employees", label: "แฟ้มพนักงาน", description: "ข้อมูลพนักงาน บัตร QR และเอกสารประจำตัว", icon: "users", group: "people", permission: "employee:read", plannedIn: "P4" },
  { href: "/org-chart", label: "ผังองค์กร", description: "ผังบริหาร ผัง จป. และผังนักศึกษาฝึกงาน", icon: "org", group: "people", permission: "org:read", plannedIn: "P7" },
  { href: "/training", label: "อบรม & ใบเซอร์", description: "ประวัติการอบรม ใบเซอร์ และวันหมดอายุ", icon: "award", group: "people", permission: "training:read", plannedIn: "P7" },

  { href: "/time", label: "ลงเวลา", description: "ลงเวลาเข้า-ออกงานด้วย GPS และสรุปคนมาทำงานรายวัน", icon: "pin", group: "time", permission: "time:clock_self", plannedIn: "P4" },
  { href: "/scan", label: "สแกน QR ลงเวลา", description: "เครื่องสแกนบัตรพนักงานที่ทางเข้า", icon: "qr", group: "time", permission: "time:read_all", plannedIn: "P4" },
  { href: "/attendance", label: "ตารางมาทำงาน", description: "ใครมาวันไหนทั้งเดือน ติ๊กมา/ลา/ขาดในตาราง", icon: "grid", group: "time", permission: "time:read_all", plannedIn: "P4" },
  { href: "/ot", label: "OT", description: "ขอ OT อนุมัติ และสรุปชั่วโมง OT", icon: "timer", group: "time", permission: "ot:request", plannedIn: "P5" },
  { href: "/leave", label: "ขาด / ลา", description: "แจ้งลา อนุมัติ และสิทธิการลาคงเหลือ", icon: "leave", group: "time", permission: "leave:request", plannedIn: "P5" },
  { href: "/holidays", label: "วันหยุดประจำปี", description: "วันหยุดของบริษัทและวันหยุดประจำสัปดาห์", icon: "calendar", group: "time", permission: "holiday:read", plannedIn: "P5" },

  { href: "/payroll", label: "เงินเดือน & สลิป", description: "คำนวณเงินเดือนรายงวด และพิมพ์สลิป", icon: "wallet", group: "pay", permission: "payroll:read", plannedIn: "P6" },
  { href: "/wage-sheet", label: "ใบจ่ายค่าแรง", description: "ตารางจ่ายค่าแรงรายงวดพร้อมช่องลายเซ็น", icon: "receipt", group: "pay", permission: "payroll:read", plannedIn: "P6" },
  { href: "/social-security", label: "ประกันสังคม & กองทุน", description: "รายการนำส่งเงินสมทบและกองทุนสงเคราะห์ลูกจ้าง", icon: "shield", group: "pay", permission: "payroll:read", plannedIn: "P6" },
  { href: "/advances", label: "เงินเบิก", description: "เงินเบิกล่วงหน้าและงวดที่หัก", icon: "expense", group: "pay", permission: "payroll:read", plannedIn: "P6" },
  { href: "/job-wages", label: "ค่าแรงงานซ่อม", description: "ตารางค่าแรงตามงานซ่อม พร้อมค่าใช้จ่ายของงาน", icon: "job", group: "pay", permission: "payroll:read", plannedIn: "P6" },

  { href: "/warnings", label: "หนังสือตักเตือน", description: "ออกใบเตือน ติดตามการรับทราบ และสถานะเอกสารประจำตัว", icon: "warning", group: "doc", permission: "warning:read", plannedIn: "P7" },
  { href: "/hr-forms", label: "แบบฟอร์ม HR", description: "ใบสมัครงาน หนังสือรับรอง และแบบฟอร์มอื่น ๆ", icon: "file", group: "doc", permission: "document:write", plannedIn: "P7" },

  { href: "/reports", label: "รายงาน", description: "รายงานเวลา การลา OT เงินเดือน และวันหมดอายุเอกสาร", icon: "report", group: "report", permission: "report:read", plannedIn: "P8" },

  { href: "/notifications", label: "การแจ้งเตือน", description: "รายการที่ต้องดำเนินการ", icon: "bell", group: "system" },
  { href: "/audit-logs", label: "ประวัติการดำเนินการ", description: "ใคร ทำอะไร เมื่อไร ค่าเดิม → ค่าใหม่", icon: "history", group: "system", permission: "audit:read" },
  { href: "/settings/manual", label: "คู่มือการใช้งาน", description: "คู่มือทุกเมนูทีละขั้นตอน", icon: "book", group: "system" },
  { href: "/settings", label: "ตั้งค่าระบบ", description: "ข้อมูลบริษัท ไซต์งาน ผู้ใช้และสิทธิ์ สำรองข้อมูล", icon: "settings", group: "system", permission: "settings:manage" },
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
  { label: "พนักงาน", icon: "users", group: "people", hrefs: ["/employees", "/org-chart", "/training"] },
  { label: "เวลาทำงาน", icon: "pin", group: "time", hrefs: ["/time", "/scan", "/attendance"] },
  { label: "OT & การลา", icon: "timer", group: "time", hrefs: ["/ot", "/leave", "/holidays"] },
  { label: "เงินเดือน", icon: "wallet", group: "pay", hrefs: ["/payroll", "/wage-sheet", "/social-security", "/advances", "/job-wages"] },
  { label: "เอกสาร HR", icon: "file", group: "doc", hrefs: ["/warnings", "/hr-forms"] },
  { label: "รายงาน", icon: "report", group: "more", hrefs: ["/reports"] },
  { label: "ระบบ", icon: "settings", group: "more", hrefs: ["/notifications", "/audit-logs", "/settings/manual", "/settings"] },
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
