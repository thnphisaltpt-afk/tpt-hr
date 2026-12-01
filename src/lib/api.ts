import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { ZodError, type ZodType } from "zod";
import { prisma } from "./db";
import type { Actor } from "./authz";
import { assertCan } from "./authz";
import { AppError, unauthorized } from "./errors";
import type { Permission } from "./permissions";
import { actorFromToken, SESSION_COOKIE } from "./auth/session";
import { monthRange } from "./time";

export interface ApiContext {
  req: Request;
  actor: Actor;
  params: Record<string, string>;
  /** Parse and validate the JSON body. */
  body<T>(schema: ZodType<T>): Promise<T>;
  query: URLSearchParams;
}

interface ApiOptions {
  /** Required permission(s); all must be held. Omit for "any signed-in user" (services still check). */
  permission?: Permission | Permission[];
}

const PASSWORD_CHANGE_PATHS = new Set(["/api/auth/password", "/api/auth/me", "/api/auth/logout"]);

type RouteContext ={ params: Promise<Record<string, string>> };
type Handler = (ctx: ApiContext) => Promise<unknown>;

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

export const clientIp = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? req.headers.get("x-real-ip") ?? null;

/** Every API answer is live data: never stored by the browser or a proxy (no-store), so a re-read is always fresh. */
export const json = (data: unknown, status = 200, headers?: HeadersInit) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

/**
 * Every API route goes through this wrapper:
 *   session → permission → (idempotency) → handler → uniform error mapping.
 * Mutating requests may send an `Idempotency-Key` header; a repeated key returns the first response
 * instead of executing again (SRS 6.7 "ป้องกันการส่งคำขอซ้ำในระดับ API").
 */
export function withApi(options: ApiOptions, handler: Handler) {
  return async (req: Request, routeCtx: RouteContext): Promise<Response> => {
    const requestId = randomUUID();
    try {
      const meta = { ip: clientIp(req), userAgent: req.headers.get("user-agent") };
      const actor = await actorFromToken(readCookie(req, SESSION_COOKIE), meta);
      if (!actor) throw unauthorized();
      const perms = options.permission ? [options.permission].flat() : [];
      // After an admin password reset, nothing but changing the password is allowed — enforced here, not just in the UI.
      if (actor.mustChangePassword && !PASSWORD_CHANGE_PATHS.has(new URL(req.url).pathname)) {
        throw new AppError("PASSWORD_CHANGE_REQUIRED", "กรุณาเปลี่ยนรหัสผ่านชั่วคราวก่อนใช้งาน", 403);
      }
      for (const p of perms) assertCan(actor, p);

      const params = (await routeCtx?.params) ?? {};
      const ctx: ApiContext = {
        req,
        actor,
        params,
        query: new URL(req.url).searchParams,
        async body<T>(schema: ZodType<T>) {
          let raw: unknown;
          try {
            raw = await req.json();
          } catch {
            throw new AppError("BAD_JSON", "รูปแบบข้อมูลไม่ถูกต้อง", 400);
          }
          return schema.parse(raw);
        },
      };

      const idemKey = req.method !== "GET" ? req.headers.get("idempotency-key") : null;
      if (!idemKey) return toResponse(await handler(ctx));
      return await runIdempotent(idemKey, actor.id, `${req.method} ${new URL(req.url).pathname}`, () => handler(ctx));
    } catch (err) {
      return errorResponse(err, requestId);
    }
  };
}

function toResponse(result: unknown): Response {
  return result instanceof Response ? result : json(result ?? { ok: true });
}

async function runIdempotent(key: string, userId: string, route: string, run: () => Promise<unknown>): Promise<Response> {
  // Claim the key first (statusCode 0 = in progress). The primary key makes the claim atomic.
  try {
    await prisma.idempotencyKey.create({ data: { key, userId, route, statusCode: 0, response: {} } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const prev = await prisma.idempotencyKey.findUnique({ where: { key } });
      if (!prev || prev.userId !== userId || prev.route !== route) {
        throw new AppError("IDEMPOTENCY_KEY_REUSED", "รหัสคำขอนี้ถูกใช้กับรายการอื่นแล้ว", 422);
      }
      if (prev.statusCode === 0) throw new AppError("REQUEST_IN_PROGRESS", "คำขอนี้กำลังดำเนินการอยู่ กรุณารอสักครู่", 409);
      return json(prev.response, prev.statusCode, { "idempotent-replay": "true" });
    }
    throw e;
  }
  try {
    const result = await run();
    const body = result instanceof Response ? await result.clone().json().catch(() => ({ ok: true })) : (result ?? { ok: true });
    const status = result instanceof Response ? result.status : 200;
    await prisma.idempotencyKey.update({ where: { key }, data: { statusCode: status, response: body as Prisma.InputJsonValue } });
    return result instanceof Response ? result : json(body, status);
  } catch (e) {
    // Failed requests release the key so the user can fix the input and retry.
    await prisma.idempotencyKey.delete({ where: { key } }).catch(() => undefined);
    throw e;
  }
}

export function errorResponse(err: unknown, requestId: string = randomUUID()): Response {
  if (err instanceof AppError) {
    return json({ error: { code: err.code, message: err.message, details: err.details } }, err.status);
  }
  if (err instanceof ZodError) {
    return json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบช่องที่ระบุ",
          details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      },
      400,
    );
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") return json({ error: { code: "DUPLICATE", message: "ข้อมูลนี้มีอยู่ในระบบแล้ว (รหัสซ้ำ)" } }, 409);
    if (err.code === "P2003") return json({ error: { code: "IN_USE", message: "ไม่สามารถลบได้ เนื่องจากมีรายการอื่นอ้างอิงอยู่" } }, 409);
    if (err.code === "P2025") return json({ error: { code: "NOT_FOUND", message: "ไม่พบข้อมูล" } }, 404);
  }
  // Never leak internals; log with a correlation id instead (SRS 21.6, 21.11).
  console.error(`[api] ${requestId}`, err);
  return json({ error: { code: "INTERNAL_ERROR", message: "เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่หรือติดต่อผู้ดูแล", requestId } }, 500);
}

/** Server-side pagination (SRS 21.10). */
export function paging(query: URLSearchParams) {
  const page = Math.max(1, Number(query.get("page") ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.get("pageSize") ?? 20) || 20));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

/**
 * Date-range filter from either ?year=&month= (company timezone) or ?from=&to= (inclusive dates).
 * Filters on the transaction's own date, never on "today" (SRS 18.3).
 */
export function dateRange(query: URLSearchParams): { gte: Date; lt: Date } | undefined {
  const year = Number(query.get("year"));
  const month = Number(query.get("month"));
  if (year && month) {
    if (month < 1 || month > 12) throw new AppError("VALIDATION_ERROR", "เดือนไม่ถูกต้อง", 400);
    const { start, end } = monthRange(year, month);
    return { gte: start, lt: end };
  }
  const from = query.get("from");
  const to = query.get("to");
  if (from || to) {
    const gte = from ? new Date(`${from}T00:00:00+07:00`) : new Date(0);
    const lt = to ? new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000) : new Date(8.64e15);
    if (Number.isNaN(gte.getTime()) || Number.isNaN(lt.getTime())) throw new AppError("VALIDATION_ERROR", "รูปแบบวันที่ไม่ถูกต้อง", 400);
    return { gte, lt };
  }
  return undefined;
}

export const paged = <T>(items: T[], total: number, p: { page: number; pageSize: number }) => ({
  items,
  page: p.page,
  pageSize: p.pageSize,
  total,
  totalPages: Math.max(1, Math.ceil(total / p.pageSize)),
});

type Action = { permission?: Permission; run: (ctx: ApiContext) => Promise<unknown> };

/** POST /api/<doc>/[id]/[action] dispatcher. Unknown actions are 404. */
export function actionRoute(actions: Record<string, Action>) {
  return withApi({}, async (ctx) => {
    const action = Object.hasOwn(actions, ctx.params.action) ? actions[ctx.params.action] : undefined;
    if (!action) throw new AppError("NOT_FOUND", "ไม่พบคำสั่งที่ต้องการ", 404);
    if (action.permission) assertCan(ctx.actor, action.permission);
    return action.run(ctx);
  });
}
