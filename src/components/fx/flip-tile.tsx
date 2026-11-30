"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { prefersReducedMotion } from "@/components/motion";

/** Seconds each face stays up, and the delay between neighbouring tiles (the flip runs across the grid like a wave). */
const HOLD = 8000;
const WAVE = 450;

/**
 * Billboard tile: two faces stacked in one grid cell (so the height never jumps) that roll over slowly in turn.
 * Tiles with consecutive `index` flip one after another. Pointing at or focusing a tile holds it so it can be read
 * and clicked; the face turned away is inert (no clicks, no focus). Reduced motion keeps the front face.
 */
export function FlipTile({ front, back, index = 0, className, style }: { front: ReactNode; back: ReactNode; index?: number; className?: string; style?: CSSProperties }) {
  const [flipped, setFlipped] = useState(false);
  const held = useRef(false);
  useEffect(() => {
    if (prefersReducedMotion()) return;
    let interval: ReturnType<typeof setInterval> | undefined;
    // One round trip (show the back, then return to the front) and stop: flipping forever kept the page repainting.
    let flips = 0;
    const tick = () => {
      if (held.current || document.hidden) return;
      setFlipped((f) => !f);
      if (++flips >= 2 && interval) clearInterval(interval);
    };
    const start = setTimeout(() => {
      tick();
      interval = setInterval(tick, HOLD);
    }, HOLD + index * WAVE);
    return () => {
      clearTimeout(start);
      if (interval) clearInterval(interval);
    };
  }, [index]);
  const hold = (on: boolean) => () => {
    held.current = on;
  };
  return (
    <div
      className={cn("flip-tile relative pb-7", className)}
      style={style}
      onPointerEnter={hold(true)}
      onPointerLeave={hold(false)}
      onFocus={hold(true)}
      onBlur={hold(false)}
    >
      {/* v1.35 calm motion: tiles no longer turn by themselves; this switch shows the detail face on demand. */}
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setFlipped((f) => !f);
        }}
        aria-pressed={flipped}
        className="no-print absolute bottom-0 right-1 z-10 px-1.5 py-0.5 text-[11.5px] font-medium text-muted underline-offset-2 hover:text-fg hover:underline"
      >
        {flipped ? "← กลับ" : "ดูรายละเอียด →"}
      </button>
      <div className="flip-inner" data-flipped={flipped}>
        <div className="flip-face" inert={flipped}>
          {front}
        </div>
        <div className="flip-face flip-back" inert={!flipped}>
          {back}
        </div>
      </div>
    </div>
  );
}
