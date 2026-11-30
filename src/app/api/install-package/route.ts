import { withApi } from "@/lib/api";
import { buildInstallPackage } from "@/services/install-package";

/** Install package (program + fresh backup) for moving the main server; administrators only, audited. */
export const GET = withApi({ permission: "backup:manage" }, async ({ actor }) => {
  const { fileName, zip } = await buildInstallPackage(actor);
  return new Response(new Uint8Array(zip), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${fileName}"`,
      "content-length": String(zip.length),
      "cache-control": "no-store",
    },
  });
});
