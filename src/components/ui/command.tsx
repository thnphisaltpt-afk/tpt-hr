import Link from "next/link";
import type { ReactNode } from "react";
import { IconTile, type TileTone } from "@/components/fx/icon-tile";
import { cn } from "./cn";
import { compactUi } from "@/lib/ui-mode";

export type KpiAccent =
  "none" | "brand" | "success" | "warning" | "info" | "danger" | "steel";

const EDGE: Record<KpiAccent, string> = {
  none: "",
  brand: "bg-brand",
  success: "bg-success",
  warning: "bg-warning",
  info: "bg-info",
  danger: "bg-danger",
  steel: "bg-idle",
};
const VALUE: Record<KpiAccent, string> = {
  none: "text-fg",
  brand: "text-brand-ink",
  success: "text-success",
  warning: "text-warning",
  info: "text-info",
  danger: "text-danger",
  steel: "text-fg",
};

/** Figure tile of the "Industrial Command" layout: small label, big tabular figure, one line of context, optional colored bottom edge. */
export function Kpi({
  label,
  value,
  unit,
  hint,
  aside,
  icon,
  tone = "brand",
  accent = "none",
  colorValue,
  featured,
  compact,
  href,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  hint?: ReactNode;
  aside?: ReactNode;
  icon?: string;
  tone?: TileTone;
  accent?: KpiAccent;
  /** Paint the figure in the accent color (figures that are a status, not plain amounts). */
  colorValue?: boolean;
  /** Tinted tile for the one figure the page is about. */
  featured?: boolean;
  /** Smaller figure for tiles in a tight five-across row. */
  compact?: boolean;
  href?: string;
  className?: string;
}) {
  if (compactUi() && !compact) {
    // Compact layout: a one-line chip (colored mark, label, figure); the context line becomes its tooltip.
    // Tiles that ask for `compact` (the dashboard flip cards) keep their tile shape.
    const chip = (
      <>
        <span
          className={cn(
            "h-7 w-1 shrink-0 rounded-full",
            accent === "none" ? "bg-line-strong" : EDGE[accent],
          )}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-muted">
          {label}
        </span>
        <span
          className={cn(
            "shrink-0 font-mono text-[19px] font-bold leading-none tabular-nums",
            colorValue ? VALUE[accent] : "text-fg",
          )}
        >
          {value}
        </span>
        {unit && (
          <span className="shrink-0 text-[11px] text-muted">{unit}</span>
        )}
      </>
    );
    const tip =
      [
        typeof label === "string" ? label : null,
        typeof hint === "string" ? hint : null,
      ]
        .filter(Boolean)
        .join(" · ") || undefined;
    const ccls = cn(
      "card relative flex items-center gap-2.5 px-3 py-2.5",
      href && "card-interactive",
      className,
    );
    return href ? (
      <Link href={href} className={ccls} title={tip}>
        {chip}
      </Link>
    ) : (
      <div className={ccls} title={tip}>
        {chip}
      </div>
    );
  }
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            "text-[12.5px] font-semibold leading-snug",
            featured ? "text-brand-ink" : "text-muted",
          )}
        >
          {label}
        </span>
        {icon && <IconTile icon={icon} tone={tone} size={36} />}
      </div>
      <div className="stat-value mt-2 flex flex-wrap items-baseline gap-x-1.5">
        <span
          className={cn(
            "min-w-0 break-all font-mono font-bold leading-tight tracking-tight tabular-nums",
            compact ? "text-[22px]" : "text-[26px] xl:text-[28px]",
            colorValue ? VALUE[accent] : "text-fg",
          )}
        >
          {value}
        </span>
        {unit && <span className="text-xs font-medium text-muted">{unit}</span>}
      </div>
      {(hint || aside) && (
        <div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-0.5 pt-3 text-[11.5px] leading-snug text-muted">
          <span className="min-w-0">{hint}</span>
          {aside && (
            <span className="shrink-0 font-medium text-fg/80">{aside}</span>
          )}
        </div>
      )}
      {accent !== "none" && (
        <span
          className={cn("absolute inset-x-0 bottom-0 h-[3px]", EDGE[accent])}
          aria-hidden="true"
        />
      )}
    </>
  );
  const cls = cn(
    "card spot relative flex min-h-[124px] flex-col overflow-hidden p-4",
    featured && "border-brand/25 bg-brand-soft",
    href && "card-interactive",
    className,
  );
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Module card with a header row: icon, title, subtitle, trailing control. */
export function Panel({
  icon,
  tone = "brand",
  title,
  subtitle,
  aside,
  flush,
  className,
  children,
}: {
  icon?: string;
  tone?: TileTone;
  title: ReactNode;
  subtitle?: ReactNode;
  aside?: ReactNode;
  /** Content runs edge to edge (tables). */
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "card spot flex min-w-0 flex-col overflow-hidden",
        className,
      )}
    >
      <header
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 px-4 pt-4",
          flush ? "border-b border-line pb-3" : "",
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {icon && <IconTile icon={icon} tone={tone} size={30} />}
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold leading-tight text-fg">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-xs text-muted">{subtitle}</p>
            )}
          </div>
        </div>
        {aside}
      </header>
      <div className={cn("min-w-0 flex-1", flush ? "" : "p-4")}>{children}</div>
    </section>
  );
}

/** Right-hand detail panel for the row picked in a list (?selected=). */
export function Inspector({
  eyebrow,
  title,
  subtitle,
  badge,
  children,
  className,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  badge?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn("card spot min-w-0 p-4", className)}
      aria-label="รายละเอียดรายการที่เลือก"
    >
      {eyebrow && (
        <p className="font-mono text-xs font-semibold text-brand-ink">
          {eyebrow}
        </p>
      )}
      <h2 className="mt-0.5 text-lg font-bold leading-snug text-fg">{title}</h2>
      {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
      {badge && <div className="mt-1.5 flex flex-wrap gap-1.5">{badge}</div>}
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

/** Label/value pairs inside an Inspector. */
export function Facts({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-lg border border-line bg-surface p-3 text-[12.5px]">
      {items.map(([k, v], i) => (
        <div key={i} className="min-w-0">
          <dt className="text-[11px] text-muted">{k}</dt>
          <dd className="break-words font-medium text-fg">{v || "-"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Vertical list of dated steps; a step without a date is still to come. */
export function Steps({
  items,
}: {
  items: {
    label: ReactNode;
    detail?: ReactNode;
    at?: ReactNode;
    done: boolean;
  }[];
}) {
  return (
    <ol className="space-y-2.5">
      {items.map((s, i) => (
        <li key={i} className="flex gap-2.5 text-[13px]">
          <span
            className={cn(
              "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
              s.done
                ? "border-success bg-success"
                : "border-line-strong bg-panel",
            )}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                "block font-medium",
                s.done ? "text-fg" : "text-muted",
              )}
            >
              {s.label}
            </span>
            {s.detail && (
              <span className="block text-xs text-muted">{s.detail}</span>
            )}
          </span>
          {s.at && (
            <span className="shrink-0 text-[11.5px] text-muted">{s.at}</span>
          )}
        </li>
      ))}
    </ol>
  );
}
