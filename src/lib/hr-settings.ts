import { prisma } from "./db";
import type { ScanWindow } from "./attendance";

export interface HrSettings {
  scanWindow: ScanWindow;
  payDay: { start: string; end: string };
  providentFund: { enabled: boolean; start: string; stepUp: string; rate1: number; rate2: number };
  /** Weekly days off, 0 = Sunday. */
  weeklyOff: number[];
}

const DEFAULTS: HrSettings = {
  scanWindow: { enabled: true, inFrom: "05:00", inTo: "11:59", outFrom: "12:00", outTo: "23:59" },
  payDay: { start: "08:00", end: "17:00" },
  providentFund: { enabled: false, start: "", stepUp: "", rate1: 0, rate2: 0 },
  weeklyOff: [0],
};

/** HR rules from hr_settings, with the company's long-standing values where a key is missing. */
export async function hrSettings(): Promise<HrSettings> {
  const rows = await prisma.hrSetting.findMany({ where: { key: { in: Object.keys(DEFAULTS) } } });
  const out = { ...DEFAULTS } as Record<string, unknown>;
  for (const r of rows) out[r.key] = r.value;
  return out as unknown as HrSettings;
}
