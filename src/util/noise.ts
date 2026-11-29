/**
 * Gradient noise with optional periodicity so generated textures tile seamlessly.
 */
import { Rng } from './rng';

export class Noise2D {
  private perm: Uint8Array;
  private gx: Float32Array;
  private gy: Float32Array;

  constructor(seed = 1) {
    const rng = new Rng(seed);
    this.perm = new Uint8Array(512);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    this.gx = new Float32Array(256);
    this.gy = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const a = rng.next() * Math.PI * 2;
      this.gx[i] = Math.cos(a);
      this.gy[i] = Math.sin(a);
    }
  }

  private grad(ix: number, iy: number, x: number, y: number): number {
    const h = this.perm[(this.perm[ix & 255] + iy) & 511];
    return this.gx[h] * x + this.gy[h] * y;
  }

  /** Perlin noise in roughly [-1, 1]. If period > 0 the lattice wraps (tileable). */
  perlin(x: number, y: number, period = 0): number {
    let x0 = Math.floor(x);
    let y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    let x1 = x0 + 1;
    let y1 = y0 + 1;
    if (period > 0) {
      x0 = ((x0 % period) + period) % period;
      y0 = ((y0 % period) + period) % period;
      x1 = ((x1 % period) + period) % period;
      y1 = ((y1 % period) + period) % period;
    }
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const n00 = this.grad(x0, y0, fx, fy);
    const n10 = this.grad(x1, y0, fx - 1, fy);
    const n01 = this.grad(x0, y1, fx, fy - 1);
    const n11 = this.grad(x1, y1, fx - 1, fy - 1);
    const nx0 = n00 + u * (n10 - n00);
    const nx1 = n01 + u * (n11 - n01);
    return (nx0 + v * (nx1 - nx0)) * 1.41;
  }

  /** Fractal Brownian motion. `period` is the base period at octave 0 (doubles each octave). */
  fbm(x: number, y: number, octaves = 4, period = 0, lacunarity = 2, gain = 0.5): number {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    let f = 1;
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.perlin(x * f, y * f, period > 0 ? period * f : 0);
      norm += amp;
      amp *= gain;
      f *= lacunarity;
    }
    return sum / norm;
  }

  /** Ridged multifractal, [0,1] */
  ridged(x: number, y: number, octaves = 4, period = 0): number {
    let sum = 0;
    let amp = 0.5;
    let f = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      const n = 1 - Math.abs(this.perlin(x * f, y * f, period > 0 ? period * f : 0));
      sum += n * n * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  }
}

/**
 * Tileable Worley (cellular) noise. Returns distances to nearest and second nearest feature
 * points plus the id of the nearest cell. Coordinates in cell units, period in cells.
 */
export class Worley {
  private pts: Float32Array;
  private ids: Uint32Array;
  constructor(public period: number, seed = 1, public jitter = 1) {
    const rng = new Rng(seed);
    this.pts = new Float32Array(period * period * 2);
    this.ids = new Uint32Array(period * period);
    for (let i = 0; i < period * period; i++) {
      this.pts[i * 2] = 0.5 + (rng.next() - 0.5) * jitter;
      this.pts[i * 2 + 1] = 0.5 + (rng.next() - 0.5) * jitter;
      this.ids[i] = (rng.next() * 0xffffffff) >>> 0;
    }
  }
  sample(x: number, y: number, out: { f1: number; f2: number; id: number; cx: number; cy: number }) {
    const P = this.period;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let f1 = 1e9;
    let f2 = 1e9;
    let id = 0;
    let bx = 0;
    let by = 0;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const gx = cx + i;
        const gy = cy + j;
        const wx = ((gx % P) + P) % P;
        const wy = ((gy % P) + P) % P;
        const k = wy * P + wx;
        const px = gx + this.pts[k * 2];
        const py = gy + this.pts[k * 2 + 1];
        const dx = px - x;
        const dy = py - y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < f1) {
          f2 = f1;
          f1 = d;
          id = this.ids[k];
          bx = px;
          by = py;
        } else if (d < f2) f2 = d;
      }
    }
    out.f1 = f1;
    out.f2 = f2;
    out.id = id;
    out.cx = bx;
    out.cy = by;
    return out;
  }
}
