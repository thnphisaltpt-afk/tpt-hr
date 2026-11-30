import { withApi } from "@/lib/api";
import { createUser, createUserSchema } from "@/services/user-admin";

export const POST = withApi({ permission: "user:manage" }, async ({ actor, body }) => createUser(actor, await body(createUserSchema)));
