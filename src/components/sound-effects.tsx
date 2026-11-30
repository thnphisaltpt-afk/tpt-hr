"use client";

import { useEffect } from "react";
import { playUISound, type UISound } from "@/lib/ui-sound";

const CLICKABLE = 'button, a[href], summary, [role="tab"], [role="menuitem"], [data-sound], input[type="checkbox"], input[type="radio"], input[type="submit"]';

/**
 * One document-level listener (mounted once in the root layout) gives every button, link, tab, menu and switch
 * its click sound, so no page code changes. `data-sound="none|delete|toggle|…"` on an element overrides it.
 * Typing, scrolling and hovering make no sound.
 */
export function SoundEffects() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.(CLICKABLE);
      if (!el || el.closest('[data-sound="none"]')) return;
      const explicit = el.getAttribute("data-sound") as UISound | null;
      const isSwitch = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio");
      playUISound(explicit ?? (isSwitch ? "toggle" : "click"));
    };
    const onChange = (e: Event) => {
      if (e.target instanceof HTMLSelectElement && !e.target.closest('[data-sound="none"]')) playUISound("click");
    };
    document.addEventListener("click", onClick);
    document.addEventListener("change", onChange);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("change", onChange);
    };
  }, []);
  return null;
}
