import { randomUUID } from "node:crypto";

const base = () => process.env.E2E_BASE_URL!;

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(`${status} ${code}: ${message}`);
  }
}

/** One signed-in user talking to the running server over HTTP (cookie jar of one cookie). */
export class Client {
  private cookie = "";
  constructor(public username: string) {}

  static async login(username: string, password = process.env.E2E_PASSWORD!) {
    const c = new Client(username);
    const res = await fetch(`${base()}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) throw new HttpError(res.status, "LOGIN", await res.text());
    c.cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
    return c;
  }

  /** Raw request; returns the Response (no redirects followed, so auth redirects stay visible). */
  async raw(path: string, init: { method?: string; body?: unknown; idempotencyKey?: string | null } = {}) {
    const method = init.method ?? (init.body === undefined ? "GET" : "POST");
    return fetch(`${base()}${path}`, {
      method,
      redirect: "manual",
      headers: {
        cookie: this.cookie,
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(method !== "GET" && init.idempotencyKey !== null ? { "idempotency-key": init.idempotencyKey ?? randomUUID() } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  }

  async json<T = any>(path: string, init: { method?: string; body?: unknown; idempotencyKey?: string | null } = {}): Promise<T> {
    const res = await this.raw(path, init);
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new HttpError(res.status, data?.error?.code ?? "HTTP", data?.error?.message ?? res.statusText, data?.error?.details);
    return data as T;
  }

  post = <T = any>(path: string, body: unknown = {}, idempotencyKey?: string) => this.json<T>(path, { body, idempotencyKey });
  patch = <T = any>(path: string, body: unknown) => this.json<T>(path, { method: "PATCH", body });
  get = <T = any>(path: string) => this.json<T>(path);

  /** Server-rendered page HTML, following no redirects. */
  async page(path: string) {
    const res = await this.raw(path);
    return { status: res.status, location: res.headers.get("location"), html: await res.text() };
  }
}

/** Expect a call to fail with this HTTP status (and optionally code). */
export async function rejects(p: Promise<unknown>, status: number, code?: string) {
  try {
    await p;
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    if (e.status !== status || (code && e.code !== code)) throw new Error(`expected ${status}${code ? " " + code : ""}, got ${e.message}`);
    return e;
  }
  throw new Error(`expected HTTP ${status}, but the call succeeded`);
}
