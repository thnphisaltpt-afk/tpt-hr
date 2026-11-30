"use client";

import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/components/motion";

/** Pages that keep their own effects (the dashboard tells its own scroll story). */
const OWN_FX = ["/dashboard"];

/**
 * Whole-page effects for every page inside the app shell:
 * - a soft backdrop of orange light orbs and a faint grid behind the content, drifting at two speeds as the page
 *   scrolls (parallax) — what the frosted panels show through;
 * - scrollytelling: top-level cards that start below the fold wait dim and rise in as they scroll into view;
 * - a ripple from the pointer on every button press.
 */
export function PageFx({ pathname }: { pathname: string }) {
  const own = OWN_FX.some((p) => pathname === p);
  const far = useRef<HTMLDivElement>(null);
  const near = useRef<HTMLDivElement>(null);

  // Parallax backdrop.
  useEffect(() => {
    if (own || prefersReducedMotion()) return;
    let raf = 0;
    const apply = () => {
      raf = 0;
      const y = window.scrollY;
      if (far.current) far.current.style.transform = `translate3d(0, ${(-y * 0.08).toFixed(1)}px, 0)`;
      if (near.current) near.current.style.transform = `translate3d(0, ${(-y * 0.22).toFixed(1)}px, 0)`;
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
  }, [own]);

  // Scroll story: run after each page change, once the new content is in.
  useEffect(() => {
    if (own || prefersReducedMotion() || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("chapter-in");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    const seen = new WeakSet<Element>();
    const scan = () => {
      const limit = window.innerHeight * 0.92;
      for (const el of document.querySelectorAll<HTMLElement>("main .card")) {
        if (seen.has(el)) continue;
        seen.add(el);
        // Only top-level cards, and never headers, dialogs or the dashboard's own pieces.
        if (el.parentElement?.closest(".card, dialog, [data-chapter], .page-hero") || el.classList.contains("page-hero")) continue;
        if (el.getBoundingClientRect().top < limit) continue;
        el.classList.add("chapter");
        io.observe(el);
      }
    };
    const t1 = setTimeout(scan, 60);
    const t2 = setTimeout(scan, 700);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      io.disconnect();
      // Leave nothing hidden if the page changes before a card was reached.
      for (const el of document.querySelectorAll(".chapter:not(.chapter-in)")) if (!el.closest("[data-chapter]")) el.classList.add("chapter-in");
    };
  }, [pathname, own]);

  // Button ripple (all pages).
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const onDown = (e: PointerEvent) => {
      const btn = (e.target as Element | null)?.closest?.<HTMLElement>(".btn-ripple");
      if (!btn || (btn as HTMLButtonElement).disabled) return;
      const r = btn.getBoundingClientRect();
      const size = Math.max(r.width, r.height) * 2.2;
      const dot = document.createElement("span");
      dot.className = "ripple-dot";
      dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
      btn.appendChild(dot);
      setTimeout(() => dot.remove(), 650);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  if (own) return null;
  return (
    <div className="no-print pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      <div ref={far} className="absolute inset-x-0 -top-10 h-[160vh]">
        <span className="page-orb left-[18%] top-[6%] h-[420px] w-[420px] bg-orange-300/30" />
        <span className="page-orb right-[4%] top-[38%] h-[520px] w-[520px] bg-amber-200/40 [animation-delay:-6s]" />
      </div>
      <div ref={near} className="absolute inset-x-0 -top-10 h-[180vh]">
        <span className="page-orb left-[46%] top-[62%] h-[300px] w-[300px] bg-orange-200/40 [animation-delay:-3s]" />
        <span className="page-orb left-[8%] top-[88%] h-[360px] w-[360px] bg-amber-100/60 [animation-delay:-9s]" />
      </div>
      <div className="page-grid absolute inset-0" />
    </div>
  );
}

/** Thin orange bar under the header showing how far down the page you are. */
export function ScrollProgress({ hidden }: { hidden?: boolean }) {
  const [p, setP] = useState(0);
  useEffect(() => {
    if (hidden) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setP(max > 8 ? Math.min(1, window.scrollY / max) : 0);
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      cancelAnimationFrame(raf);
    };
  }, [hidden]);
  if (hidden) return null;
  return (
    <span className="pointer-events-none absolute inset-x-0 -bottom-px h-[2px]" aria-hidden="true">
      <span className="block h-full origin-left bg-gradient-to-r from-orange-400 via-brand to-amber-400 transition-transform duration-100" style={{ transform: `scaleX(${p})` }} />
    </span>
  );
}
