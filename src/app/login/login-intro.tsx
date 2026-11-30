"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { GlScene } from "@/components/fx/gl-scene";
import { Logo } from "@/components/layout/logo";
import { playUISound } from "@/lib/ui-sound";

/** Length of the intro before the first page opens (ms); the last part is the fade-out. */
const LENGTH = 2600;
const OUT = 2150;

/**
 * Short intro played once after a successful sign-in, like a title sequence: the 3D gears spin in on an orange
 * burst, the logo pops, "ยินดีต้อนรับ" and the user's name settle in while a line fills, then it all lifts away
 * into the first page. Any click or key skips it. Reduced-motion users go straight to the page (see LoginForm).
 */
export function LoginIntro({ name, brand, onDone }: { name: string; brand: { name: string; logoUrl: string | null }; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  // Latest callback without restarting the timers when the form re-renders.
  const doneCb = useRef(onDone);
  doneCb.current = onDone;
  const finish = () => {
    if (done.current) return;
    done.current = true;
    doneCb.current();
  };

  useEffect(() => {
    const sound = setTimeout(() => playUISound("success"), 420);
    const out = setTimeout(() => root.current?.classList.add("intro-out"), OUT);
    const end = setTimeout(finish, LENGTH);
    window.addEventListener("keydown", finish);
    return () => {
      clearTimeout(sound);
      clearTimeout(out);
      clearTimeout(end);
      window.removeEventListener("keydown", finish);
    };
  }, []);

  // Into <body>: the frosted sign-in card (backdrop-filter) would otherwise pin "fixed" to itself.
  return createPortal(
    <div
      ref={root}
      className="intro fixed inset-0 z-[100] flex cursor-pointer items-center justify-center overflow-hidden bg-panel"
      onClick={finish}
      role="status"
      aria-live="polite"
      aria-label={`ยินดีต้อนรับ คุณ${name} กำลังเปิดระบบ`}
    >
      {/* Orange burst and rings expanding from the centre, over faint engineering paper. */}
      <span className="intro-grid absolute inset-0" aria-hidden="true" />
      <span className="intro-burst absolute left-1/2 top-1/2 h-[140vmax] w-[140vmax] rounded-full" aria-hidden="true" />
      <span className="intro-ring absolute left-1/2 top-1/2 h-[46vmin] w-[46vmin] rounded-full border-2 border-brand/50" aria-hidden="true" />
      <span className="intro-ring absolute left-1/2 top-1/2 h-[46vmin] w-[46vmin] rounded-full border border-amber-400/50 [animation-delay:260ms]" aria-hidden="true" />
      {Array.from({ length: 14 }, (_, i) => (
        <span key={i} className="intro-spark absolute left-1/2 top-1/2 h-2 w-2 rounded-full bg-brand" style={{ "--a": `${(i / 14) * 360}deg`, animationDelay: `${120 + (i % 3) * 60}ms` } as React.CSSProperties} aria-hidden="true" />
      ))}

      <div className="intro-content relative flex flex-col items-center px-6 text-center">
        <div className="intro-gears h-[min(44vmin,290px)] w-[min(66vmin,430px)]" aria-hidden="true">
          <GlScene variant="gears" />
        </div>
        <div className="intro-logo -mt-2 flex items-center gap-3" aria-hidden="true">
          <Logo size={44} src={brand.logoUrl} />
          <span className="text-left">
            <span className="block text-lg font-bold leading-tight tracking-tight text-fg">{brand.name}</span>
            <span className="block font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-brand">Command Center</span>
          </span>
        </div>
        <p className="intro-hello mt-7 text-[15px] font-medium tracking-wide text-muted">ยินดีต้อนรับ</p>
        <p className="intro-name text-gradient-anim mt-1 text-[30px] font-bold leading-tight tracking-tight sm:text-[40px]">คุณ{name}</p>
        <span className="mt-6 block h-[3px] w-56 overflow-hidden rounded-full bg-line" aria-hidden="true">
          <span className="intro-bar block h-full rounded-full bg-gradient-to-r from-orange-400 via-brand to-amber-400" />
        </span>
        <p className="intro-skip mt-4 text-[11.5px] text-muted">กำลังเปิดระบบ… คลิกหรือกดปุ่มใดก็ได้เพื่อข้าม</p>
      </div>
    </div>,
    document.body,
  );
}
