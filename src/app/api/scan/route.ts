import { errorResponse, json } from "@/lib/api";
import { scanBadge, scanSchema } from "@/services/scan";

/**
 * A badge read at a registered scanner. Authenticated by the device token (header X-Scan-Device), not by a user
 * session: the kiosk at the entrance runs with nobody signed in.
 */
export async function POST(req: Request) {
  try {
    const input = scanSchema.parse(await req.json());
    return json(await scanBadge(req.headers.get("x-scan-device"), input));
  } catch (e) {
    return errorResponse(e);
  }
}
