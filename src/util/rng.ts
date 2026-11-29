/** Small, fast, seedable PRNG (mulberry32). State is a single uint32 so it can be saved. */
export class Rng {
  state: number;
  constructor(seed = 1) {
    this.state = seed >>> 0 || 1;
  }
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  int(a: number, b: number): number {
    // inclusive a, exclusive b
    return a + Math.floor(this.next() * (b - a));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
  /** Approximately normal distribution */
  gauss(mean = 0, sd = 1): number {
    const u = (this.next() + this.next() + this.next() + this.next() - 2) * 1.7320508;
    return mean + u * sd;
  }
  weighted<T>(items: readonly T[], weights: readonly number[]): T {
    let total = 0;
    for (const w of weights) total += w;
    let r = this.next() * total;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }
}

export const globalRng = new Rng(Date.now() & 0xffffffff);
