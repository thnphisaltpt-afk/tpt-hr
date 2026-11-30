import { withApi } from "@/lib/api";
import { invalid } from "@/lib/errors";
import { suggestedLevel } from "@/lib/warning";
import { lettersInPastYear } from "@/services/warning";

/** GET ?employeeId&date → letters in force in the past year and the level to issue next (old wAuto). */
export const GET = withApi({ permission: "warning:write" }, async ({ req }) => {
  const u = new URL(req.url);
  const id = u.searchParams.get("employeeId");
  const date = u.searchParams.get("date") ?? "";
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw invalid("ข้อมูลไม่ครบ");
  const count = await lettersInPastYear(id, date);
  return { count, level: suggestedLevel(count) };
});
