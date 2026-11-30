import type { ReactNode } from "react";
import type { Tone } from "@/lib/status-labels";
import { cn } from "./cn";

const TONES: Record<Tone, string> = {
  neutral: "bg-surface-2 text-muted ring-line",
  // Colours live in globals.css (.badge-*) so night mode can swap them.
  info: "badge-info",
  warning: "badge-warning",
  success: "badge-success",
  danger: "badge-danger",
  brand: "bg-brand-soft text-brand-ink ring-brand-tint",
};

/** Status is always text + colour, never colour alone (SRS 2.3). */
export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-[3px] text-[12px] font-semibold leading-none ring-1 ring-inset",
        TONES[tone],
        className,
      )}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      {children}
    </span>
  );
}

export function StatusBadge({ map, value }: { map: Record<string, { label: string; tone: Tone }>; value: string }) {
  const s = map[value] ?? { label: value, tone: "neutral" as Tone };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
