export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
export const mod = (x: number, n: number) => ((x % n) + n) % n;
export const angle = (x: number) => mod(x + Math.PI, 2 * Math.PI) - Math.PI;
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const blend = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let n = Math.imul(state ^ (state >>> 15), 1 | state);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}
