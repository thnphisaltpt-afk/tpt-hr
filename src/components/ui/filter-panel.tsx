"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { buttonClass } from "./button";
import { cn } from "./cn";
import { Icon } from "./icon";
import { QuickTags, type TagGroup } from "./quick-tags";

const TOOLBAR_SPAN: Record<number, string> = {
  1: "lg:col-span-1",
  2: "lg:col-span-2",
  3: "lg:col-span-3",
  4: "lg:col-span-4",
};

/**
 * Layout + the advanced-filter toggle for FilterBar. Folded filters stay in the form (only hidden), so they
 * still submit; the panel starts open whenever one of them is in use.
 */
export function FilterPanel({
  basePath,
  hidden,
  primary,
  advanced,
  primarySlots,
  activeCount,
  advancedActive,
  compact,
  tags = [],
}: {
  tags?: TagGroup[];
  basePath: string;
  hidden: ReactNode;
  primary: ReactNode;
  advanced: ReactNode | null;
  /** Grid columns the primary filters use on large screens (the toolbar takes the rest of the row). */
  primarySlots: number;
  activeCount: number;
  advancedActive: number;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(advancedActive > 0);
  // The toolbar fills what the primary filters leave of the 4-column row (a full row of its own when they use all 4).
  const span =
    TOOLBAR_SPAN[primarySlots >= 4 ? 4 : 4 - primarySlots] ?? TOOLBAR_SPAN[4];
  const toolbar = (
    <div
      className={cn(
        "flex flex-wrap items-center justify-end gap-2 sm:col-span-2",
        span,
      )}
    >
      {advanced && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={cn(
            buttonClass("secondary", "sm"),
            open && "border-brand/45 bg-brand-soft/60",
          )}
        >
          <Icon name="sliders" size={14} />
          {compact ? "ตัวกรอง" : "ตัวกรองขั้นสูง"}
          {advancedActive > 0 && (
            <span className="rounded-full bg-brand px-1.5 text-[10.5px] font-bold leading-4 text-white">
              {advancedActive}
            </span>
          )}
          <span
            className={cn(
              "transition-transform duration-200",
              open && "rotate-180",
            )}
          >
            <Icon name="chevronDown" size={14} />
          </span>
        </button>
      )}
      {activeCount > 0 && (
        <Link href={basePath} className={buttonClass("ghost", "sm")}>
          <Icon name="reset" size={14} />
          ล้างตัวกรอง
        </Link>
      )}
      <button
        type="submit"
        className={buttonClass("primary", "sm", "min-w-[5.5rem]")}
      >
        <Icon name="search" size={14} />
        ค้นหา
      </button>
    </div>
  );

  return (
    <form
      method="get"
      action={basePath}
      className={cn(
        "card no-print mb-4",
        compact ? "p-2.5" : "glass-card spot p-3 sm:p-4",
      )}
      role="search"
    >
      {hidden}
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {primary}
        {toolbar}
      </div>
      {advanced && (
        <div
          className={cn(
            "grid grid-cols-1 gap-3 border-t border-dashed border-line sm:grid-cols-2 lg:grid-cols-4",
            open ? "mt-4 pt-4" : "hidden",
          )}
        >
          {advanced}
        </div>
      )}
      {tags.length > 0 && <QuickTags basePath={basePath} groups={tags} />}
      {activeCount > 0 && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
          <span
            className="h-1.5 w-1.5 rounded-full bg-brand"
            aria-hidden="true"
          />
          ใช้ตัวกรองอยู่ {activeCount} รายการ
        </p>
      )}
    </form>
  );
}
