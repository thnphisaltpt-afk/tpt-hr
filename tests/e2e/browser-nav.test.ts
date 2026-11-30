import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Client-side navigation in a real (headless) Chrome against the production build: a page can render fine
 * over HTTP yet never finish rendering after a menu click. Skipped when no Chrome/Edge is installed.
 */
const BROWSERS = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];
const exe = BROWSERS.find((b) => existsSync(b));
const base = () => process.env.E2E_BASE_URL!;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Page {
  private id = 0;
  private pending = new Map<number, (v: { result?: unknown; error?: unknown }) => void>();
  constructor(private ws: WebSocket) {
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.id && this.pending.has(m.id)) this.pending.get(m.id)!(m);
    };
  }
  send(method: string, params: Record<string, unknown> = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise<{ result?: { result?: { value?: unknown } } }>((resolve) => this.pending.set(id, resolve as never));
  }
  async eval<T>(expression: string): Promise<T> {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    return r.result?.result?.value as T;
  }
  async goto(url: string) {
    await this.send("Page.navigate", { url });
    for (let i = 0; i < 100 && (await this.eval<string>("document.readyState")) !== "complete"; i++) await sleep(100);
    await sleep(800); // hydration
  }
  /** Click a menu link and wait until the URL and a marker element show the new page. */
  async clickAndWait(href: string, marker: string, timeoutMs = 8000) {
    await this.eval(`document.querySelector('a[href="${href}"]').click()`);
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (await this.eval<boolean>(`location.pathname === ${JSON.stringify(href)} && !!document.querySelector(${JSON.stringify(marker)})`)) return true;
      await sleep(200);
    }
    return false;
  }
}

describe.skipIf(!exe)("menu navigation in a real browser", () => {
  let chrome: ChildProcess;
  let dir: string;
  let page: Page;

  beforeAll(async () => {
    const res = await fetch(`${base()}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: process.env.E2E_PASSWORD }),
    });
    const token = (res.headers.get("set-cookie") ?? "").split(";")[0].split("=")[1];
    dir = mkdtempSync(path.join(os.tmpdir(), "em-chrome-"));
    chrome = spawn(exe!, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: "ignore" });
    const portFile = path.join(dir, "DevToolsActivePort");
    for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
    const port = readFileSync(portFile, "utf8").split("\n")[0];
    const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
    const ws = new WebSocket(targets.find((t) => t.type === "page")!.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    page = new Page(ws);
    await page.send("Page.enable");
    await page.send("Network.enable");
    await page.send("Network.setCookie", { name: "em_session", value: token, url: base(), path: "/" });
  }, 60_000);

  afterAll(() => {
    chrome?.kill();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* Chrome may still hold the profile for a moment */
    }
  });

  it("opens the user guide from the settings tabs and from the user menu", async () => {
    await page.goto(`${base()}/settings/users`);
    expect(await page.eval("location.pathname")).toBe("/settings/users");
    expect(await page.clickAndWait("/settings/guide", "[data-guide]")).toBe(true);
    // and navigating away from the guide still works client-side
    expect(await page.clickAndWait("/settings/backup", "h1")).toBe(true);
  });

  it("UI sounds: off by default, the header switch turns them on, clicks sound once, typing is silent", async () => {
    await page.goto(`${base()}/settings/users`);
    // Count synthesised tones (each sound = 1–2 oscillators) without needing speakers.
    await page.eval(`(() => { window.__tones = 0; const o = AudioContext.prototype.createOscillator; AudioContext.prototype.createOscillator = function () { window.__tones++; return o.call(this); }; })()`);
    const tones = () => page.eval<number>("window.__tones");
    await page.eval(`document.querySelector('a[href="/settings/roles"]').click()`);
    await sleep(300);
    expect(await tones()).toBe(0); // default: off
    await page.eval(`document.querySelector('[aria-label="เปิดเสียงตอบสนอง"]').click()`);
    await sleep(200);
    expect(await page.eval("JSON.parse(localStorage.getItem('em-sound')).enabled")).toBe(true);
    const afterToggle = await tones();
    expect(afterToggle).toBeGreaterThan(0); // toggle chirp
    // two clicks in the same instant → one click sound (throttled)
    await page.eval(`(() => { const b = document.querySelector('a[href="/settings/backup"]'); b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); })()`);
    await sleep(200);
    expect(await tones()).toBe(afterToggle + 1);
    // typing makes no sound
    const beforeTyping = await tones();
    await page.eval(`(() => { const i = document.querySelector('header input[name="q"]'); i.focus(); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); i.dispatchEvent(new InputEvent('input', { data: 'a', bubbles: true })); })()`);
    await sleep(200);
    expect(await tones()).toBe(beforeTyping);
    // turning off silences everything
    await page.eval(`document.querySelector('[aria-label="ปิดเสียงตอบสนอง"]').click()`);
    await sleep(200);
    const off = await tones();
    await page.eval(`document.querySelector('a[href="/settings/users"]').click()`);
    await sleep(300);
    expect(await tones()).toBe(off);
  });

  it("signing in through the form plays the welcome intro, which a key press skips, then opens the dashboard", async () => {
    await page.send("Network.deleteCookies", { name: "em_session", url: base() });
    await page.goto(`${base()}/login`);
    // Wait for the sign-in form itself (the previous page may still report "complete" for a moment).
    for (let i = 0; i < 60 && !(await page.eval<boolean>(`!!document.getElementById("username")`)); i++) await sleep(100);
    await sleep(600); // hydration
    expect(await page.eval("location.pathname")).toBe("/login");
    await page.eval(`(() => {
      const set = (id, v) => { const el = document.getElementById(id); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("username", "admin");
      set("password", ${JSON.stringify(process.env.E2E_PASSWORD)});
      document.querySelector("form").requestSubmit();
    })()`);
    let intro = "";
    for (let i = 0; i < 40 && !intro; i++) {
      await sleep(100);
      intro = (await page.eval<string>(`document.querySelector(".intro")?.getAttribute("aria-label") ?? ""`)) ?? "";
    }
    expect(intro).toContain("ยินดีต้อนรับ");
    expect(await page.eval("location.pathname")).toBe("/login"); // still showing the intro
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    let path = "";
    for (let i = 0; i < 60 && path !== "/dashboard"; i++) {
      await sleep(150);
      path = (await page.eval<string>("location.pathname").catch(() => "")) ?? "";
    }
    expect(path).toBe("/dashboard");
  });
});
