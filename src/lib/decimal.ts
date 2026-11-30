import { Prisma } from "@prisma/client";

export const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
export const ZERO = D(0);

/** Money is rounded half-up to 2 places. */
export const money = (v: Prisma.Decimal.Value) => D(v).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
/** Material quantities have 3 decimal places. */
export const qty = (v: Prisma.Decimal.Value) => D(v).toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP);

export const sum = (values: Prisma.Decimal.Value[]) => values.reduce<Prisma.Decimal>((a, b) => a.plus(b), ZERO);
