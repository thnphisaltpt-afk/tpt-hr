import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Actor } from "../authz";
import { can } from "../authz";
import type { Permission } from "../permissions";
import { actorFromToken, SESSION_COOKIE } from "./session";

/** Current user for Server Components; cached per request. */
export const getCurrentActor = cache(async (): Promise<Actor | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const h = await headers();
  return actorFromToken(token, { ip: h.get("x-forwarded-for")?.split(",")[0] ?? null, userAgent: h.get("user-agent") });
});

/** Use at the top of every protected page. Redirects to login, or to /forbidden when lacking a permission. */
export async function requireActor(permission?: Permission): Promise<Actor> {
  const actor = await getCurrentActor();
  if (!actor) redirect("/login");
  if (permission && !can(actor, permission)) redirect("/forbidden");
  return actor;
}
