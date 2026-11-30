"use client";

import { useEffect, useRef } from "react";

/**
 * Remembers what was picked last time in some fields of a form (per browser) and fills them in on the next new
 * document, e.g. the shop on a purchase order or the category and location of new materials.
 * Place it inside the <form>. It only fills fields that are still empty and only with a value that is still offered,
 * and saves the values when the form is submitted. Use it on "new" forms only, never when editing.
 */
export function RememberFields({
  scope,
  names,
}: {
  scope: string;
  names: string[];
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const key = (n: string) => `em-remember:${scope}:${n}`;
    const field = (n: string) =>
      form.elements.namedItem(n) as HTMLSelectElement | HTMLInputElement | null;
    for (const n of names) {
      const el = field(n);
      if (!el || el.value) continue;
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(key(n));
      } catch {
        /* storage unavailable (private window): nothing to fill */
      }
      if (!saved) continue;
      if (
        el instanceof HTMLSelectElement &&
        ![...el.options].some((o) => o.value === saved)
      )
        continue;
      el.value = saved;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const save = () => {
      for (const n of names) {
        const v = field(n)?.value;
        try {
          if (v) localStorage.setItem(key(n), v);
        } catch {
          /* ignore */
        }
      }
    };
    form.addEventListener("submit", save);
    return () => form.removeEventListener("submit", save);
  }, [scope, names]);
  return <span ref={ref} hidden />;
}
