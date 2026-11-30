import { withApi } from "@/lib/api";
import { deviceSchema, registerDevice } from "@/services/scan";

export const POST = withApi({ permission: "time:devices" }, async ({ actor, body }) => registerDevice(actor, await body(deviceSchema)));
