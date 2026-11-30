/** Link to the Excel export of a list page with its current filters (paging and the picked row left out). */
export function exportHref(list: string, query: URLSearchParams) {
  const q = new URLSearchParams(query);
  q.delete("page");
  q.delete("selected");
  const s = q.toString();
  return `/api/export/${list}${s ? `?${s}` : ""}`;
}
