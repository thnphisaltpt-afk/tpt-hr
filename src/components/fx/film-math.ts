/** Small timing helpers shared by the login film and the launch intro (v1.47). */
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const ramp = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
export const eio = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
export const eout = (x: number) => 1 - Math.pow(1 - x, 3);
export const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
export function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
/** A weak machine (few cores or little memory) gets no bloom, no shadows and a 1× canvas. */
export function liteDevice() {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4;
}

/** Watches the first frames; true once it is clear the machine draws fewer than ~5 frames a second. */
export function slowWatch() {
  const dts: number[] = [];
  return (dt: number) => {
    if (dts.length >= 15) return false;
    dts.push(dt);
    if (dts.length < 15) return false;
    const sorted = [...dts].sort((a, b) => a - b);
    return sorted[7] > 0.2;
  };
}

/** Caption reveal: a line slides up into its mask, holds, then slides out. Returns translateY in %. */
export function captionY(t: number, a: number, b: number, delay: number) {
  if (t < a || t >= b) return 110;
  return (1 - eout(ramp(t, a + delay, a + delay + 0.5))) * 110 - eio(ramp(t, b - 0.4, b)) * 110;
}
