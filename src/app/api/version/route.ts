import { RELEASES } from "@/lib/version";

/** Public: the running version (the update screen polls it while the system restarts). */
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ version: RELEASES[0].version }, { headers: { "cache-control": "no-store" } });
}
