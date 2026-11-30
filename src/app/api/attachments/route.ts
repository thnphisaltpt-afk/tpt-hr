import { withApi } from "@/lib/api";
import { invalid } from "@/lib/errors";
import { MAX_UPLOAD_BYTES } from "@/lib/storage";
import { uploadAttachment } from "@/services/attachment";

/** multipart/form-data: file, module, refId, kind. Type and size are checked server-side on the bytes. */
export const POST = withApi({}, async ({ actor, req }) => {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) throw invalid("กรุณาเลือกไฟล์");
  if (file.size > MAX_UPLOAD_BYTES) throw invalid("ไฟล์มีขนาดเกิน 10 MB");
  const att = await uploadAttachment(
    actor,
    { module: String(form.get("module")) as "employee" | "org_node" | "training" | "warning" | "company", refId: String(form.get("refId") ?? ""), kind: String(form.get("kind") ?? "") },
    { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) },
  );
  return { id: att.id, fileName: att.fileName, mimeType: att.mimeType, kind: att.kind };
});
