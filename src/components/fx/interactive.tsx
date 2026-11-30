"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/components/ui/cn";
import { prefersReducedMotion } from "@/components/motion";

/**
 * Pointer effects for everything inside: elements with class `spot` get --mx/--my (a light that follows the pointer,
 * drawn by CSS), elements with `tilt` lean toward the pointer in 3D. One listener for the whole area.
 */
export function PointerFx({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || !window.matchMedia("(pointer: fine)").matches) return;
    const still = prefersReducedMotion();
    let tilted: HTMLElement | null = null;
    const onMove = (e: PointerEvent) => {
      const target = e.target as Element | null;
      const spot = target?.closest<HTMLElement>(".spot");
      if (spot && root.contains(spot)) {
        const r = spot.getBoundingClientRect();
        spot.style.setProperty("--mx", `${e.clientX - r.left}px`);
        spot.style.setProperty("--my", `${e.clientY - r.top}px`);
      }
      if (still) return;
      const tilt = target?.closest<HTMLElement>(".tilt");
      if (tilted && tilted !== tilt) tilted.style.transform = "";
      tilted = tilt && root.contains(tilt) ? tilt : null;
      if (tilted) {
        const r = tilted.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        const k = Number(tilted.dataset.tilt ?? 6);
        tilted.style.transform = `perspective(900px) rotateX(${(-y * k).toFixed(2)}deg) rotateY(${(x * k).toFixed(2)}deg) translateY(-2px)`;
      }
    };
    const onLeave = () => {
      if (tilted) tilted.style.transform = "";
      tilted = null;
    };
    root.addEventListener("pointermove", onMove, { passive: true });
    root.addEventListener("pointerleave", onLeave);
    return () => {
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
    };
  }, []);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/** Scroll parallax: children with data-speed="0.3" move at that fraction of the scroll (slower layers look deeper). */
export function ScrollParallax({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || prefersReducedMotion()) return;
    const layers = Array.from(root.querySelectorAll<HTMLElement>("[data-speed]"));
    let raf = 0;
    const apply = () => {
      raf = 0;
      const top = root.getBoundingClientRect().top;
      if (top > window.innerHeight || top < -root.offsetHeight - 400) return;
      for (const l of layers) l.style.transform = `translate3d(0, ${(-top * Number(l.dataset.speed)).toFixed(1)}px, 0)`;
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/** Kinetic word swap: one word at a time rolls up into place. Screen readers get the whole list once. */
export function WordCycle({ words, interval = 2200, className }: { words: string[]; interval?: number; className?: string }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const id = setInterval(() => setI((n) => (n + 1) % words.length), interval);
    return () => clearInterval(id);
  }, [words.length, interval]);
  return (
    <span className={cn("relative inline-grid overflow-hidden align-bottom", className)}>
      <span className="sr-only">{words.join(" ")}</span>
      {/* Every word occupies the same cell so the width fits the longest one and nothing jumps. */}
      {words.map((w, n) => (
        <span key={w} aria-hidden="true" className={cn("word-cycle col-start-1 row-start-1 whitespace-nowrap", n === i ? "word-in" : "word-out")}>
          {w}
        </span>
      ))}
    </span>
  );
}

/** Live clock in company time; each changed digit rolls in. */
export function LiveClock({ className }: { className?: string }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    // Hours and minutes only, updated on each new minute (a per-second tick re-rendered the page header every second).
    let id: ReturnType<typeof setTimeout>;
    const tick = () => {
      const d = new Date();
      setNow(d);
      id = setTimeout(tick, 60_000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 50);
    };
    tick();
    return () => clearTimeout(id);
  }, []);
  const text = now ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now) : "--:--";
  return (
    <span className={cn("inline-flex font-mono tabular-nums", className)} aria-label={`เวลา ${text}`}>
      {text.split("").map((c, i) => (
        <span key={`${i}-${c}`} aria-hidden="true" className={cn("inline-block", c !== ":" && now && "digit-roll")}>
          {c}
        </span>
      ))}
    </span>
  );
}

/**
 * Scrollytelling rail for the dashboard: a progress line and one dot per chapter (elements with data-chapter),
 * the current chapter lit; clicking a dot scrolls there. Chapters below the fold start dim and come up as they enter.
 */
export function ChapterRail({ chapters }: { chapters: { id: string; label: string }[] }) {
  const [active, setActive] = useState<string | undefined>(chapters[0]?.id);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const els = chapters.map((c) => document.querySelector<HTMLElement>(`[data-chapter="${c.id}"]`)).filter((e): e is HTMLElement => !!e);
    const still = prefersReducedMotion();
    // Scroll story: each chapter rises in once, the first time it comes into view.
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) (e.target as HTMLElement).classList.add("chapter-in");
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    for (const el of els) {
      if (!still && el.getBoundingClientRect().top > window.innerHeight * 0.9) {
        el.classList.add("chapter");
        io.observe(el);
      }
    }
    let raf = 0;
    const update = () => {
      raf = 0;
      const line = window.innerHeight * 0.35;
      let current = els[0]?.dataset.chapter;
      for (const el of els) if (el.getBoundingClientRect().top <= line) current = el.dataset.chapter;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = els[els.length - 1]?.dataset.chapter;
      setActive(current);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(max > 0 ? Math.min(1, window.scrollY / max) : 0);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [chapters]);
  const go = (id: string) => document.querySelector(`[data-chapter="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Rendered into <body>: an animated (transformed) page wrapper would otherwise pin "fixed" to itself, not the screen.
  if (!mounted) return null;
  // Slim enough to sit in the page's right margin; a chapter's name shows beside its dot on hover only.
  return createPortal(
    <nav aria-label="ส่วนของหน้า Dashboard" className="no-print fixed right-1.5 top-1/2 z-20 hidden -translate-y-1/2 lg:block">
      <div className="glass-rail relative flex w-6 flex-col items-center gap-3.5 rounded-full py-3">
        <span className="absolute bottom-3 left-1/2 top-3 w-[2px] -translate-x-1/2 rounded-full bg-line" aria-hidden="true" />
        <span className="absolute left-1/2 top-3 w-[2px] -translate-x-1/2 origin-top rounded-full bg-brand transition-transform duration-150" style={{ height: "calc(100% - 24px)", transform: `translateX(-50%) scaleY(${progress})` }} aria-hidden="true" />
        {chapters.map((c) => (
          <button key={c.id} type="button" onClick={() => go(c.id)} className="group relative flex h-3 w-3 items-center justify-center" aria-label={c.label} aria-current={active === c.id ? "location" : undefined}>
            <span className="pointer-events-none absolute right-5 whitespace-nowrap rounded-md bg-fg px-2 py-0.5 text-[11.5px] font-semibold text-white opacity-0 shadow-card transition-all duration-200 group-hover:right-6 group-hover:opacity-100 group-focus-visible:opacity-100">
              {c.label}
            </span>
            <span className={cn("relative z-[1] h-2.5 w-2.5 rounded-full border-2 transition-all duration-200", active === c.id ? "scale-125 border-brand bg-brand shadow-[0_0_0_4px_rgb(var(--brand)/0.2)]" : "border-line-strong bg-panel group-hover:border-brand")} />
          </button>
        ))}
      </div>
    </nav>,
    document.body,
  );
}
