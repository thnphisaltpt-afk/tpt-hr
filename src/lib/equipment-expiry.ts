import { COMPANY_TZ } from "./time";

/** registeredAt is a SQL DATE. Add three calendar months; preserve month-end dates and clamp other invalid days. */
export function equipmentExpiryDate(registeredAt: Date | string): Date {
  const date = new Date(registeredAt);
  const year = date.getUTCFullYear(), month = date.getUTCMonth() + 3;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const sourceLastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const day = date.getUTCDate() === sourceLastDay ? lastDay : Math.min(date.getUTCDate(), lastDay);
  return new Date(Date.UTC(year, month, day));
}

/** Expiry begins at midnight in Bangkok on the calculated expiry date. */
export function equipmentExpiryInstant(registeredAt: Date | string): Date {
  return new Date(`${equipmentExpiryDate(registeredAt).toISOString().slice(0, 10)}T00:00:00+07:00`);
}

export function equipmentHasExpired(registeredAt: Date | string, now = new Date()): boolean {
  return now >= equipmentExpiryInstant(registeredAt);
}

export const EQUIPMENT_EXPIRY_TZ = COMPANY_TZ;
