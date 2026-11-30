import { QuickTags } from "./quick-tags";

export interface CategoryTab {
  value: string;
  label: string;
  count: number;
  /** Items needing attention in this category (e.g. low stock); shown as a small red count. */
  alert?: number;
}

/**
 * Category chips for a list without a filter form (v1.30; v1.53 folds them into the quick-tag tray, like the chips
 * under every filter form). Each chip keeps the other parameters in the URL and swaps only ?categoryId=.
 */
export function CategoryTabs({
  basePath,
  tabs,
  name = "categoryId",
  label = "ประเภท",
}: {
  basePath: string;
  /** Kept for callers; the chips read the current URL themselves. */
  params?: URLSearchParams;
  tabs: CategoryTab[];
  current?: string;
  name?: string;
  label?: string;
}) {
  return <QuickTags bare basePath={basePath} groups={[{ name, label, options: tabs }]} />;
}
