import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { Tone } from "@/lib/status-labels";
import { cn } from "./cn";
import { IconTile, type TileTone } from "@/components/fx/icon-tile";
import { Icon } from "./icon";

const INK: Record<Tone, string> = {
  neutral: "text-fg",
  info: "text-fg",
  warning: "text-warning",
  success: "text-fg",
  danger: "text-danger",
  brand: "text-fg",
};
const TILE: Record<Tone, TileTone> = { neutral: "brand", brand: "brand", info: "info", success: "success", warning: "warning", danger: "danger" };
const RAIL: Record<Tone, string> = { neutral: "", brand: "bg-brand", info: "bg-info", success: "bg-success", warning: "bg-warning", danger: "bg-danger" };

/** Dashboard figure card; clicking opens the related list (SRS 3.5). A coloured rail marks figures that need attention. */
export function StatCard({
  label,
  value,
  hint,
  href,
  icon,
  tone = "neutral",
  className,
  style,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  href: string;
  icon: string;
  tone?: Tone;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <Link href={href} style={style} className={cn("card card-interactive group relative flex min-h-[132px] flex-col overflow-hidden p-4 sm:p-5", className)}>
      {RAIL[tone] && <span className={cn("absolute inset-y-0 left-0 w-[3px]", RAIL[tone])} aria-hidden="true" />}
      <div className="flex items-start justify-between gap-3">
        <span className="text-[13px] font-medium leading-snug text-muted">{label}</span>
        <IconTile icon={icon} tone={TILE[tone]} size={42} />
      </div>
      {/* Proportional digits for a standalone figure. */}
      <div className={cn("stat-value mt-1.5 text-[30px] font-bold leading-none tracking-tight", INK[tone])}>{value}</div>
      <div className="mt-auto flex items-end justify-between gap-2 pt-3">
        <span className="min-w-0 text-xs text-muted">{hint}</span>
        <span className="flex shrink-0 items-center gap-0.5 text-[11.5px] font-semibold text-brand opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
          ดูรายการ <Icon name="arrowRight" size={13} />
        </span>
      </div>
    </Link>
  );
}
