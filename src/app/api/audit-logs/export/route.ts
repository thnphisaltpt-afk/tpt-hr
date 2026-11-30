import { withApi } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { csvResponse, toCsv } from "@/lib/csv";
import { inTransaction, prisma } from "@/lib/db";
import { csvValue } from "@/services/reports";
import { AUDIT_ACTION_LABEL, AUDIT_MODULE_LABEL, auditWhere } from "@/services/audit-log";

const LIMIT = 20_000;

/** CSV of the audit trail with the page's filters. Exporting is itself audit-logged (SRS 15.3). */
export const GET = withApi({ permission: ["audit:read", "report:export"] }, async ({ actor, query }) => {
  const rows = await prisma.auditLog.findMany({ where: auditWhere(query), orderBy: { createdAt: "asc" }, take: LIMIT });
  const body = toCsv(
    ["วันเวลา", "ผู้ดำเนินการ", "กิจกรรม", "โมดูล", "เลขที่อ้างอิง", "หมายเหตุ", "ค่าเดิม", "ค่าใหม่", "IP"],
    rows.map((l) => [
      csvValue("datetime", l.createdAt),
      l.actorName,
      AUDIT_ACTION_LABEL[l.action] ?? l.action,
      AUDIT_MODULE_LABEL[l.module] ?? l.module,
      l.refDocNo,
      l.note,
      l.oldValue == null ? null : JSON.stringify(l.oldValue),
      l.newValue == null ? null : JSON.stringify(l.newValue),
      l.ip,
    ]),
  );
  await inTransaction((tx) => writeAudit(tx, actor, { action: "EXPORT", module: "report", refDocNo: "audit-logs", newValue: { filters: Object.fromEntries(query), rows: rows.length } }));
  return csvResponse("audit-logs.csv", body);
});
