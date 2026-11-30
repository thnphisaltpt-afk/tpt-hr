import { z } from "zod";
import { withApi } from "@/lib/api";
import { resetUserPassword, updateUser, userSchema } from "@/services/user-admin";

export const PUT = withApi({ permission: "user:manage" }, async ({ actor, params, body }) => updateUser(actor, params.id, await body(userSchema)));

/** POST = reset password → { tempPassword } (shown once to the administrator). */
export const POST = withApi({ permission: "user:manage" }, async ({ actor, params, body }) => {
  const { tempPassword } = await body(z.object({ tempPassword: z.string().max(200).optional() }));
  return resetUserPassword(actor, params.id, tempPassword || undefined);
});
