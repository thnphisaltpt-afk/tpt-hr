import { withApi } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { csvResponse, toCsv } from "@/lib/csv";
import { inTransaction } from "@/lib/db";
import { invalid } from "@/lib/errors";
import { periodLabel, type Part } from "@/lib/payroll";
import { payroll } from "@/services/payroll";

/** CSV (Excel, Thai) of a period's pay: ?month=YYYY-MM&part=0|1|2&kind=pay|sso. Exporting is audit-logged. */
export const GET = withApi({ permission: ["payroll:read", "report:export"] }, async ({ actor, query }) => {
  const month = query.get("month") ?? "";
  const part = Number(query.get("part") ?? 0) as Part;
  const kind = query.get("kind") === "sso" ? "sso" : "pay";
  if (!/^\d{4}-\d{2}$/.test(month) || ![0, 1, 2].includes(part)) throw invalid("เดือนหรืองวดไม่ถูกต้อง");
  const rows = (await payroll(month, kind === "sso" ? 0 : part)).filter((r) => r.pay.gross > 0 || r.pay.days > 0);
  const n = (v: number) => Math.round(v * 100) / 100;
  const body =
    kind === "sso"
      ? toCsv(
          ["รหัส", "ชื่อ-นามสกุล", "ค่าจ้างที่ใช้คำนวณ", "เงินสมทบลูกจ้าง", "เงินสมทบนายจ้าง", "รวมนำส่ง"],
          rows.filter((r) => r.pay.sso > 0).map((r) => [r.employee.code, r.employee.fullName, n(r.pay.gross - r.pay.otAmt), r.pay.sso, r.pay.sso, r.pay.sso * 2]),
        )
      : toCsv(
          ["รหัส", "ชื่อ-นามสกุล", "ประเภท", "วันมาทำงาน", "แรง", "ค่าแรง/เงินเดือน", "OT", "เบี้ยเลี้ยง+ค่าตำแหน่ง", "เบี้ยขยัน", "รวมรายได้", "ประกันสังคม", "ภาษี", "กองทุน", "หักเงินเบิก", "หักอื่น", "จ่ายคืน", "สุทธิ", "แก้ไขด้วยมือ"],
          rows.map((r) => [r.employee.code, r.employee.fullName, r.employee.payType === "MONTHLY" ? "รายเดือน" : "รายวัน", r.pay.days, n(r.pay.reg + r.pay.x3), r.pay.base, r.pay.otAmt, r.pay.allow, r.pay.dil, n(r.pay.gross), r.pay.sso, r.pay.tax, r.pay.fund, r.pay.advDed, r.pay.oth, r.pay.reimb, n(r.pay.net), r.pay.overridden.join(" ")]),
        );
  await inTransaction((tx) => writeAudit(tx, actor, { action: "EXPORT", module: "payroll", refDocNo: `${month}|${part} ${kind}`, newValue: { rows: rows.length } }));
  return csvResponse(`${kind === "sso" ? "ประกันสังคม" : "เงินเดือน"}-${month}-${periodLabel(month, part)}.csv`, body);
});
