import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { postStockMovement } from "@/services/stock";

/**
 * Material photos through the real form in headless Chrome: pick photos when adding a material, see them on the
 * detail page and as the list thumbnail, then mark one for removal in the edit form. With SCREENSHOT_DIR set,
 * saves a PNG of each step. Skipped when no Chrome/Edge is installed.
 */
const exe = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((b) => existsSync(b));
const base = () => process.env.E2E_BASE_URL!;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!exe)("material photos in a real browser", () => {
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
  const goto = async (p: string) => {
    await send("Page.navigate", { url: base() + p });
    for (let i = 0; i < 150 && (await evaluate<string>("document.readyState")) !== "complete"; i++) await sleep(100);
    await sleep(1200); // hydration
  };
  const waitFor = async (expression: string, ms = 15_000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (await evaluate<boolean>(expression)) return true;
      await sleep(200);
    }
    return false;
  };
  const shot = async (name: string, selector?: string) => {
    const out = process.env.SCREENSHOT_DIR;
    if (!out) return;
    mkdirSync(out, { recursive: true });
    if (selector) await evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: "center" })`);
    await sleep(700);
    const s = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(out, `material_${name}.png`), Buffer.from(String(s.result?.data), "base64"));
  };
  /** Draws `count` labelled photos on a canvas and drops them into the form's file picker. */
  const pickPhotos = (count: number) =>
    evaluate<number>(`(async () => {
      const dt = new DataTransfer();
      const colors = ["#f97316", "#0ea5e9", "#22c55e", "#a855f7"];
      for (let i = 0; i < ${count}; i++) {
        const c = document.createElement("canvas");
        c.width = 480; c.height = 360;
        const g = c.getContext("2d");
        g.fillStyle = colors[i % colors.length]; g.fillRect(0, 0, 480, 360);
        g.fillStyle = "rgba(255,255,255,.85)"; g.fillRect(140, 90, 200, 180);
        g.fillStyle = "#0f172a"; g.font = "bold 44px sans-serif"; g.fillText("รูป " + (i + 1), 175, 195);
        const blob = await new Promise((r) => c.toBlob(r, "image/png"));
        dt.items.add(new File([blob], "photo-" + (i + 1) + ".png", { type: "image/png" }));
      }
      const input = document.querySelector('input[type=file][aria-label="เลือกรูปวัสดุ"]');
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 300));
      return document.querySelectorAll('ul[aria-label="รูปวัสดุ"] li img').length;
    })()`);

  beforeAll(async () => {
    const res = await fetch(`${base()}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "warehouse", password: process.env.E2E_PASSWORD }) });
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
      if (m.method === "Runtime.exceptionThrown") errors.push(String(m.params?.exceptionDetails?.exception?.description ?? m.params?.exceptionDetails?.text));
      if (m.method === "Runtime.consoleAPICalled" && m.params?.type === "error") errors.push(m.params.args.map((a: { value?: unknown; description?: string }) => a.value ?? a.description).join(" "));
    };
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Network.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: Number(process.env.SCREEN_WIDTH ?? 1366), height: 900, deviceScaleFactor: 1, mobile: Number(process.env.SCREEN_WIDTH ?? 1366) < 768 });
    await send("Network.setCookie", { name: "em_session", value: token, url: base(), path: "/" });
  }, 60_000);

  afterAll(() => {
    ws?.close();
    chrome?.kill();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* Chrome may still hold the profile for a moment */
    }
  });

  it("adds photos with a new material, shows them, and removes one from the edit form", async () => {
    await goto("/materials/new");
    expect(await evaluate<string>("document.querySelector('h1')?.textContent ?? ''")).toContain("เพิ่มวัสดุ");
    await evaluate(`(() => {
      const set = (sel, v) => { const el = document.querySelector(sel); const proto = el.tagName === "SELECT" ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("change", { bubbles: true })); };
      set("#name", "เทปพันสายไฟ (ทดสอบรูป)");
      set("#categoryId", document.querySelector("#categoryId option:nth-child(2)").value);
      set("#unitId", document.querySelector("#unitId option:nth-child(2)").value);
    })()`);
    expect(await pickPhotos(3)).toBe(3);
    expect(await evaluate<string>(`document.querySelector('ul[aria-label="รูปวัสดุ"]').textContent`)).toContain("รูปหลัก");
    await shot("form_new", "#photos");

    await evaluate(`document.querySelector("form:has(#photos)").requestSubmit()`);
    expect(await waitFor(`/^\\/materials\\/[^/]+$/.test(location.pathname) && location.pathname !== "/materials/new"`)).toBe(true);
    await sleep(1500);
    const detail = await evaluate<string>("location.pathname");
    expect(await waitFor(`document.querySelectorAll('ul[aria-label="เลือกรูป"] img').length === 3`)).toBe(true);
    expect(await evaluate<boolean>(`[...document.querySelectorAll("aside img")].some((i) => i.complete && i.naturalWidth > 0)`)).toBe(true);
    await shot("detail");

    // Switch the large photo with the strip.
    await evaluate(`document.querySelector('ul[aria-label="เลือกรูป"] li:nth-child(2) button').click()`);
    expect(await waitFor(`document.querySelector('ul[aria-label="เลือกรูป"] li:nth-child(2) button').getAttribute("aria-pressed") === "true"`)).toBe(true);

    await goto(`${detail}/edit`);
    expect(await waitFor(`document.querySelectorAll('ul[aria-label="รูปวัสดุ"] li img').length === 3`)).toBe(true);
    await evaluate(`document.querySelector('ul[aria-label="รูปวัสดุ"] button[aria-label^="ลบรูป"]').click()`);
    expect(await waitFor(`document.querySelector('ul[aria-label="รูปวัสดุ"]').textContent.includes("จะลบเมื่อบันทึก")`)).toBe(true);
    await shot("form_edit", "#photos");
    await evaluate(`document.querySelector("form:has(#photos)").requestSubmit()`);
    expect(await waitFor(`location.pathname === ${JSON.stringify(detail)}`)).toBe(true);
    expect(await waitFor(`document.querySelectorAll('ul[aria-label="เลือกรูป"] img').length === 2`)).toBe(true);

    await goto("/materials?q=" + encodeURIComponent("ทดสอบรูป"));
    expect(await evaluate<string>("document.querySelector('h1')?.textContent ?? ''")).toContain("วัสดุสิ้นเปลือง");
    expect(await waitFor(`[...document.querySelectorAll('table img')].some((i) => i.src.includes("/api/attachments/") && i.complete && i.naturalWidth > 0)`)).toBe(true);
    await shot("list");

    // The requisition form's material picker shows the photo; search, then Enter picks the material.
    const materialId = detail.split("/").pop()!;
    const admin = await prisma.user.findFirstOrThrow({ where: { username: "admin" } });
    await prisma.$transaction((tx) =>
      postStockMovement(tx, { materialId, type: "ADJUSTMENT", qtyChange: 20, refModule: "manual", refId: materialId, refDocNo: "OPENING", performedById: admin.id, note: "ยอดยกมา (e2e)" }),
    );
    await goto("/requisitions/new");
    await evaluate(`document.querySelector('input[aria-label="ค้นหาวัสดุ"]').focus()`);
    await send("Input.insertText", { text: "ทดสอบรูป" });
    expect(await waitFor(`(() => { const o = document.querySelectorAll('ul[aria-label="รายการวัสดุ"] > li'); return o.length === 1 && !!o[0].querySelector('img[src*="/api/attachments/"]')?.naturalWidth; })()`)).toBe(true);
    await shot("req_catalog");
    await evaluate(`document.querySelector('ul[aria-label="รายการวัสดุ"] > li button').click()`);
    expect(await waitFor(`!!document.querySelector('input[aria-label="จำนวนรายการที่ 1"]') && document.querySelector('ul[aria-label="รายการวัสดุ"] > li button').getAttribute("aria-pressed") === "true"`)).toBe(true);
    await shot("req_chosen");
    expect(errors).toEqual([]);
  }, 120_000);
});
