export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number) => (b === a ? 0 : (v - a) / (b - a));
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const fract = (v: number) => v - Math.floor(v);
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

/** Directions: 0=+X (east), 1=+Z (south), 2=-X (west), 3=-Z (north) */
export const DX = [1, 0, -1, 0] as const;
export const DZ = [0, 1, 0, -1] as const;
/** three.js Y rotation that makes local +Z face direction d */
export const dirAngle = (d: number) => Math.atan2(DX[d & 3], DZ[d & 3]);

export function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function formatMoney(v: number, decimals = false): string {
  const neg = v < 0;
  const a = Math.abs(v);
  const s = decimals
    ? a.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : Math.round(a).toLocaleString('en-US');
  return (neg ? '-$' : '$') + s;
}

export function formatNum(v: number): string {
  return Math.round(v).toLocaleString('en-US');
}
