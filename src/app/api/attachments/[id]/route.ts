import { withApi } from "@/lib/api";
import { readStoredFile } from "@/lib/storage";
import { deleteAttachment, getAttachmentForRead } from "@/services/attachment";

/** Files are served only through this permission-checked route, never as public static files. */
export const GET = withApi({}, async ({ actor, params }) => {
  const att = await getAttachmentForRead(actor, params.id);
  const bytes = await readStoredFile(att.storageKey);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": att.mimeType,
      "content-length": String(bytes.length),
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(att.fileName)}`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=3600",
    },
  });
});

export const DELETE = withApi({}, async ({ actor, params }) => {
  await deleteAttachment(actor, params.id);
  return { ok: true };
});
