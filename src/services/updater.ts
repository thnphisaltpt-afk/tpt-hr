import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { RELEASES } from "@/lib/version";

/**
 * In-app update (the "มีรุ่นใหม่ — อัปเดต" banner). The main Windows machine is a git checkout of the tpt-hr repository
 * (made by the "อัปเดตระบบ HR" icon the first time, which also signs in to GitHub once). The server asks GitHub
 * whether main has moved on and, when an administrator presses the button, starts scripts/update-hr.ps1 -Auto in
 * the background: it stops the system, takes the new files, and the launcher reinstalls, migrates, rebuilds and
 * starts again. The database, uploads and backups are not in git and are never touched.
 */
const run = promisify(execFile);
const ROOT = process.cwd();
const RUNTIME = path.join(ROOT, "hr-runtime");
const STATUS_FILE = path.join(RUNTIME, "update-status.json");
const CHECK_EVERY_MS = 30 * 60_000;

export interface Release { version: string; date: string; title: string }
export interface UpdateInfo {
  current: string;
  /** "ready": can update from here · "not-setup": run the desktop icon once · "unsupported": not the Windows main machine. */
  mode: "ready" | "not-setup" | "unsupported";
  available: boolean;
  latest?: string;
  releases: Release[];
  checkedAt?: string;
  error?: string;
  /** The last update run started from the web page. */
  last?: { state: "running" | "done" | "failed"; message?: string; at?: string };
}

const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" };
function gitPath() {
  for (const p of ["C:\\Program Files\\Git\\cmd\\git.exe", "C:\\Program Files (x86)\\Git\\cmd\\git.exe"]) if (existsSync(p)) return p;
  return "git";
}
const git = (args: string[]) => run(gitPath(), ["-c", "credential.helper=manager", ...args], { cwd: ROOT, env: gitEnv, timeout: 60_000, windowsHide: true });

/** Releases listed in a version.ts newer than the running one (parsed, not executed). */
export function releasesFrom(source: string, current: string): Release[] {
  const out: Release[] = [];
  const re = /version:\s*"([^"]+)",\s*date:\s*"([^"]+)",\s*title:\s*"((?:[^"\\]|\\.)*)"/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    if (m[1] === current) break;
    out.push({ version: m[1], date: m[2], title: m[3].replace(/\\"/g, '"') });
  }
  return out;
}

function lastRun(): UpdateInfo["last"] {
  try { return JSON.parse(readFileSync(STATUS_FILE, "utf8").replace(/^\uFEFF/, "")); } catch { return undefined; }
}

let cache: { at: number; info: UpdateInfo } | null = null;

export async function updateInfo(force = false): Promise<UpdateInfo> {
  const current = RELEASES[0].version;
  const base = { current, releases: [] as Release[], available: false, last: lastRun() };
  if (process.platform !== "win32" && !process.env.HR_UPDATER_ANY_OS) return { ...base, mode: "unsupported" };
  if (!existsSync(path.join(ROOT, ".git"))) return { ...base, mode: "not-setup" };
  if (!force && cache && Date.now() - cache.at < CHECK_EVERY_MS) return { ...cache.info, last: lastRun() };
  let info: UpdateInfo;
  try {
    await git(["fetch", "-q", "--depth", "1", "origin", "main"]);
    const [head, remote] = await Promise.all([git(["rev-parse", "HEAD"]).then((r) => r.stdout.trim()).catch(() => ""), git(["rev-parse", "FETCH_HEAD"]).then((r) => r.stdout.trim())]);
    let releases: Release[] = [];
    let available = false;
    if (head !== remote) {
      const remoteSrc = (await git(["show", "FETCH_HEAD:src/lib/version.ts"])).stdout;
      const remoteTop = /version:\s*"([^"]+)"/.exec(remoteSrc)?.[1] ?? "";
      // GitHub holding an older version than this machine (a local test build) is not an update.
      available = remoteTop === current || !RELEASES.some((r) => r.version === remoteTop);
      releases = available ? releasesFrom(remoteSrc, current) : [];
    }
    info = { ...base, mode: "ready", available, latest: releases[0]?.version ?? current, releases, checkedAt: new Date().toISOString() };
  } catch (e) {
    const msg = String((e as { stderr?: string }).stderr || (e as Error).message || e);
    info = { ...base, mode: /Authentication|could not read Username|terminal prompts disabled|403|401/i.test(msg) ? "not-setup" : "ready", error: "ตรวจรุ่นล่าสุดจาก GitHub ไม่ได้ (ตรวจอินเทอร์เน็ต หรือกดไอคอน \"อัปเดตระบบ HR\" บนเครื่องหลักหนึ่งครั้งเพื่อล็อกอิน GitHub)", checkedAt: new Date().toISOString() };
  }
  cache = { at: Date.now(), info };
  return info;
}

/** Start the update in the background; this server is stopped and started again by the script. */
export async function startUpdate(): Promise<{ started: true }> {
  const info = await updateInfo(true);
  if (info.mode !== "ready" || process.platform !== "win32") throw new Error("อัปเดตจากหน้าเว็บได้เฉพาะบนเครื่องหลัก (Windows) ที่ตั้งค่าตัวอัปเดตแล้ว");
  if (info.last?.state === "running" && info.last.at && Date.now() - Date.parse(info.last.at) < 20 * 60_000) throw new Error("กำลังอัปเดตอยู่แล้ว");
  const script = path.join(ROOT, "scripts", "update-hr.ps1");
  const ps = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  // Through "cmd /c start": the updater's parent is a cmd that exits at once, so it is not part of this web server's
  // process tree — ปิดระบบ.bat closes the web server with taskkill /T, which would otherwise end the updater too.
  const child = spawn("cmd.exe", ["/d", "/s", "/c", `"start "" /min "${ps}" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${script}" -Auto"`], {
    cwd: ROOT,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    windowsVerbatimArguments: true,
    env: gitEnv,
  });
  child.unref();
  cache = null;
  return { started: true };
}
