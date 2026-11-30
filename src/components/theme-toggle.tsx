"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";

/** Cookie that remembers the choice per browser; the root layout reads it so the page is drawn in the right colours. */
export const THEME_COOKIE = "em-theme";

/** Header sun/moon button: switches day and night mode for this browser. */
export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.dataset.theme === "dark"), []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    const root = document.documentElement;
    root.classList.add("theme-switching"); // colours change at once instead of fading element by element
    if (next) root.dataset.theme = "dark";
    else delete root.dataset.theme;
    document.cookie = `${THEME_COOKIE}=${next ? "dark" : "light"}; path=/; max-age=31536000; samesite=lax`;
    window.dispatchEvent(new Event("em-theme-change"));
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-switching")));
  };
  return (
    <button
      type="button"
      onClick={toggle}
      className="group flex h-9 w-9 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-brand"
      aria-pressed={dark}
      aria-label={dark ? "เปลี่ยนเป็นโหมดกลางวัน" : "เปลี่ยนเป็นโหมดกลางคืน"}
      title={dark ? "โหมดกลางคืน: เปิด (กดเพื่อกลับเป็นกลางวัน)" : "โหมดกลางวัน (กดเพื่อเปลี่ยนเป็นกลางคืน)"}
    >
      <Icon name={dark ? "sun" : "moon"} size={19} />
    </button>
  );
}
