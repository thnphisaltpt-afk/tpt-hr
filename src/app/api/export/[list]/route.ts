import { withApi } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { inTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { tzParts } from "@/lib/time";
import { exportList, LIST_EXPORTS } from "@/services/list-export";

/** GET /api/export/<list>?<the page's filters> → the list as .xlsx (C10). Audit-logged like report exports. */
export const GET = withApi({}, async ({ actor, params, query }) => {
  if (!Object.hasOwn(LIST_EXPORTS, params.list)) throw new AppError("NOT_FOUND", "ไม่พบรายการ", 404);
  const out = await exportList(actor, params.list, query);
  await inTransaction((tx) =>
    writeAudit(tx, actor, {
      action: "EXPORT",
      module: "export",
      refDocNo: out.title,
      newValue: { filters: Object.fromEntries(query), rows: out.count, truncated: out.truncated },
    }),
  );
  const { year, month, day } = tzParts(new Date());
  const name = `${params.list}-${year}${String(month).padStart(2, "0")}${String(day).padStart(2, "0")}.xlsx`;
  return new Response(new Uint8Array(out.file), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
});
