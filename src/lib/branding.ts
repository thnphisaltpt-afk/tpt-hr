import { cache } from "react";
import { prisma } from "@/lib/db";

export const DEFAULT_SITE_NAME = "ระบบ HR TPT";

/** Website name and logo from Settings (once per request). `logoUrl` carries the logo id so a new logo is not served from cache. */
export const getBranding = cache(async () => {
  const c = await prisma.companySetting.findUnique({ where: { id: 1 }, select: { siteName: true, siteLogoId: true } }).catch(() => null);
  return { name: c?.siteName?.trim() || DEFAULT_SITE_NAME, logoUrl: c?.siteLogoId ? `/api/site-logo?v=${c.siteLogoId}` : null };
});
