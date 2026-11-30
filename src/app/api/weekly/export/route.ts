import { withApi } from "@/lib/api";
import { assertCan } from "@/lib/authz";
import { writeAudit } from "@/lib/audit";
import { csvResponse, toCsv, type CsvCell } from "@/lib/csv";
import { inTransaction } from "@/lib/db";
import { weekLabel } from "@/lib/week";
import { EXPENSE_TYPE_LABEL } from "@/services/expense";
import { loadWeekly } from "@/services/weekly-view";

/** GET /api/weekly/export?week=YYYY-MM-DD → the week's summary figures, then every expense line (UTF-8 BOM CSV). */
export const GET = withApi({ permission: "report:export" }, async ({ actor, query }) => {
  assertCan(actor, "report:read", "ดูสรุปประจำสัปดาห์");
  const d = await loadWeekly(actor, query.get("week"));
  const rows: CsvCell[][] = [
    ["สรุปประจำสัปดาห์", weekLabel(d.w), null, null, null, null],
    ["ใบเบิก (ใบ)", d.cur.requisitions, "สัปดาห์ก่อน", d.before.requisitions, null, null],
    ["งานซ่อมแจ้งใหม่ (งาน)", d.cur.repairsNew, "สัปดาห์ก่อน", d.before.repairsNew, null, null],
    ["งานซ่อมปิดได้ (งาน)", d.cur.repairsClosed, "สัปดาห์ก่อน", d.before.repairsClosed, null, null],
    ["เบิกรถ (เที่ยว)", d.detail.fleet.trips, "ระยะทาง (กม.)", d.detail.fleet.km, "น้ำมัน (ลิตร)", d.detail.fleet.litres],
    ...d.open.map((o) => [`ค้าง: ${o.label}`, o.count, null, null, null, null]),
  ];
  if (d.money) {
    rows.push(["ค่าใช้จ่ายรวม (บาท)", d.cur.expense.total, "สัปดาห์ก่อน", d.before.expense.total, null, null], [], ["วันที่", "ประเภท", "เลขที่เอกสาร", "เอกสารอ้างอิง", "รายละเอียด", "ยอดเงิน"]);
    for (const l of d.cur.expense.lines) rows.push([l.date.toISOString(), EXPENSE_TYPE_LABEL[l.type], l.docNo, l.refDocNo, l.description, Number(l.amount)]);
  }
  const body = toCsv(["หัวข้อ", "ค่า", "", "", "", ""], rows);
  await inTransaction((tx) => writeAudit(tx, actor, { action: "EXPORT", module: "report", refDocNo: `weekly-${d.w.key}`, note: "ส่งออกสรุปประจำสัปดาห์" }));
  return csvResponse(`weekly-${d.w.key}.csv`, body);
});
