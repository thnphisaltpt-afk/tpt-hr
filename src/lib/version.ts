/**
 * Release history, newest first. The first entry is the version shown in the sidebar and on the login page.
 * Every update that goes live adds one entry at the top (bump the number after the dot: 80.0 → 80.1).
 * Numbering continues the old single-file HR app (v78 → v80.0). `db` = the update changed the database structure.
 */
export interface Release {
  version: string;
  /** ISO date (Bangkok) the update went live. */
  date: string;
  title: string;
  items: string[];
  db?: boolean;
}

export const RELEASES: Release[] = [
  {
    version: "80.1",
    date: "2026-11-30",
    title: "ติดตั้งบนเครื่องหลัก Windows: ไอคอนบนเดสก์ท็อป",
    items: [
      "ดับเบิลคลิก “ติดตั้งและเปิดระบบ HR.bat” ครั้งเดียว: ติดตั้ง สร้างฐานข้อมูล นำเข้าข้อมูลจากระบบเดิม และสร้างไอคอนบนเดสก์ท็อป",
      "เปิดระบบอัตโนมัติตอนเข้าเครื่อง และสำรองข้อมูลวันละ 2 ครั้ง (12:00 และ 17:30)",
      "แก้: กล้องสแกน QR และ GPS ถูกปิดกั้นโดยค่าความปลอดภัยของเว็บ",
    ],
  },
  {
    version: "80.0",
    date: "2026-11-30",
    title: "ระบบ HR รุ่นใหม่: ฐานข้อมูลกลาง หน้าตาใหม่",
    items: [
      "เปลี่ยนจากไฟล์ index.html + hr-data.json เป็นระบบเว็บพร้อมฐานข้อมูล PostgreSQL ทุกเครื่องในวงแลนใช้ข้อมูลชุดเดียวกันทันที",
      "หน้าตาใหม่: เมนูซ้ายแบ่งกลุ่ม งาน · บุคลากร · เวลาทำงาน · เงินเดือน · เอกสาร · รายงานและระบบ ค้นหาทุกอย่างด้วย Ctrl+K",
      "หน้า งานของฉัน รวมเรื่องที่รอคุณ เช่น OT และใบลารออนุมัติ ลืมลงเวลาออก ใบเซอร์ใกล้หมดอายุ",
      "สิทธิ์ตรวจที่เครื่องหลักทุกครั้ง ผู้อนุมัติต้องไม่ใช่คนขอ ประวัติการดำเนินการแก้ไขไม่ได้",
      "วันที่แสดงเป็นปี พ.ศ. เวลาแบบ 24 ชั่วโมง เหมือนระบบเดิม",
    ],
    db: true,
  },
];

/** Version shown in the sidebar and on the login page. */
export const APP_VERSION = RELEASES[0].version;
