import bcrypt from "bcryptjs";

const COST = 12;

export const hashPassword = (plain: string) => bcrypt.hash(plain, COST);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

// Compared against when the username does not exist, so response time does not reveal valid usernames.
let dummyHash: string | undefined;
export const getDummyHash = () => (dummyHash ??= bcrypt.hashSync("not-a-real-password", COST));

/** Minimum policy: 8+ chars with at least one letter and one digit. */
export function passwordPolicyError(plain: string): string | null {
  if (plain.length < 8) return "รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร";
  if (!/[A-Za-z]/.test(plain) || !/\d/.test(plain)) return "รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข";
  return null;
}
