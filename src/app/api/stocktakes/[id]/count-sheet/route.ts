import { withApi } from "@/lib/api";
import { invalid } from "@/lib/errors";
import { countSheet, importCounts } from "@/services/stocktake-sheet";

/** GET → the count sheet (.xlsx) of this stocktake. */
export const GET = withApi({ permission: "stocktake:read" }, async ({ actor, params }) => {
  const { docNo, file } = await countSheet(actor, params.id);
  return new Response(new Uint8Array(file), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${encodeURIComponent(`count-${docNo}.xlsx`)}"`,
      "cache-control": "no-store",
    },
  });
});

/** POST multipart (file) → record the counts from the filled-in sheet. */
export const POST = withApi({ permission: "stocktake:count" }, async ({ actor, params, req }) => {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw invalid("กรุณาเลือกไฟล์ Excel (.xlsx)");
  if (file.size > 5 * 1024 * 1024) throw invalid("ไฟล์ใหญ่เกิน 5 MB");
  if (!/\.xlsx$/i.test(file.name)) throw invalid("รองรับเฉพาะไฟล์ .xlsx");
  return importCounts(actor, params.id, Buffer.from(await file.arrayBuffer()));
});
