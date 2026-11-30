import bcrypt from "bcryptjs";
import { createHash, timingSafeEqual } from "node:crypto";

const COST = 12;

export const hashPassword = (plain: string) => bcrypt.hash(plain, COST);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

/** passwordHash of an account carried over from the old HR app until its first login here: matches no password. */
export const LEGACY_PLACEHOLDER = "!legacy";

/** The old single-file HR app stored sha256("hr:" + password) in hex (no salt). */
export function verifyLegacyPassword(plain: string, legacyHash: string) {
  const a = Buffer.from(createHash("sha256").update(`hr:${plain}`, "utf8").digest("hex"));
  const b = Buffer.from(legacyHash.trim().toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Check a password against an account: the bcrypt hash, or — for an account imported from the old app that has not
 * signed in here yet — the old hash. `upgrade` is set when the old hash matched, so the caller stores a bcrypt hash
 * and clears the old one in the same transaction as the sign-in.
 */
export async function checkPassword(plain: string, user: { passwordHash: string; legacyPasswordHash: string | null }) {
  if (user.legacyPasswordHash) {
    const ok = verifyLegacyPassword(plain, user.legacyPasswordHash);
    return { ok, upgrade: ok ? await hashPassword(plain) : null };
  }
  return { ok: await verifyPassword(plain, user.passwordHash), upgrade: null };
}

// Compared against when the username does not exist, so response time does not reveal valid usernames.
let dummyHash: string | undefined;
export const getDummyHash = () => (dummyHash ??= bcrypt.hashSync("not-a-real-password", COST));

/** Minimum policy: 8+ chars with at least one letter and one digit. */
export function passwordPolicyError(plain: string): string | null {
  if (plain.length < 8) return "รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร";
  if (!/[A-Za-z]/.test(plain) || !/\d/.test(plain)) return "รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข";
  return null;
}
