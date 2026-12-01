/** Small HR-form constants the browser needs (kept apart from the 36 templates so pages do not download them). */
export interface FormField { key: string; label: string }

/** Forms that are made elsewhere (old app jumped to those screens). */
export const FORM_ELSEWHERE: Record<number, { href: string; note: string }> = {
  14: { href: "/payroll", note: "สลิปเงินเดือนพิมพ์จากหน้าเงินเดือน & สลิป" },
  27: { href: "/warnings", note: "หนังสือเตือนออกจากหน้าหนังสือตักเตือน" },
};
/** Forms built from time records of a month. */
export const FORM_TIME_HOURS = 16;
export const FORM_TIME_EXCEPTIONS = 18;
export const FORM_CONTRACT = 5;
export const FORM_CONTRACT_FIXED = 6;
export const FORM_TAX_50TAWI = 33;

const DATE_KEYS = /^(start|end|cend|eff|until|offer|from|to)$/;
export const isDateKey = (k: string) => DATE_KEYS.test(k);
