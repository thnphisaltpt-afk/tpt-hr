import type { ReactNode } from "react";
import { ButtonLink } from "./button";
import { cn } from "./cn";
import { Icon } from "./icon";
import { InfoTip } from "./info-tip";
import { PageIcon } from "./page-icon";
import { GlScene } from "@/components/fx/gl-scene";
import { ScrollParallax } from "@/components/fx/interactive";
import { compactUi } from "@/lib/ui-mode";

/**
 * Decoration behind page and detail headers: WebGL light ribbons and the blueprint grid, drifting at different
 * speeds while the page scrolls (parallax). Clipped in its own layer so pop-ups in the header are never cut off.
 */
function HeroBackdrop() {
  return (
    <span
      className="no-print pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
      aria-hidden="true"
    >
      <span
        data-speed="-0.16"
        className="absolute -bottom-16 -top-16 inset-x-0 block"
      >
        <GlScene variant="aurora" />
      </span>
      <span
        data-speed="0.08"
        className="bg-blueprint absolute inset-y-0 right-0 block w-1/2"
      />
      <span className="absolute inset-y-0 left-0 block w-[3px] bg-gradient-to-b from-orange-400 via-brand to-orange-600" />
    </span>
  );
}

/**
 * Page title band: module icon, title, one short line, actions on the right, then a hairline with an orange lead.
 * Longer rules go into `help` (ⓘ) instead of the page. The icon follows the menu unless `icon` is given.
 */
export function PageHeader({
  title,
  description,
  help,
  actions,
  icon,
}: {
  title: string;
  description?: string;
  help?: ReactNode;
  actions?: ReactNode;
  icon?: string;
}) {
  if (compactUi()) {
    // Compact: one row, title (description and rules behind the info button) left, actions right.
    const tip = description || help;
    return (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="flex min-w-0 items-center gap-2 text-[21px] font-bold leading-tight tracking-tight text-fg">
          <span className="min-w-0">{title}</span>
          {tip && (
            <InfoTip align="start">
              {description}
              {description && help ? (
                <span className="mt-1.5 block">{help}</span>
              ) : (
                help
              )}
            </InfoTip>
          )}
        </h1>
        {actions && (
          <div className="no-print flex flex-wrap items-center gap-2">
            {actions}
          </div>
        )}
      </div>
    );
  }
  return (
    <ScrollParallax className="mb-6">
      <div className="page-hero card spot group relative">
        <HeroBackdrop />
        <div className="relative flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex min-w-0 items-center gap-4">
            <PageIcon icon={icon} className="no-print" />
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 text-[22px] font-bold leading-tight tracking-tight text-fg sm:text-[27px]">
                <span className="title-kinetic min-w-0">{title}</span>
                {help && <InfoTip align="start">{help}</InfoTip>}
              </h1>
              <span className="title-underline" aria-hidden="true" />
              {description && (
                <p className="rise-in mt-1.5 text-sm text-muted [animation-delay:220ms]">
                  {description}
                </p>
              )}
            </div>
          </div>
          {actions && (
            <div className="no-print flex flex-wrap items-center gap-2 sm:justify-end">
              {actions}
            </div>
          )}
        </div>
      </div>
    </ScrollParallax>
  );
}

/**
 * Numbered section for detail pages ("ส่วนที่ 1, 2, 3", SRS 2.3). `collapsible` sections (history, logs)
 * stay on the page but start folded so the main content reads first.
 */
export function Section({
  index,
  title,
  children,
  aside,
  collapsible,
  defaultOpen = true,
  count,
  flush,
}: {
  index?: number;
  title: string;
  children: ReactNode;
  aside?: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  count?: number;
  /** Content (usually a table) runs edge to edge inside the card. */
  flush?: boolean;
}) {
  const heading = (
    <span className="flex min-w-0 items-center gap-2.5 text-[15px] font-semibold text-fg">
      {index != null && !compactUi() && (
        <span className="flex h-6 min-w-[28px] items-center justify-center rounded-md bg-gradient-to-br from-orange-400 to-orange-600 px-1 font-mono text-[11px] font-bold text-white shadow-[0_4px_10px_-4px_rgb(234_88_12/0.6),inset_0_1px_0_rgb(255_255_255/0.35)]">
          {String(index).padStart(2, "0")}
        </span>
      )}
      <span className="min-w-0">{title}</span>
      {count != null && (
        <span className="rounded-full border border-line bg-surface px-2 py-px text-[11px] font-semibold tabular-nums text-muted">
          {count}
        </span>
      )}
    </span>
  );
  if (collapsible) {
    return (
      <details
        open={defaultOpen}
        className="card spot group/sec overflow-hidden"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-surface/70 [&::-webkit-details-marker]:hidden">
          {heading}
          <span className="flex items-center gap-3">
            {aside}
            <span className="flex items-center gap-1 text-xs font-medium text-muted">
              <span className="group-open/sec:hidden">แสดง</span>
              <span className="hidden group-open/sec:inline">ซ่อน</span>
              <span className="transition-transform duration-200 group-open/sec:rotate-180">
                <Icon name="chevronDown" size={15} />
              </span>
            </span>
          </span>
        </summary>
        <div className={cn("border-t border-line", flush ? "" : "px-5 py-4")}>
          {children}
        </div>
      </details>
    );
  }
  return (
    <section className="card spot overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        {heading}
        {aside}
      </div>
      <div className={cn("border-t border-line", flush ? "" : "px-5 py-4")}>
        {children}
      </div>
    </section>
  );
}

/** Label/value grid. Values are the visual focus; labels are small and quiet. */
export function DefinitionGrid({
  items,
  cols = 3,
}: {
  items: { label: string; value: ReactNode }[];
  cols?: 1 | 2 | 3;
}) {
  return (
    <dl
      className={cn(
        "grid grid-cols-1 gap-x-8 gap-y-4",
        cols >= 2 && "sm:grid-cols-2",
        cols === 3 && "lg:grid-cols-3",
      )}
    >
      {items.map((i) => (
        <div key={i.label} className="min-w-0 border-l-2 border-line pl-3">
          <dt className="text-[12.5px] text-muted">{i.label}</dt>
          <dd className="mt-0.5 break-words text-sm font-medium text-fg">
            {i.value ?? "-"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Compact stacked key/value list for the side column of detail pages. */
export function MetaList({
  items,
}: {
  items: { label: string; value: ReactNode }[];
}) {
  return (
    <dl className="divide-y divide-line">
      {items.map((i) => (
        <div
          key={i.label}
          className="flex items-start justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
        >
          <dt className="shrink-0 text-[13px] text-muted">{i.label}</dt>
          <dd className="min-w-0 break-words text-right text-sm font-medium text-fg">
            {i.value ?? "-"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Detail page frame: a summary header (title, status, workflow, actions) over a two-column body —
 * main content left, people/dates/history right (stacked on small screens).
 */
export function DetailHeader({
  title,
  subtitle,
  status,
  stepper,
  actions,
  printHref,
  alert,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  status?: ReactNode;
  stepper?: ReactNode;
  actions?: ReactNode;
  /** A4 evidence printout of this document; shown to everyone who can open the page. */
  printHref?: string;
  alert?: ReactNode;
}) {
  if (compactUi()) {
    return (
      <div className="card mb-4 p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[21px] font-bold leading-tight tracking-tight text-fg">
                {title}
              </h1>
              {status}
            </div>
            {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
          </div>
          {(actions || printHref) && (
            <div className="no-print flex shrink-0 flex-wrap items-center gap-2">
              {printHref && (
                <ButtonLink href={printHref} variant="secondary" size="sm">
                  <Icon name="printer" size={15} /> พิมพ์
                </ButtonLink>
              )}
              {actions}
            </div>
          )}
        </div>
        {stepper && (
          <div className="mt-3 border-t border-line pt-3">{stepper}</div>
        )}
        {alert && <div className="mt-3">{alert}</div>}
      </div>
    );
  }
  return (
    <ScrollParallax className="mb-5">
      <div className="page-hero card spot group relative">
        <HeroBackdrop />
        <div className="relative p-5 sm:p-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="flex min-w-0 items-start gap-4">
              <PageIcon className="no-print mt-0.5 hidden sm:inline-flex" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="title-kinetic text-[22px] font-bold leading-tight tracking-tight text-fg sm:text-[27px]">
                    {title}
                  </h1>
                  <span className="rise-in [animation-delay:300ms]">
                    {status}
                  </span>
                </div>
                {subtitle && (
                  <p className="rise-in mt-1.5 text-sm text-muted [animation-delay:220ms]">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
            {(actions || printHref) && (
              <div className="no-print flex shrink-0 flex-wrap items-center gap-2">
                {printHref && (
                  <ButtonLink href={printHref} variant="secondary" size="sm">
                    <Icon name="printer" size={15} /> พิมพ์
                  </ButtonLink>
                )}
                {actions}
              </div>
            )}
          </div>
          {stepper && (
            <div className="mt-5 border-t border-line pt-4">{stepper}</div>
          )}
          {alert && <div className="mt-4">{alert}</div>}
        </div>
      </div>
    </ScrollParallax>
  );
}

export function DetailBody({
  main,
  aside,
}: {
  main: ReactNode;
  aside: ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] 2xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-5">{main}</div>
      <aside className="space-y-5">{aside}</aside>
    </div>
  );
}

/** Small titled card for the side column. */
export function SideCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="card glass-card spot p-4">
      <h2 className="mb-3 flex items-center gap-2 text-[13px] font-semibold tracking-wide text-fg/80">
        <span
          className="h-3.5 w-[3px] rounded-full bg-brand"
          aria-hidden="true"
        />
        {title}
      </h2>
      {children}
    </section>
  );
}

const NOTICE: Record<
  "warning" | "danger" | "info" | "success",
  { cls: string; icon: string }
> = {
  warning: {
    cls: "border-warning/35 bg-warning/[0.06] text-warning",
    icon: "alert",
  },
  danger: {
    cls: "border-danger/30 bg-danger/[0.05] text-danger",
    icon: "alert",
  },
  info: { cls: "border-info/30 bg-info/[0.05] text-info", icon: "info" },
  success: {
    cls: "border-success/30 bg-success/[0.06] text-success",
    icon: "check",
  },
};

/** Coloured notice used for things the user must act on (not general explanations). */
export function Notice({
  tone = "warning",
  children,
}: {
  tone?: "warning" | "danger" | "info" | "success";
  children: ReactNode;
}) {
  const n = NOTICE[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : undefined}
      className={cn(
        "flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm",
        n.cls,
      )}
    >
      <Icon name={n.icon} size={16} className="mt-0.5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
