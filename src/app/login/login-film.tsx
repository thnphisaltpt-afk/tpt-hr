"use client";

import { useEffect, useRef, useState } from "react";
import { captionY, liteDevice, ramp, slowWatch } from "@/components/fx/film-math";

const LENGTH = 43;
const CUTS = [5.5, 11, 16.5, 22, 28, 30.6, 33, 38.5];
const STILL = 41.6; // the "EM" frame, for reduced motion and slow machines
const CAPS = [
  { a: 0.6, b: 5.2, eb: "01 · อุปกรณ์", big: "ทุกชิ้น", sub: "รหัส สถานะ ผู้ยืม และประวัติซ่อม" },
  { a: 6.1, b: 10.7, eb: "02 · รถยนต์", big: "ทุกคัน", sub: "ทะเบียน เลขไมล์ ภาษี ประกัน และการเบิกรถ" },
  { a: 11.6, b: 16.2, eb: "03 · โรงจอดรถ", big: "ทุกช่องจอด", sub: "คันไหนจอดอยู่ ออกไปไหน กลับเมื่อไร" },
  { a: 17.1, b: 21.7, eb: "04 · เอกสาร", big: "ทุกฉบับ", sub: "ค้นเจอ ตรวจย้อน พิมพ์ได้ทันที" },
  { a: 22.6, b: 27.8, eb: "05 · คลัง", big: "ทุกชั้นวาง", sub: "รู้ว่าของอยู่ตรงไหน เหลือเท่าไร" },
  { a: 28.5, b: 32.6, eb: "06 · วัสดุ", big: "ยอดจริง", sub: "รับเข้า จ่ายออก ตัดยอดทันที" },
  { a: 33.7, b: 38.1, eb: "07 · เบิกจ่าย", big: "ทุกการเบิกจ่าย", sub: "ขอ อนุมัติ จ่ายของ รับของ ตรวจนับ" },
  { a: 39.3, b: 42.5, eb: "08 · EquipManage", big: "ในที่เดียว", sub: "ระบบบริหารอุปกรณ์ วัสดุ และรถยนต์" },
];

/**
 * Login film (v1.55): a 43-second 3D film on loop (blueprints of equipment, a truck, the car park, the document room and the warehouse →
 * data city → "EM"), drawn live behind the sign-in card.
 * three.js loads only after the sign-in form is on screen and only on wide screens where the panel shows; it pauses
 * while the tab is hidden. Reduced motion shows one still frame; a weak machine gets a lighter version; without
 * WebGL the panel stays a plain dark blue.
 */
export function LoginFilm({ shift = 0 }: { shift?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const eb = useRef<HTMLSpanElement>(null);
  const big = useRef<HTMLSpanElement>(null);
  const sub = useRef<HTMLSpanElement>(null);
  const flash = useRef<HTMLDivElement>(null);
  const fade = useRef<HTMLDivElement>(null);

  // The panel shows from 1024 px up; follow the window so widening it later still starts the film.
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(min-width: 1024px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    if (!wide || !canvas.current || !box.current) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let film: { renderAt: (t: number) => void; resize: (w: number, h: number) => void; dispose: () => void } | null = null;
    let raf = 0, alive = true, t = still ? STILL : 0, last = performance.now(), cur = -1;
    let ro: ResizeObserver | null = null;
    const tooSlow = slowWatch();
    let stopped = still; // a still frame is showing (reduced motion, or the machine is too slow to play it)

    const overlays = (time: number) => {
      const i = CAPS.findIndex((c) => time >= c.a && time < c.b);
      if (i !== cur) {
        cur = i;
        if (i >= 0 && eb.current && big.current && sub.current) {
          eb.current.textContent = CAPS[i].eb;
          big.current.textContent = CAPS[i].big;
          sub.current.textContent = CAPS[i].sub;
        }
      }
      const c = CAPS[i];
      const y = (d: number) => (c ? captionY(time, c.a, c.b, d) : 110);
      if (eb.current) eb.current.style.transform = `translateY(${y(0)}%)`;
      if (big.current) big.current.style.transform = `translateY(${y(0.08)}%)`;
      if (sub.current) sub.current.style.transform = `translateY(${y(0.2)}%)`;
      const fl = Math.max(0, ...CUTS.map((x) => (time >= x ? Math.max(0, 1 - (time - x) / 0.28) : 0)));
      if (flash.current) flash.current.style.opacity = (fl * 0.5).toFixed(3);
      if (fade.current) fade.current.style.opacity = Math.max(1 - ramp(time, 0, 0.5), ramp(time, LENGTH - 0.65, LENGTH)).toFixed(3);
    };
    const frame = (now: number) => {
      if (!alive || !film) return;
      if (!document.hidden) {
        // Too slow to play smoothly: settle on the closing frame and stop.
        if (tooSlow((now - last) / 1000)) {
          stopped = true;
          t = STILL;
          film.renderAt(STILL);
          overlays(STILL);
          return;
        }
        t = (t + Math.min(0.1, (now - last) / 1000)) % LENGTH;
        film.renderAt(t);
        overlays(t);
      }
      last = now;
      raf = requestAnimationFrame(frame);
    };
    // Start once the page is idle, so the sign-in form is never held up.
    // the blueprint call-outs are drawn with the page font, so wait for it to load
    const font = getComputedStyle(document.body).fontFamily || "sans-serif";
    const start = () =>
      Promise.all([import("@/components/fx/login-film-scene"), document.fonts?.ready])
        .then(([{ createLoginFilm }]) => {
          if (!alive || !canvas.current || !box.current) return;
          try {
            film = createLoginFilm(canvas.current, { lite: liteDevice(), shift, font });
          } catch {
            return; // no WebGL: the dark panel stays as it is
          }
          const el = box.current;
          const size = () => film?.resize(el.clientWidth, el.clientHeight);
          size();
          ro = new ResizeObserver(() => {
            size();
            // resizing clears the canvas: draw the still frame again
            if (stopped) film?.renderAt(t);
          });
          ro.observe(el);
          if (still) {
            film.renderAt(t);
            overlays(t);
          } else {
            last = performance.now();
            raf = requestAnimationFrame(frame);
          }
        })
        .catch(() => {});
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const idle = w.requestIdleCallback ? w.requestIdleCallback(start, { timeout: 1200 }) : window.setTimeout(start, 300);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      if (!w.requestIdleCallback) clearTimeout(idle);
      ro?.disconnect();
      film?.dispose();
    };
  }, [wide, shift]);

  return (
    <div ref={box} className="absolute inset-0" aria-hidden="true">
      <canvas ref={canvas} className="absolute inset-0 block h-full w-full" />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(20deg, rgb(2 5 12 / 0.78) 0%, rgb(2 5 12 / 0.35) 32%, transparent 55%), radial-gradient(120% 90% at 50% 45%, transparent 55%, rgb(2 5 12 / 0.7) 100%)",
        }}
      />
      <div className="pointer-events-none absolute bottom-[7%] left-[6%] grid max-w-[80%] gap-1 text-white [text-shadow:0_2px_18px_rgb(2_5_12/0.6)]">
        <div className="-mt-[0.3em] overflow-hidden font-mono text-[11.5px] tracking-[0.16em] text-sky-300">
          <span ref={eb} className="inline-block pb-[0.1em] pt-[0.3em] translate-y-[110%] will-change-transform" />
        </div>
        <div className="-mb-[0.12em] -mt-[0.32em] overflow-hidden text-[clamp(2.2rem,4.2vw,4.2rem)] font-bold leading-[1.12] tracking-tight">
          <span ref={big} className="inline-block pb-[0.12em] pt-[0.32em] translate-y-[110%] will-change-transform" />
        </div>
        <div className="-mb-[0.15em] -mt-[0.3em] overflow-hidden text-[15px] text-slate-300">
          <span ref={sub} className="inline-block pb-[0.15em] pt-[0.3em] translate-y-[110%] will-change-transform" />
        </div>
      </div>
      <div ref={flash} className="pointer-events-none absolute inset-0 bg-[#cfe4ff] opacity-0 mix-blend-screen" />
      <div ref={fade} className="pointer-events-none absolute inset-0 bg-[#040914] opacity-0" />
    </div>
  );
}
