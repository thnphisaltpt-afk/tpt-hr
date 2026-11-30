"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Pages opened from "ลงข้อมูลย้อนหลัง" carry ?backdate=1: point the user at the form's date field (marked
 * data-backdate) with a yellow ring, so they set the real date before saving.
 */
export function BackdateFocus() {
  const pathname = usePathname();
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("backdate")) return;
    const t = setTimeout(() => {
      const el = document.querySelector<HTMLElement>("[data-backdate]");
      if (!el) return;
      el.classList.add("backdate-focus");
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      (el.matches("input") ? el : el.querySelector<HTMLElement>("input"))?.focus({ preventScroll: true });
    }, 500);
    return () => clearTimeout(t);
  }, [pathname]);
  return null;
}
