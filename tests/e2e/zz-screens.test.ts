import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Opens every main screen in headless Chrome after the other e2e files have filled the database, and fails on
 * console errors. With SCREENSHOT_DIR set, saves a PNG of each screen for a visual check.
 */
const exe = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((b) => existsSync(b));
const base = () => process.env.E2E_BASE_URL!;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SCREENS = [
  "/dashboard", "/equipment", "/equipment/new", "/maintenance", "/materials", "/stocktakes", "/requisitions", "/jobs", "/loans",
  "/material-returns", "/vehicles", "/vehicle-trips", "/vehicle-trips/fuel", "/purchase-orders", "/reports", "/expenses",
  "/notifications", "/audit-logs", "/settings", "/settings/master-data", "/settings/document-codes", "/settings/data-cleanup",
  "/settings/users", "/settings/roles", "/settings/backup", "/settings/guide", "/profile",
];

describe.skipIf(!exe)("every screen in a real browser", () => {
  let chrome: ChildProcess;
  let dir: string;
  let ws: WebSocket;
  let id = 0;
  const pending = new Map<number, (v: { result?: Record<string, unknown> }) => void>();
  const errors: string[] = [];
  const send = (method: string, params: Record<string, unknown> = {}) => {
    const n = ++id;
    ws.send(JSON.stringify({ id: n, method, params }));
    return new Promise<{ result?: Record<string, unknown> }>((r) => pending.set(n, r));
  };
  const evaluate = async <T,>(expression: string) => ((await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.result as { value: T })?.value;

  beforeAll(async () => {
    const res = await fetch(`${base()}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "admin", password: process.env.E2E_PASSWORD }) });
    const token = (res.headers.get("set-cookie") ?? "").split(";")[0].split("=")[1];
    dir = mkdtempSync(path.join(os.tmpdir(), "em-chrome-"));
    chrome = spawn(exe!, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run", "--window-size=1366,900", "about:blank"], { stdio: "ignore" });
    const portFile = path.join(dir, "DevToolsActivePort");
    for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
    const port = readFileSync(portFile, "utf8").split("\n")[0];
    const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
    ws = new WebSocket(targets.find((t) => t.type === "page")!.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.id && pending.has(m.id)) pending.get(m.id)!(m);
      if (m.method === "Runtime.exceptionThrown") errors.push(String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text).slice(0, 200));
      if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(String(m.params.args?.[0]?.value ?? m.params.args?.[0]?.description).slice(0, 200));
    };
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: Number(process.env.SCREEN_WIDTH ?? 1366), height: 900, deviceScaleFactor: 1, mobile: Number(process.env.SCREEN_WIDTH ?? 1366) < 768 });
    await send("Network.setCookie", { name: "em_session", value: token, url: base(), path: "/" });
  }, 60_000);

  afterAll(() => {
    chrome?.kill();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* profile still locked for a moment */
    }
  });

  it("each screen loads, shows its title, and logs no errors", async () => {
    const out = process.env.SCREENSHOT_DIR;
    if (out) mkdirSync(out, { recursive: true });
    const failed: string[] = [];
    for (const p of SCREENS) {
      errors.length = 0;
      await send("Page.navigate", { url: base() + p });
      for (let i = 0; i < 100 && (await evaluate<string>("document.readyState")) !== "complete"; i++) await sleep(100);
      await sleep(700);
      const h1 = await evaluate<string>("document.querySelector('main h1')?.textContent ?? ''");
      if (!h1 || errors.length) failed.push(`${p}: h1=${JSON.stringify(h1)} errors=${errors.join(" | ")}`);
      if (out) {
        const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
        writeFileSync(path.join(out, p.slice(1).replace(/\//g, "_") + ".png"), Buffer.from(String(shot.result?.data), "base64"));
      }
    }
    expect(failed).toEqual([]);
  }, 180_000);
});
