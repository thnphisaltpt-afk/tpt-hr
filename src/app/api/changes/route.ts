import { withApi } from "@/lib/api";
import { changeStamp } from "@/services/changes";

/** GET → { stamp, unread }. The stamp changes whenever any data in the system changes (see services/changes.ts). */
export const GET = withApi({}, async ({ actor }) => changeStamp(actor));
