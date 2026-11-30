import { clientIp, errorResponse, json, readCookie } from "@/lib/api";
import { actorFromToken, clearSessionCookie, logout, SESSION_COOKIE } from "@/lib/auth/session";

export async function POST(req: Request) {
  try {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) await logout(token, await actorFromToken(token, { ip: clientIp(req), userAgent: req.headers.get("user-agent") }));
    return json({ ok: true }, 200, { "set-cookie": clearSessionCookie() });
  } catch (e) {
    return errorResponse(e);
  }
}
