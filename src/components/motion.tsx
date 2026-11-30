"use client";

import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { fmtMoney, fmtNumber } from "@/lib/format";

/**
 * Calm by default (v1.35): decorative motion (count-up figures, flipping tiles, parallax, moving backgrounds) is off
 * for everyone, so pages settle at once and older office PCs stay quick. Every effect then shows its end state.
 * Kept as a function so an effect can still be switched back on in one place if ever wanted.
 */
export const CALM_MOTION = true;
export function prefersReducedMotion() {
  return CALM_MOTION || typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const FORMAT = {
  number: (n: number) => fmtNumber(Math.round(n)),
  money: (n: number) => fmtMoney(n),
  percent: (n: number) => `${Math.round(n)}%`,
};

/**
 * A figure that counts up from 0 once when the page opens (≈0.7 s, ease-out). The server HTML already holds the
 * final value, so printing, screen readers and reduced-motion users always see the real number.
 */
export function CountUp({ value, format = "number", duration = 700, className }: { value: number; format?: keyof typeof FORMAT; duration?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !value || prefersReducedMotion()) return;
    const fmt = FORMAT[format];
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      el.textContent = fmt(value * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = fmt(value);
    };
  }, [value, format, duration]);
  return (
    <span ref={ref} className={cn("tabular-nums", className)}>
      {FORMAT[format](value)}
    </span>
  );
}

/**
 * Kinetic headline: each part rises into place in turn. Parts are given explicitly because Thai has no spaces
 * between words (pass spaced={false} to join parts of one Thai phrase). The motion itself is CSS (class `kinetic-word`).
 */
export function KineticText({ parts, className, partClassName, delay = 0, step = 90, spaced = true }: { parts: ReactNode[]; className?: string; partClassName?: (i: number) => string | undefined; delay?: number; step?: number; spaced?: boolean }) {
  return (
    <span className={className}>
      {/* The space sits between the inline-block parts; inside one it would collapse. */}
      {parts.map((p, i) => (
        <Fragment key={i}>
          <span className={cn("kinetic-word", partClassName?.(i))} style={{ animationDelay: `${delay + i * step}ms` } as CSSProperties}>
            {p}
          </span>
          {spaced && i < parts.length - 1 ? " " : null}
        </Fragment>
      ))}
    </span>
  );
}

/** Fades content up the first time it scrolls into view (scrollytelling). Visible from the start without JS. */
export function Reveal({ children, className, as: Tag = "div", ...rest }: { children: ReactNode; className?: string; as?: "div" | "section"; [key: `data-${string}`]: string }) {
  const ref = useRef<HTMLElement>(null);
  const [state, setState] = useState<"static" | "hidden" | "shown">("static");
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || !("IntersectionObserver" in window)) return;
    // Already on screen when the page opens: leave it alone, so nothing above the fold blinks.
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return;
    setState("hidden");
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setState("shown");
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <Tag ref={ref as never} className={cn(className, state === "hidden" && "reveal-hidden", state === "shown" && "reveal-shown")} {...rest}>
      {children}
    </Tag>
  );
}

/**
 * Mouse parallax: children marked `data-depth="n"` drift up to n px against the pointer. Pointer devices only,
 * one rAF per frame, and nothing at all for reduced motion.
 */
export function Parallax({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || prefersReducedMotion() || !window.matchMedia("(pointer: fine)").matches) return;
    const layers = Array.from(root.querySelectorAll<HTMLElement>("[data-depth]"));
    let raf = 0;
    let x = 0;
    let y = 0;
    const apply = () => {
      raf = 0;
      for (const l of layers) {
        const d = Number(l.dataset.depth) || 0;
        l.style.transform = `translate3d(${(-x * d).toFixed(2)}px, ${(-y * d).toFixed(2)}px, 0)`;
      }
    };
    const onMove = (e: PointerEvent) => {
      const r = root.getBoundingClientRect();
      x = (e.clientX - r.left) / r.width - 0.5;
      y = (e.clientY - r.top) / r.height - 0.5;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const onLeave = () => {
      x = 0;
      y = 0;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onLeave);
    return () => {
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(raf);
    };
  }, []);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
