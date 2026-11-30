import QRCode from "qrcode";
import { withApi } from "@/lib/api";
import { badgeOf } from "@/services/employee";

/** The badge QR as SVG (holds the secret key: HR, or the employee themself). Never cached. */
export const GET = withApi({}, async ({ actor, params }) => {
  const svg = await QRCode.toString(await badgeOf(actor, params.id), { type: "svg", errorCorrectionLevel: "M", margin: 1 });
  return new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "no-store, private" } });
});
