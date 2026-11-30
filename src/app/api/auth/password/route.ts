import { z } from "zod";
import { withApi } from "@/lib/api";
import { changePassword } from "@/lib/auth/session";

const schema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(1).max(200) });

export const POST = withApi({}, async ({ actor, body }) => {
  const { currentPassword, newPassword } = await body(schema);
  await changePassword(actor, currentPassword, newPassword);
  return { ok: true };
});
