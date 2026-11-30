"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { captionY, liteDevice, ramp, slowWatch } from "@/components/fx/film-math";
import { endLaunch, pendingLaunch } from "@/lib/launch-gate";

const LENGTH = 9.4, F0 = 2.3, FS = 1.1;
const FEATURES = [
  { kind: "mywork", name: "งานของฉัน", tag: "ทุกงานที่รอคุณ รวมไว้ในหน้าเดียว" },
  { kind: "peek", name: "แผงเอกสาร", tag: "เปิดดูและอนุมัติ โดยไม่ออกจากรายการ" },
  { kind: "cmd", name: "แถบคำสั่ง Ctrl+K", tag: "พิมพ์ “เบิก ถุงมือ 2 โหล” แล้วกด Enter" },
  { kind: "bulk", name: "ทำหลายรายการ", tag: "อนุมัติ จ่ายของ รับของ ทีละหลายใบ" },
] as const;
const seenKey = (u: string) => `em-launch-seen:${u}`;
const todayKey = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });

/**
 * Launch intro after signing in (v1.47): a 9-second keynote-style 3D sequence — "EM" assembles, the four newest
 * screens are shown one by one, then "สวัสดี คุณ…" with today's task count — before the first page.
 * Plays once a day per user, and again when the system is updated. "ข้าม", Esc or a click ends it at once; reduced
 * motion, no WebGL or a failure skips it. The tour and the "งานวันนี้" popup wait for it (see launch-gate).
 */
export function LaunchIntro({ username, name, tasks, version, title }: { username: string; name: string; tasks: number; version: string; title: string }) {
  const [on, setOn] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const eb = useRef<HTMLSpanElement>(null);
  const big = useRef<HTMLSpanElement>(null);
  const sub = useRef<HTMLSpanElement>(null);
  const flash = useRef<HTMLDivElement>(null);
  const fade = useRef<HTMLDivElement>(null);
  const finished = useRef(false);

  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    try {
      localStorage.setItem(seenKey(username), `${todayKey()}|${version}`);
    } catch {}
    setOn(false);
    endLaunch();
  };

  // Decide once, right after the page that the sign-in opened.
  useEffect(() => {
    if (!pendingLaunch()) return;
    let seen = "";
    try {
      seen = localStorage.getItem(seenKey(username)) ?? "";
    } catch {}
    const [day, ver] = seen.split("|");
    const skip = (day === todayKey() && ver === version) || matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (skip) {
      finished.current = true;
      endLaunch();
      return;
    }
    setOn(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!on || !canvas.current || !box.current) return;
    const caps = [
      { a: 0.5, b: F0 - 0.1, eb: "ยินดีต้อนรับสู่", big: "EquipManage", sub: `เวอร์ชัน ${version} · ${title}` },
      ...FEATURES.map((f, i) => ({ a: F0 + i * FS + 0.1, b: F0 + (i + 1) * FS - 0.05, eb: `ใหม่ · ${String(i + 1).padStart(2, "0")} / 04`, big: f.name, sub: f.tag })),
      { a: F0 + 4 * FS + 0.5, b: 8.4, eb: "พร้อมเริ่มงาน", big: `สวัสดี คุณ${name}`, sub: tasks > 0 ? `วันนี้มีงานรอคุณ ${tasks.toLocaleString("th-TH")} รายการ` : "วันนี้ยังไม่มีงานค้าง" },
    ];
    const cuts = [F0, F0 + FS, F0 + 2 * FS, F0 + 3 * FS];
    let film: { renderAt: (t: number) => void; resize: (w: number, h: number) => void; dispose: () => void } | null = null;
    let raf = 0, alive = true, t = 0, last = 0, cur = -1;
    const tooSlow = slowWatch();
    const el = box.current;
    const ro = new ResizeObserver(() => film?.resize(el.clientWidth, el.clientHeight));

    const overlays = (time: number) => {
      const i = caps.findIndex((c) => time >= c.a && time < c.b);
      if (i !== cur) {
        cur = i;
        if (i >= 0 && eb.current && big.current && sub.current) {
          eb.current.textContent = caps[i].eb;
          big.current.textContent = caps[i].big;
          sub.current.textContent = caps[i].sub;
        }
      }
      const c = caps[i];
      const y = (d: number) => (c ? captionY(time, c.a, c.b, d) : 110);
      if (eb.current) eb.current.style.transform = `translateY(${y(0)}%)`;
      if (big.current) big.current.style.transform = `translateY(${y(0.06)}%)`;
      if (sub.current) sub.current.style.transform = `translateY(${y(0.14)}%)`;
      const fl = Math.max(1 - ramp(time, 0, 0.35), ...cuts.map((x) => (time >= x ? Math.max(0, 1 - (time - x) / 0.22) * 0.35 : 0)));
      if (flash.current) flash.current.style.opacity = fl.toFixed(3);
      if (fade.current) fade.current.style.opacity = ramp(time, LENGTH - 0.7, LENGTH).toFixed(3);
    };
    const frame = (now: number) => {
      if (!alive || !film) return;
      const dt = (now - last) / 1000;
      last = now;
      // A machine this slow would crawl through it: go straight to the page instead.
      if (tooSlow(dt)) return finish();
      t += Math.min(0.1, dt);
      if (t >= LENGTH) return finish();
      film.renderAt(t);
      overlays(t);
      raf = requestAnimationFrame(frame);
    };
    const font = getComputedStyle(document.body).fontFamily || "sans-serif";
    Promise.all([import("@/components/fx/launch-scene"), document.fonts?.ready])
      .then(([{ createLaunch }]) => {
        if (!alive || !canvas.current) return;
        film = createLaunch(canvas.current, { lite: liteDevice(), kinds: FEATURES.map((f) => f.kind), font });
        film.resize(el.clientWidth, el.clientHeight);
        ro.observe(el);
        last = performance.now();
        raf = requestAnimationFrame(frame);
      })
      .catch(() => finish());
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && finish();
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("keydown", onKey);
      film?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);

  if (!on) return null;
  return createPortal(
    <div ref={box} className="fixed inset-0 z-[200] overflow-hidden bg-[#02050d]" role="dialog" aria-modal="true" aria-label={`ยินดีต้อนรับ คุณ${name}`}>
      <canvas ref={canvas} className="absolute inset-0 block h-full w-full" aria-hidden="true" />
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: "linear-gradient(0deg, rgb(2 5 13 / 0.85) 0%, transparent 38%), radial-gradient(120% 90% at 50% 40%, transparent 55%, rgb(2 5 13 / 0.75) 100%)" }}
        aria-hidden="true"
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-[9%] grid justify-items-center gap-1 px-4 text-center text-white [text-shadow:0_2px_22px_rgb(2_5_13/0.8)]" aria-live="polite">
        <div className="-mt-[0.3em] overflow-hidden font-mono text-xs tracking-[0.18em] text-sky-300">
          <span ref={eb} className="inline-block pb-[0.1em] pt-[0.3em] translate-y-[110%] will-change-transform" />
        </div>
        <div className="-mb-[0.12em] -mt-[0.32em] overflow-hidden text-[clamp(2rem,5.6vw,4.8rem)] font-bold leading-[1.12] tracking-tight">
          <span ref={big} className="inline-block pb-[0.12em] pt-[0.32em] translate-y-[110%] will-change-transform" />
        </div>
        <div className="-mb-[0.15em] -mt-[0.3em] overflow-hidden text-[clamp(0.95rem,1.4vw,1.1rem)] text-slate-300">
          <span ref={sub} className="inline-block pb-[0.15em] pt-[0.3em] translate-y-[110%] will-change-transform" />
        </div>
      </div>
      <div ref={flash} className="pointer-events-none absolute inset-0 bg-white opacity-0" aria-hidden="true" />
      <div ref={fade} className="pointer-events-none absolute inset-0 bg-bg opacity-0" aria-hidden="true" />
      <button
        type="button"
        onClick={finish}
        autoFocus
        className="absolute right-4 top-4 rounded-full border border-white/25 bg-[#02050d]/50 px-4 py-1 text-[13px] text-white backdrop-blur hover:border-white"
      >
        ข้าม ›
      </button>
    </div>,
    document.body,
  );
}
