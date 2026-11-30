import { withApi } from "@/lib/api";
import { cellSchema, setCell } from "@/services/attendance";

/** Set one cell of the monthly attendance table. */
export const POST = withApi({}, async ({ actor, body }) => setCell(actor, await body(cellSchema)));
