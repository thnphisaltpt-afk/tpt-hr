import Link from "next/link";
import { cn } from "./cn";
import { Icon } from "./icon";

/** Link-based pagination that keeps every current filter in the URL. */
export function Pagination({
  basePath,
  params,
  page,
  totalPages,
  total,
  pageSize,
}: {
  basePath: string;
  params: Record<string, string | undefined>;
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
}) {
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v && k !== "page") sp.set(k, v);
    sp.set("page", String(p));
    return `${basePath}?${sp}`;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const pages = Array.from(new Set([1, page - 1, page, page + 1, totalPages]))
    .filter((p) => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b);

  const item = "flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-[13px] font-medium tabular-nums transition-colors";
  const idle = "text-fg/80 hover:bg-brand-soft hover:text-brand";
  return (
    <nav aria-label="แบ่งหน้า" className="no-print mt-3 flex flex-col items-center justify-between gap-2 px-1 text-[13px] text-muted sm:flex-row">
      <span className="tabular-nums">
        แสดง <span className="font-semibold text-fg">{from.toLocaleString()}–{to.toLocaleString()}</span> จาก <span className="font-semibold text-fg">{total.toLocaleString()}</span> รายการ
      </span>
      {totalPages > 1 && (
        <div className="flex items-center gap-0.5 rounded-lg border border-line bg-panel p-1 shadow-card">
          {page > 1 ? (
            <Link href={href(page - 1)} className={cn(item, idle, "group")} aria-label="หน้าก่อนหน้า">
              <Icon name="chevronLeft" size={16} />
            </Link>
          ) : (
            <span className={cn(item, "opacity-35")} aria-hidden="true">
              <Icon name="chevronLeft" size={16} />
            </span>
          )}
          {pages.map((p, i) => (
            <span key={p} className="flex items-center">
              {i > 0 && pages[i - 1] !== p - 1 && <span className="px-1 text-muted">…</span>}
              <Link href={href(p)} aria-current={p === page ? "page" : undefined} className={cn(item, p === page ? "bg-brand font-semibold text-on-brand shadow-brand" : idle)}>
                {p}
              </Link>
            </span>
          ))}
          {page < totalPages ? (
            <Link href={href(page + 1)} className={cn(item, idle, "group")} aria-label="หน้าถัดไป">
              <Icon name="chevronRight" size={16} />
            </Link>
          ) : (
            <span className={cn(item, "opacity-35")} aria-hidden="true">
              <Icon name="chevronRight" size={16} />
            </span>
          )}
        </div>
      )}
    </nav>
  );
}
