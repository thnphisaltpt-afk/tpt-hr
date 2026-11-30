import { z } from "zod";
import { clientIp, errorResponse, json } from "@/lib/api";
import { login, sessionCookie } from "@/lib/auth/session";

const schema = z.object({ username: z.string().trim().min(1).max(100), password: z.string().min(1).max(200) });

export async function POST(req: Request) {
  try {
    const { username, password } = schema.parse(await req.json().catch(() => ({})));
    const { token, expiresAt, fullName } = await login(username, password, { ip: clientIp(req), userAgent: req.headers.get("user-agent") });
    // The name lets the sign-in intro greet the user before the first page loads.
    return json({ ok: true, expiresAt, fullName }, 200, { "set-cookie": sessionCookie(token, expiresAt) });
  } catch (e) {
    return errorResponse(e);
  }
}
