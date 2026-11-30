import type { ReactNode } from "react";
import { cn } from "./cn";

/**
 * Small ⓘ with an explanation on hover/focus — keeps rules and calculation notes available
 * without filling the page with grey text. `align` is the edge the tooltip lines up with:
 * "end" for icons at the right of a header, "start" for icons next to a title.
 */
export function InfoTip({ children, label = "คำอธิบาย", align = "end" }: { children: ReactNode; label?: string; align?: "start" | "end" }) {
  return (
    <span className="group relative inline-flex align-middle">
      <button
        type="button"
        aria-label={label}
        className="flex h-[18px] w-[18px] items-center justify-center rounded-full border border-line-strong bg-panel font-mono text-[10.5px] font-semibold leading-none text-muted transition-colors hover:border-brand hover:text-brand focus:border-brand focus:text-brand"
      >
        i
      </button>
      {/* display:none while hidden so the box never widens the page on small screens */}
      <span
        role="tooltip"
        className={cn(
          "animate-pop pointer-events-none absolute top-full z-30 mt-2 hidden w-72 max-w-[calc(100vw-2rem)] rounded-md border border-line border-t-brand bg-panel p-3 text-left text-xs font-normal leading-relaxed text-fg shadow-pop group-focus-within:block group-hover:block",
          align === "end" ? "right-0" : "left-0",
        )}
      >
        {children}
      </span>
    </span>
  );
}
