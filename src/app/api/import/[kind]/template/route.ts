import { withApi } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { inTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { tzParts } from "@/lib/time";
import { importTemplate, IMPORT_KINDS, isImportKind } from "@/services/import";

/** GET → the Excel template for this kind, pre-filled with the current records (so it is also an export). */
export const GET = withApi({}, async ({ actor, params }) => {
  if (!isImportKind(params.kind))
    throw new AppError("NOT_FOUND", "ไม่พบประเภทข้อมูล", 404);
  const file = await importTemplate(actor, params.kind);
  await inTransaction((tx) =>
    writeAudit(tx, actor, {
      action: "EXPORT",
      module: "import",
      refDocNo: `แบบฟอร์ม${IMPORT_KINDS[params.kind as "materials"].title}`,
    }),
  );
  const { year, month, day } = tzParts(new Date());
  const name = `${params.kind}-template-${year}${String(month).padStart(2, "0")}${String(day).padStart(2, "0")}.xlsx`;
  return new Response(new Uint8Array(file), {
    headers: {
      "content-type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
});
