import {
  Children,
  cloneElement,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { FilterPanel } from "./filter-panel";
import type { TagGroup } from "./quick-tags";
import { Icon } from "./icon";
import { THAI_MONTHS } from "@/lib/format";
import { compactUi } from "@/lib/ui-mode";

/** Grid columns a filter takes on large screens. */
const slotsOf = (el: ReactElement) => (el.type === MonthYearFilter ? 2 : 1);
/** A filter is "in use" when the page passed it a current value. */
const isActive = (el: ReactElement) => {
  const p = el.props as { defaultValue?: unknown; month?: unknown };
  return Boolean(p.defaultValue) || Boolean(p.month);
};
/** Children with fragments (e.g. a from/to/month group) expanded, so each filter is counted on its own. */
const flatten = (nodes: ReactNode): ReactElement[] =>
  Children.toArray(nodes).flatMap((n) =>
    isValidElement(n)
      ? n.type === Fragment
        ? flatten((n.props as { children?: ReactNode }).children)
        : [n]
      : [],
  );

/** A select with more choices than this stays in the form only (too many to read as chips). */
const MAX_TAGS = 30;

/**
 * Filters above a table (SRS 2.2). A plain GET form: filters live in the URL, so they survive reload,
 * can be shared, and the server re-queries with them — no client-only filtering.
 * Up to one row of filters stays visible; anything beyond folds into "ตัวกรองขั้นสูง".
 * v1.53: every select also appears as quick tags (แท็กลัด) under the form, which apply with one click;
 * `tagCounts` adds per-choice counts (name → value → count / alert), e.g. items per category.
 */
export function FilterBar({
  basePath,
  children,
  tagCounts,
}: {
  basePath: string;
  children: ReactNode;
  tagCounts?: Record<string, Record<string, { count: number; alert?: number }>>;
}) {
  const items = flatten(children).map((el, i) =>
    cloneElement(el, { key: `f${i}` }),
  );
  const hidden = items.filter((el) => el.type === "input");
  const fields = items.filter((el) => el.type !== "input");
  const total = fields.reduce((n, el) => n + slotsOf(el), 0);

  let primary = fields;
  let advanced: ReactElement[] = [];
  if (compactUi() && fields.length > 1) {
    // Compact: the search box stays in the row; every other filter folds into "ตัวกรอง".
    primary = fields.slice(0, 1);
    advanced = fields.slice(1);
  } else if (total > 4) {
    // Keep three columns of filters beside the toolbar; the rest go to the advanced panel.
    let used = 0;
    let cut = fields.length;
    for (let i = 0; i < fields.length; i++) {
      const s = slotsOf(fields[i]);
      if (used + s > 3) {
        cut = i;
        break;
      }
      used += s;
    }
    primary = fields.slice(0, cut);
    advanced = fields.slice(cut);
  }

  const tags: TagGroup[] = fields
    .filter((el) => el.type === FilterSelect)
    .map((el) => el.props as { name: string; label: string; options: { value: string; label: string }[] })
    .filter((p) => p.options.length > 0 && p.options.length <= MAX_TAGS)
    .map((p) => ({
      name: p.name,
      label: p.label,
      options: p.options.map((o) => {
        const c = tagCounts?.[p.name];
        return c ? { ...o, count: c[o.value]?.count ?? 0, alert: c[o.value]?.alert } : o;
      }),
    }));
  // remount the form when the filters in the URL change (a tag click), so its fields show the new values
  const key = fields.map((el) => JSON.stringify((el.props as { defaultValue?: unknown; month?: unknown; year?: unknown }).defaultValue ?? [(el.props as { month?: unknown }).month, (el.props as { year?: unknown }).year])).join("|");

  return (
    <FilterPanel
      key={key}
      tags={tags}
      basePath={basePath}
      hidden={hidden}
      primary={primary}
      advanced={advanced.length ? advanced : null}
      primarySlots={primary.reduce((n, el) => n + slotsOf(el), 0)}
      activeCount={fields.filter(isActive).length}
      advancedActive={advanced.filter(isActive).length}
      compact={compactUi()}
    />
  );
}

const LABEL = "mb-1.5 block text-xs font-semibold text-fg/70";

export function FilterInput({
  label,
  name,
  defaultValue,
  placeholder,
  type = "text",
}: {
  label: string;
  name: string;
  defaultValue?: string;
  placeholder?: string;
  type?: string;
}) {
  const search = name === "q";
  return (
    <label className="block">
      <span className={LABEL}>{label}</span>
      <span className="relative block">
        {search && (
          <Icon
            name="search"
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
        )}
        <input
          className={search ? "input pl-9" : "input"}
          name={name}
          type={type}
          defaultValue={defaultValue}
          placeholder={placeholder}
        />
      </span>
    </label>
  );
}

export function FilterSelect({
  label,
  name,
  defaultValue,
  options,
  allLabel = "ทั้งหมด",
}: {
  label: string;
  name: string;
  defaultValue?: string;
  options: { value: string; label: string }[];
  allLabel?: string;
}) {
  return (
    <label className="block">
      <span className={LABEL}>{label}</span>
      <select className="input" name={name} defaultValue={defaultValue ?? ""}>
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Month + year selector (SRS 18.2). Submits ?month=&year= which pages turn into a real date-range query.
 * "ทุกเดือน" (empty month) means no month filter.
 */
export function MonthYearFilter({
  month,
  year,
  years,
}: {
  month?: number;
  year?: number;
  years: number[];
}) {
  return (
    <div className="grid grid-cols-[minmax(9rem,1fr)_minmax(6rem,8rem)] gap-2 sm:col-span-2">
      <label className="block">
        <span className={LABEL}>เดือน</span>
        <select
          className="input"
          name="month"
          defaultValue={month ? String(month) : ""}
        >
          <option value="">ทุกเดือน</option>
          {THAI_MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={LABEL}>ปี (ค.ศ.)</span>
        <select
          className="input"
          name="year"
          defaultValue={year ? String(year) : String(years[0])}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y + 543}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
