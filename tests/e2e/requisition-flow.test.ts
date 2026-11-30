import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { postStockMovement } from "@/services/stock";
import { Client } from "./client";

/**
 * The combined requisition over HTTP (materials + equipment + job bills), then its screens in headless Chrome.
 * With SCREENSHOT_DIR set, saves PNGs of the detail, list, form and printout.
 */
const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
const exe = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome"].find((b) => existsSync(b));
const base = () => process.env.E2E_BASE_URL!;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

let reqId = "";

describe("combined requisition end to end", () => {
  let employee: Client, manager: Client, warehouse: Client, asset: Client;
  beforeAll(async () => {
    [employee, manager, warehouse, asset] = await Promise.all(["employee", "manager", "warehouse", "asset"].map((u) => Client.login(u)));
  });
  afterAll(() => db.$disconnect());

  it("request materials and equipment → approve → issue both → bills → return; job cost and monthly expenses follow", async () => {
    const cat = await db.equipmentCategory.findFirstOrThrow();
    const eq = await asset.post("/api/equipment", { name: "สว่านไร้สาย ใบเบิกรวม", categoryId: cat.id, registeredAt: today() });
    const [unit, mcat] = await Promise.all([db.unit.findFirstOrThrow(), db.materialCategory.findFirstOrThrow()]);
    const mat = await db.material.create({
      data: { code: `E2E-JOB-${Date.now() % 100000}`, name: "สายไฟ VAF 2x1.5", unitId: unit.id, categoryId: mcat.id, unitPrice: 35 },
    });
    // Opening stock through the real ledger, so backup/ledger checks in other e2e files stay consistent.
    const admin = await db.user.findFirstOrThrow({ where: { username: "admin" } });
    await prisma.$transaction((tx) =>
      postStockMovement(tx, { materialId: mat.id, type: "ADJUSTMENT", qtyChange: 100, refModule: "manual", refId: mat.id, refDocNo: "OPENING", performedById: admin.id, note: "ยอดยกมา (e2e)" }),
    );

    const req = await employee.post("/api/requisitions", {
      purpose: "เดินสายไฟอาคาร B",
      submit: true,
      items: [{ materialId: mat.id, requestedQty: 10 }],
      equipmentIds: [eq.id],
      dueAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    });
    reqId = req.id;
    await manager.post(`/api/requisitions/${req.id}/approve`, {});
    await warehouse.post(`/api/requisitions/${req.id}/issue`, { lines: [{ itemId: req.items[0].id, qty: 10 }] });
    await asset.post(`/api/loans/${req.loanId}/issue`, {});
    expect((await db.requisition.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("ISSUED");

    // Bills dated in an earlier month, so other e2e files' expectations for this month are untouched.
    const paidAt = new Date(Date.now() - 62 * 86_400_000).toISOString().slice(0, 10);
    await employee.post(`/api/requisitions/${req.id}/expenses`, { kind: "ADVANCE", paidAt, description: "ค่าแรงช่างนอก", amount: 800, billNo: "INV-77", vendor: "ช่างสมชาย" });
    await employee.post(`/api/requisitions/${req.id}/expenses`, { kind: "EMERGENCY", paidAt, description: "เบรกเกอร์ฉุกเฉิน", amount: 250 });
    const [y, mo] = paidAt.split("-").map(Number);
    const month = await manager.page(`/expenses?year=${y}&month=${mo}`);
    expect(month.html).toContain("เบรกเกอร์ฉุกเฉิน"); // job bills appear in that month's expenses

    const loanItem = await db.loanItem.findFirstOrThrow({ where: { loanId: req.loanId } });
    await asset.post(`/api/loans/${req.loanId}/return`, { items: [{ loanItemId: loanItem.id, conditionAfter: "GOOD" }] });

    const detail = await employee.page(`/requisitions/${req.id}`);
    expect(detail.status).toBe(200);
    for (const text of ["สายไฟ VAF 2x1.5", "สว่านไร้สาย ใบเบิกรวม", "INV-77", "เบรกเกอร์ฉุกเฉิน"]) expect(detail.html).toContain(text);
    expect(detail.html).toContain("1,400.00"); // 350 materials + 800 + 250
  });
});

describe.skipIf(!exe)("combined requisition screens in Chrome", () => {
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
    chrome = spawn(exe!, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run", "about:blank"], { stdio: "ignore" });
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
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 1400, deviceScaleFactor: 1, mobile: false });
    await send("Network.setCookie", { name: "em_session", value: token, url: base(), path: "/" });
  }, 60_000);

  afterAll(() => {
    chrome?.kill();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* profile still locked */
    }
  });

  it("detail, list, new form, loans tracker and printout render without errors", async () => {
    expect(reqId).not.toBe("");
    const out = process.env.SCREENSHOT_DIR;
    if (out) mkdirSync(out, { recursive: true });
    const failed: string[] = [];
    for (const p of [`/requisitions/${reqId}`, "/requisitions", "/requisitions/new", "/loans", "/expenses", `/print/requisitions/${reqId}`]) {
      errors.length = 0;
      await send("Page.navigate", { url: base() + p });
      for (let i = 0; i < 100 && (await evaluate<string>("document.readyState")) !== "complete"; i++) await sleep(100);
      await sleep(900);
      const title = await evaluate<string>("(document.querySelector('main h1') ?? document.querySelector('h1'))?.textContent ?? ''");
      if (!title || errors.length) failed.push(`${p}: title=${JSON.stringify(title)} errors=${errors.join(" | ")}`);
      if (out) {
        const shot = await send("Page.captureScreenshot", { format: "png" });
        writeFileSync(path.join(out, "req_" + p.slice(1).replace(/\//g, "_").slice(0, 40) + ".png"), Buffer.from(String(shot.result?.data), "base64"));
      }
    }
    expect(failed).toEqual([]);
  }, 120_000);
});
