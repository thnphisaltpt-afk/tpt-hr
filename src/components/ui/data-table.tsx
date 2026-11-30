import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { cn } from "./cn";
import { EmptyState } from "./empty-state";

export interface Column<T> {
  header: string;
  cell: (row: T, index: number) => ReactNode;
  align?: "left" | "right" | "center";
  className?: string;
  /** Hide on narrow screens to keep tables readable on phones. */
  hideBelow?: "sm" | "md" | "lg" | "xl" | "2xl";
  /** Pin to the right edge while a wide table scrolls (action columns are pinned by default). */
  sticky?: boolean;
}

const isSticky = <T,>(c: Column<T>) => c.sticky ?? (c.header === "การจัดการ" || c.header === "จัดการ");

// "xl" columns are the secondary ones; with the 264px sidebar a 1280–1535px screen leaves ~1000–1100px for the table,
// so they appear from 2xl up instead of scrolling the table sideways on common laptop screens.
const HIDE = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell", xl: "hidden 2xl:table-cell", "2xl": "hidden 2xl:table-cell" };
const ALIGN = { left: "text-left", right: "text-right", center: "text-center" };

/**
 * The one table used across list pages (SRS 2.3). Server-renderable.
 * With `rowHref`, the whole row opens the record (a stretched link); links/buttons in cells still work.
 * Wide tables scroll inside their own card, so the page never scrolls sideways.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  rowHref,
  empty,
  rowClassName,
  flush,
  group,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  rowHref?: (row: T) => string;
  empty?: ReactNode;
  rowClassName?: (row: T) => string | undefined;
  /** Render without the card frame (when already inside a Section). */
  flush?: boolean;
  /** Rows arrive sorted by this key; a heading row is drawn where it changes (e.g. one per category). */
  group?: (row: T) => { key: string; label: ReactNode };
}) {
  if (rows.length === 0) return <div className={flush ? undefined : "card spot"}>{empty ?? <EmptyState />}</div>;
  return (
    <div className={cn("scroll-thin overflow-x-auto", !flush && "card spot")}>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-line bg-surface">
            {columns.map((c, i) => (
              <th
                key={i}
                scope="col"
                className={cn(
                  "whitespace-nowrap px-3 py-2 text-[11.5px] font-semibold tracking-[0.04em] text-muted first:pl-4 last:pr-4",
                  ALIGN[c.align ?? "left"],
                  c.hideBelow && HIDE[c.hideBelow],
                  isSticky(c) && "dt-sticky md:sticky md:right-0 md:z-[2]",
                  c.className,
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => {
            const href = rowHref?.(row);
            const g = group?.(row);
            const head = g && (r === 0 || group!(rows[r - 1]).key !== g.key);
            return (
              <Fragment key={rowKey(row)}>
              {head && (
                <tr className="dt-group border-b border-line bg-surface">
                  <th scope="rowgroup" colSpan={columns.length} className="px-4 pb-1.5 pt-3 text-left text-[12.5px] font-semibold text-fg">
                    {g.label}
                  </th>
                </tr>
              )}
              <tr
                data-row-link={href ? "" : undefined}
                className={cn("dt-row border-b border-line/70 transition-colors duration-150 last:border-0 hover:bg-surface-2", rowClassName?.(row))}
              >
                {columns.map((c, i) => (
                  <td
                    key={i}
                    className={cn("px-3 py-2 align-middle first:pl-4 last:pr-4", ALIGN[c.align ?? "left"], c.hideBelow && HIDE[c.hideBelow], isSticky(c) && "dt-sticky md:sticky md:right-0 md:z-[2]", c.className)}
                  >
                    {i === 0 && href && <Link href={href} prefetch={false} data-row-anchor="" className="absolute inset-0" aria-hidden="true" tabIndex={-1} />}
                    {c.cell(row, r)}
                  </td>
                ))}
              </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
