import { withApi } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { csvResponse, toCsv } from "@/lib/csv";
import { inTransaction } from "@/lib/db";
import { runReport } from "@/services/reports";

/** CSV (Excel, Thai) of one report: ?month=YYYY-MM | ?year=YYYY. Exporting is audit-logged. */
export const GET = withApi({ permission: "report:export" }, async ({ actor, params, query }) => {
  const r = await runReport(actor, params.key, { month: query.get("month") ?? undefined, year: Number(query.get("year")) || undefined });
  const body = toCsv(r.columns.map((c) => c.header), [...r.rows, ...(r.totals ? [r.totals] : [])]);
  await inTransaction((tx) => writeAudit(tx, actor, { action: "EXPORT", module: "report", refDocNo: `${params.key} ${r.subtitle}`, newValue: { rows: r.rows.length } }));
  return csvResponse(`${r.title}-${r.subtitle}.csv`, body);
});
