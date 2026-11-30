import { prisma } from "@/lib/db";
import { readStoredFile } from "@/lib/storage";

/**
 * The website logo, public on purpose: the login page and browser tab icon show it before anyone signs in.
 * Serves only the one attachment chosen as the site logo in Settings, never any other file.
 */
export async function GET() {
  const company = await prisma.companySetting.findUnique({ where: { id: 1 }, select: { siteLogoId: true } });
  const att = company?.siteLogoId ? await prisma.attachment.findFirst({ where: { id: company.siteLogoId, module: "company", kind: "site_logo" } }) : null;
  if (!att) return new Response("not found", { status: 404 });
  const bytes = await readStoredFile(att.storageKey).catch(() => null);
  if (!bytes) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": att.mimeType, "x-content-type-options": "nosniff", "cache-control": "public, max-age=300" },
  });
}
