/**
 * Compact layout (v1.29): one-row page titles, stat chips instead of big tiles, one-row filters, a calmer top bar and a
 * 9-section sidebar with section tabs. On by default; UI_COMPACT=0 brings back the previous layout if ever needed.
 * Server components read it directly; client components get it as a prop.
 */
export const compactUi = () => process.env.UI_COMPACT !== "0";
