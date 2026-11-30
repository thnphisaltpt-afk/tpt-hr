import { withApi } from "@/lib/api";
import { AppError, invalid } from "@/lib/errors";
import { applyImport, isImportKind, previewImport } from "@/services/import";

const MAX_BYTES = 5 * 1024 * 1024;

/** multipart/form-data: file (.xlsx) and mode = "preview" (nothing saved) or "apply" (saved in one transaction). */
export const POST = withApi({}, async ({ actor, params, req }) => {
  if (!isImportKind(params.kind))
    throw new AppError("NOT_FOUND", "ไม่พบประเภทข้อมูล", 404);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw invalid("กรุณาเลือกไฟล์ Excel (.xlsx)");
  if (file.size > MAX_BYTES) throw invalid("ไฟล์ใหญ่เกิน 5 MB");
  if (!/\.xlsx$/i.test(file.name))
    throw invalid(
      "รองรับเฉพาะไฟล์ .xlsx (ใน Excel เลือก บันทึกเป็น → Excel Workbook)",
    );
  const bytes = Buffer.from(await file.arrayBuffer());
  return form!.get("mode") === "apply"
    ? applyImport(actor, params.kind, bytes)
    : previewImport(actor, params.kind, bytes);
});
