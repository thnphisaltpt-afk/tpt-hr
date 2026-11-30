import { withApi } from "@/lib/api";
import { assertCan } from "@/lib/authz";
import { writeAudit } from "@/lib/audit";
import { toCsv, csvResponse } from "@/lib/csv";
import { inTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { tzParts } from "@/lib/time";
import { csvValue, findReport, parseReportFilters, REPORT_ROW_LIMIT, totalsRow } from "@/services/reports";

/**
 * GET /api/reports/:key/export?<same filters as the screen> → CSV (UTF-8 BOM).
 * Needs the report's own permission plus report:export; every export is audit-logged (SRS 15.3).
 */
export const GET = withApi({ permission: "report:export" }, async ({ actor, params, query }) => {
  const def = findReport(params.key);
  if (!def) throw new AppError("NOT_FOUND", "ไม่พบรายงาน", 404);
  assertCan(actor, def.permission, "ดูรายงานนี้");
  const filters = parseReportFilters(query);
  const rows = await def.run(filters, REPORT_ROW_LIMIT + 1);
  const truncated = rows.length > REPORT_ROW_LIMIT;
  const data = rows.slice(0, REPORT_ROW_LIMIT);
  const total = totalsRow(def, data);
  const totalLabel = truncated ? "รวมเฉพาะรายการที่ส่งออก" : "รวม";
  const body = toCsv(
    def.columns.map((c) => c.header),
    [
      ...data.map((r) => r.map((v, i) => csvValue(def.columns[i].kind, v))),
      ...(total ? [total.map((v, i) => (i === 0 ? totalLabel : csvValue(def.columns[i].kind, v)))] : []),
      ...(truncated ? [[`* แสดง ${REPORT_ROW_LIMIT.toLocaleString()} แถวแรก กรุณาใช้ตัวกรองให้แคบลง`]] : []),
    ],
  );
  await inTransaction((tx) =>
    writeAudit(tx, actor, { action: "EXPORT", module: "report", refDocNo: def.key, newValue: { filters: Object.fromEntries(query), rows: data.length, truncated } }),
  );
  const { year, month, day } = tzParts(new Date());
  return csvResponse(`${def.key}-${year}${String(month).padStart(2, "0")}${String(day).padStart(2, "0")}.csv`, body);
});
