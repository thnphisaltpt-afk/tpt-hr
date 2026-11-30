import { withApi } from "@/lib/api";
import { rebuildWorkChart } from "@/services/org";

export const POST = withApi({ permission: "org:write" }, async ({ actor }) => rebuildWorkChart(actor));
