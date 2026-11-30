/**
 * Release history, newest first. The first entry is the version shown in the sidebar and on the login page.
 * Every update that goes live adds one entry at the top (bump the number after the dot: 70.0 → 70.1).
 * Numbering continues the old single-file HR app (v69.3 → v70.0). `db` = the update changed the database structure.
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
    version: "70.0",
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
