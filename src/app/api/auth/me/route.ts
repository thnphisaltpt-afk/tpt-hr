import { withApi } from "@/lib/api";

export const GET = withApi({}, async ({ actor }) => ({
  id: actor.id,
  username: actor.username,
  fullName: actor.fullName,
  roles: actor.roles,
  permissions: [...actor.permissions].sort(),
}));
