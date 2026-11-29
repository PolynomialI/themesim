/**
 * Procedural PBR texture generation. Every texture in the game is generated here at load time.
 * Each recipe produces albedo (sRGB), a tangent-space normal map and a roughness map, all
 * seamlessly tileable.
 */
import * as THREE from 'three';
import { Noise2D, Worley } from '../util/noise';
import { clamp, lerp, smoothstep, fract } from '../util/math';
import { Rng } from '../util/rng';

export interface PbrSet {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

export interface Sample {
  r: number;
  g: number;
  b: number;
  h: number;
  rough: number;
  a: number;
}

type Sampler = (u: number, v: number, s: Sample) => void;

let maxAniso = 8;
export function setMaxAnisotropy(a: number) {
  maxAniso = a;
}

function makeDataTex(data: Uint8Array, size: number, srgb: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = maxAniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

export function generatePbr(size: number, sampler: Sampler, normalStrength = 2): PbrSet {
  const n = size * size;
  const alb = new Uint8Array(n * 4);
  const rgh = new Uint8Array(n * 4);
  const nrm = new Uint8Array(n * 4);
  const hgt = new Float32Array(n);
  const s: Sample = { r: 0, g: 0, b: 0, h: 0, rough: 0.8, a: 1 };
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      s.a = 1;
      sampler(u, v, s);
      const i = y * size + x;
      alb[i * 4] = clamp(s.r, 0, 1) * 255;
      alb[i * 4 + 1] = clamp(s.g, 0, 1) * 255;
      alb[i * 4 + 2] = clamp(s.b, 0, 1) * 255;
      alb[i * 4 + 3] = clamp(s.a, 0, 1) * 255;
      const r = clamp(s.rough, 0, 1) * 255;
      rgh[i * 4] = 255;
      rgh[i * 4 + 1] = r;
      rgh[i * 4 + 2] = 0;
      rgh[i * 4 + 3] = 255;
      hgt[i] = s.h;
    }
  }
  const k = normalStrength * size / 256;
  for (let y = 0; y < size; y++) {
    const ym = ((y - 1 + size) % size) * size;
    const yp = ((y + 1) % size) * size;
    const yc = y * size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (hgt[yc + xp] - hgt[yc + xm]) * 0.5 * k;
      const dy = (hgt[yp + x] - hgt[ym + x]) * 0.5 * k;
      let nx = -dx;
      let ny = -dy;
      let nz = 1;
      const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= l;
      ny *= l;
      nz *= l;
      const i = (yc + x) * 4;
      nrm[i] = (nx * 0.5 + 0.5) * 255;
      nrm[i + 1] = (ny * 0.5 + 0.5) * 255;
      nrm[i + 2] = (nz * 0.5 + 0.5) * 255;
      nrm[i + 3] = 255;
    }
  }
  return {
    map: makeDataTex(alb, size, true),
    normalMap: makeDataTex(nrm, size, false),
    roughnessMap: makeDataTex(rgh, size, false),
  };
}

const hash1 = (n: number) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);
const hash2 = (x: number, y: number) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);

const N = new Noise2D(1337);
const N2 = new Noise2D(4242);
const N3 = new Noise2D(99);
const W = { f1: 0, f2: 0, id: 0, cx: 0, cy: 0 };

function mix3(s: Sample, a: number[], b: number[], t: number) {
  s.r = lerp(a[0], b[0], t);
  s.g = lerp(a[1], b[1], t);
  s.b = lerp(a[2], b[2], t);
}

// ---------------------------------------------------------------- terrain

export function grassSampler(): Sampler {
  const P = 8;
  return (u, v, s) => {
    const lo = N.fbm(u * P, v * P, 4, P) * 0.5 + 0.5;
    const mid = N2.fbm(u * P * 4, v * P * 4, 3, P * 4) * 0.5 + 0.5;
    const hi = N3.perlin(u * P * 24, v * P * 24, P * 24) * 0.5 + 0.5;
    const blades = N.perlin(u * P * 40, v * P * 40, P * 40) * 0.5 + 0.5;
    const dark = [0.16, 0.25, 0.1];
    const base = [0.28, 0.38, 0.16];
    const light = [0.42, 0.5, 0.23];
    const dry = [0.52, 0.5, 0.3];
    let t = clamp(mid * 0.7 + hi * 0.45 - 0.1, 0, 1);
    mix3(s, dark, base, smoothstep(0.1, 0.6, t));
    const lt = smoothstep(0.55, 0.95, t * 0.6 + blades * 0.5);
    s.r = lerp(s.r, light[0], lt);
    s.g = lerp(s.g, light[1], lt);
    s.b = lerp(s.b, light[2], lt);
    const dr = smoothstep(0.62, 0.85, lo) * 0.45;
    s.r = lerp(s.r, dry[0], dr);
    s.g = lerp(s.g, dry[1], dr);
    s.b = lerp(s.b, dry[2], dr);
    // tiny flowers / clover speckles
    const sp = hash2(Math.floor(u * 160), Math.floor(v * 160));
    if (sp > 0.9985) {
      const c = hash1(sp * 99);
      if (c < 0.6) { s.r = 0.85; s.g = 0.78; s.b = 0.3; }
      else { s.r = 0.62; s.g = 0.5; s.b = 0.72; }
    }
    s.h = mid * 0.4 + hi * 0.4 + blades * 0.5;
    s.rough = 0.88 + hi * 0.1;
  };
}

export function dirtSampler(): Sampler {
  const P = 8;
  const wor = new Worley(32, 7, 1);
  return (u, v, s) => {
    const lo = N.fbm(u * P, v * P, 5, P) * 0.5 + 0.5;
    const hi = N2.fbm(u * P * 8, v * P * 8, 3, P * 8) * 0.5 + 0.5;
    wor.sample(u * 32, v * 32, W);
    const pebble = smoothstep(0.32, 0.18, W.f1) * (hash1(W.id) > 0.55 ? 1 : 0);
    const base = [0.33, 0.24, 0.16];
    const lt = [0.48, 0.37, 0.25];
    mix3(s, base, lt, clamp(lo * 0.8 + hi * 0.3 - 0.15, 0, 1));
    if (pebble > 0) {
      const g = 0.4 + hash1(W.id * 3) * 0.25;
      s.r = lerp(s.r, g, pebble);
      s.g = lerp(s.g, g * 0.95, pebble);
      s.b = lerp(s.b, g * 0.88, pebble);
    }
    s.h = lo * 0.5 + hi * 0.3 + pebble * 0.6;
    s.rough = 0.95 - pebble * 0.25;
  };
}

export function sandSampler(): Sampler {
  const P = 8;
  return (u, v, s) => {
    const warp = N.fbm(u * P, v * P, 3, P) * 0.6;
    const rip = Math.sin((u * 2 + v + warp * 0.35) * Math.PI * 2 * 18) * 0.5 + 0.5;
    const hi = N2.perlin(u * P * 32, v * P * 32, P * 32) * 0.5 + 0.5;
    const lo = N3.fbm(u * P * 2, v * P * 2, 3, P * 2) * 0.5 + 0.5;
    const base = [0.58, 0.5, 0.37];
    const lt = [0.69, 0.61, 0.46];
    mix3(s, base, lt, clamp(lo * 0.6 + rip * 0.2 + hi * 0.3, 0, 1));
    s.h = rip * 0.35 + hi * 0.25;
    s.rough = 0.92;
  };
}

export function rockSampler(): Sampler {
  const P = 4;
  const wor = new Worley(8, 21, 1);
  return (u, v, s) => {
    const warp = N.fbm(u * P, v * P, 4, P);
    const strata = Math.sin((v + warp * 0.12) * Math.PI * 2 * 9) * 0.5 + 0.5;
    const rid = N2.ridged(u * P * 2, v * P * 2, 5, P * 2);
    wor.sample(u * 8, v * 8, W);
    const crack = smoothstep(0.06, 0.0, W.f2 - W.f1);
    const hi = N3.perlin(u * P * 32, v * P * 32, P * 32) * 0.5 + 0.5;
    const g = 0.36 + strata * 0.1 + rid * 0.18 + hi * 0.06 - crack * 0.2;
    s.r = g * 1.02;
    s.g = g * 0.97;
    s.b = g * 0.9;
    // lichen
    const lich = smoothstep(0.62, 0.78, N.fbm(u * P * 6 + 3, v * P * 6, 3, P * 6) * 0.5 + 0.5);
    s.r = lerp(s.r, 0.5, lich * 0.5);
    s.g = lerp(s.g, 0.55, lich * 0.5);
    s.b = lerp(s.b, 0.35, lich * 0.5);
    s.h = rid * 0.8 + strata * 0.2 - crack * 0.5 + hi * 0.1;
    s.rough = 0.85 - lich * 0.05;
  };
}

// ---------------------------------------------------------------- paths (texture = one 4m tile)

export function concreteSampler(): Sampler {
  const slabs = 4;
  return (u, v, s) => {
    const su = fract(u * slabs);
    const sv = fract(v * slabs);
    const id = hash2(Math.floor(u * slabs), Math.floor(v * slabs));
    const e = Math.min(su, 1 - su, sv, 1 - sv);
    const joint = smoothstep(0.012, 0.026, e);
    const st = N.fbm(u * 6, v * 6, 4, 6) * 0.5 + 0.5;
    const sp = N2.perlin(u * 220, v * 220, 220) * 0.5 + 0.5;
    const g = 0.6 + id * 0.06 + (st - 0.5) * 0.12 + (sp > 0.78 ? -0.08 : sp < 0.2 ? 0.05 : 0);
    s.r = g;
    s.g = g * 0.99;
    s.b = g * 0.96;
    s.r *= lerp(0.55, 1, joint);
    s.g *= lerp(0.55, 1, joint);
    s.b *= lerp(0.55, 1, joint);
    s.h = joint * 0.8 + sp * 0.08;
    s.rough = 0.8 + sp * 0.12;
  };
}

export function brickSampler(colorA = [0.55, 0.2, 0.14], colorB = [0.68, 0.32, 0.2]): Sampler {
  const cells = 10; // basketweave: 10x10 cells per tile, 2 bricks per cell
  return (u, v, s) => {
    const x = u * cells;
    const y = v * cells;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    const lx = x - cx;
    const ly = y - cy;
    const horiz = (cx + cy) % 2 === 0;
    let bu: number, bv: number, bid: number;
    if (horiz) {
      const k = ly < 0.5 ? 0 : 1;
      bu = lx;
      bv = (ly - k * 0.5) * 2;
      bid = hash2(cx * 2 + k, cy * 7 + 1);
    } else {
      const k = lx < 0.5 ? 0 : 1;
      bu = (lx - k * 0.5) * 2;
      bv = ly;
      bid = hash2(cx * 5 + 3, cy * 2 + k);
    }
    const ex = Math.min(bu, 1 - bu) * (horiz ? 1 : 0.5);
    const ey = Math.min(bv, 1 - bv) * (horiz ? 0.5 : 1);
    const e = Math.min(ex, ey);
    const mortar = smoothstep(0.03, 0.06, e);
    const nz = N.perlin(u * 90, v * 90, 90) * 0.5 + 0.5;
    const t = clamp(bid * 0.8 + nz * 0.3, 0, 1);
    mix3(s, colorA, colorB, t);
    const dirt = N2.fbm(u * 5, v * 5, 3, 5) * 0.5 + 0.5;
    const dk = 0.85 + dirt * 0.2;
    s.r *= dk; s.g *= dk; s.b *= dk;
    const m = [0.52, 0.5, 0.46];
    s.r = lerp(m[0], s.r, mortar);
    s.g = lerp(m[1], s.g, mortar);
    s.b = lerp(m[2], s.b, mortar);
    s.h = mortar * (0.85 + smoothstep(0.06, 0.15, e) * 0.15) + nz * 0.05;
    s.rough = lerp(0.95, 0.78 + nz * 0.1, mortar);
  };
}

export function cobbleSampler(): Sampler {
  const P = 22;
  const wor = new Worley(P, 77, 0.85);
  return (u, v, s) => {
    wor.sample(u * P, v * P, W);
    const edge = W.f2 - W.f1;
    const stone = smoothstep(0.03, 0.2, edge);
    const id = hash1(W.id * 0.0001);
    const nz = N.perlin(u * 120, v * 120, 120) * 0.5 + 0.5;
    const g = 0.42 + id * 0.18 + nz * 0.06;
    const tint = hash1(W.id * 0.00031);
    s.r = g * (tint > 0.6 ? 1.06 : 1);
    s.g = g * (tint > 0.6 ? 0.98 : 1);
    s.b = g * (tint > 0.6 ? 0.9 : tint < 0.25 ? 1.05 : 1);
    const gap = [0.22, 0.19, 0.15];
    s.r = lerp(gap[0], s.r, stone);
    s.g = lerp(gap[1], s.g, stone);
    s.b = lerp(gap[2], s.b, stone);
    s.h = Math.sqrt(stone) * (0.85 + id * 0.15) + nz * 0.05;
    s.rough = lerp(0.95, 0.6 + nz * 0.2, stone);
  };
}

export function planksSampler(base = [0.42, 0.29, 0.17], planks = 18, gapW = 0.06, weathered = 0.3): Sampler {
  return (u, v, s) => {
    const py = v * planks;
    const pi = Math.floor(py);
    const pv = py - pi;
    const seg = hash1(pi * 13.7);
    const segLen = 0.5 + seg * 0.5;
    const ux = u / segLen + hash1(pi * 3.3);
    const si = Math.floor(ux);
    const su = ux - si;
    const pid = hash2(pi, si);
    const grainWarp = N.fbm(u * 4, v * planks * 0.5, 3, 4) * 2;
    const grain = Math.sin((pv * 3 + grainWarp + pid * 10) * Math.PI * 2 * 1.5) * 0.5 + 0.5;
    const fine = N2.perlin(u * 200, v * planks * 6, 200) * 0.5 + 0.5;
    const tone = 0.85 + pid * 0.3;
    s.r = base[0] * tone * (0.88 + grain * 0.2 + fine * 0.06);
    s.g = base[1] * tone * (0.88 + grain * 0.18 + fine * 0.06);
    s.b = base[2] * tone * (0.88 + grain * 0.15 + fine * 0.05);
    const w = N3.fbm(u * 3, v * 3, 3, 3) * 0.5 + 0.5;
    const gray = (s.r + s.g + s.b) / 3 + 0.05;
    const wt = weathered * w;
    s.r = lerp(s.r, gray, wt);
    s.g = lerp(s.g, gray, wt);
    s.b = lerp(s.b, gray * 0.97, wt);
    const ev = Math.min(pv, 1 - pv);
    const eu = Math.min(su, 1 - su) * segLen * planks * 0.25;
    const gap = smoothstep(gapW * 0.5, gapW, Math.min(ev, eu));
    s.r *= lerp(0.25, 1, gap);
    s.g *= lerp(0.25, 1, gap);
    s.b *= lerp(0.25, 1, gap);
    // nails near plank ends
    const nail = (eu < 0.12 && Math.abs(pv - 0.25) < 0.06) || (eu < 0.12 && Math.abs(pv - 0.75) < 0.06);
    if (nail && eu > 0.05) {
      s.r = s.g = s.b = 0.25;
    }
    s.h = gap * (0.8 + grain * 0.1 + fine * 0.05);
    s.rough = 0.75 + fine * 0.15;
  };
}

export function asphaltSampler(): Sampler {
  return (u, v, s) => {
    const a = N.perlin(u * 260, v * 260, 260) * 0.5 + 0.5;
    const b = N2.perlin(u * 130, v * 130, 130) * 0.5 + 0.5;
    const st = N3.fbm(u * 4, v * 4, 4, 4) * 0.5 + 0.5;
    let g = 0.2 + st * 0.06;
    if (a > 0.72) g += 0.12 * (a - 0.72) * 4;
    if (b < 0.25) g -= 0.04;
    s.r = g;
    s.g = g;
    s.b = g * 1.03;
    s.h = a * 0.4 + b * 0.2;
    s.rough = 0.88 + a * 0.08;
  };
}

/** Rubberised colored surface for queue lines */
export function queueSampler(): Sampler {
  return (u, v, s) => {
    const a = N.perlin(u * 200, v * 200, 200) * 0.5 + 0.5;
    const st = N3.fbm(u * 4, v * 4, 4, 4) * 0.5 + 0.5;
    const lines = Math.min(fract(u * 8), 1 - fract(u * 8));
    const l = smoothstep(0.0, 0.03, lines);
    const g = (0.55 + st * 0.06 + a * 0.05) * lerp(0.8, 1, l);
    s.r = g;
    s.g = g;
    s.b = g;
    s.h = a * 0.2 + l * 0.3;
    s.rough = 0.85;
  };
}

// ---------------------------------------------------------------- materials for models

export function woodSampler(base = [0.5, 0.34, 0.2]): Sampler {
  return (u, v, s) => {
    const warp = N.fbm(u * 3, v * 0.6, 3, 3) * 1.5;
    const rings = fract((u * 6 + warp) * 2.5);
    const ring = smoothstep(0.0, 0.15, rings) * smoothstep(1, 0.6, rings);
    const fine = N2.perlin(u * 150, v * 8, 150) * 0.5 + 0.5;
    const t = 0.82 + ring * 0.18 + fine * 0.1;
    s.r = base[0] * t;
    s.g = base[1] * t;
    s.b = base[2] * t;
    s.h = ring * 0.3 + fine * 0.3;
    s.rough = 0.7 + fine * 0.15;
  };
}

export function paintedMetalSampler(): Sampler {
  return (u, v, s) => {
    const peel = N.perlin(u * 90, v * 90, 90) * 0.5 + 0.5;
    const grime = N2.fbm(u * 4, v * 4, 4, 4) * 0.5 + 0.5;
    const scratch = N3.perlin(u * 6, v * 120, 6) ;
    const g = 0.92 - smoothstep(0.55, 0.8, grime) * 0.18;
    s.r = g;
    s.g = g;
    s.b = g;
    s.h = peel * 0.15 + (Math.abs(scratch) < 0.02 ? -0.3 : 0);
    s.rough = 0.32 + grime * 0.2 + (Math.abs(scratch) < 0.02 ? 0.2 : 0);
  };
}

export function brushedMetalSampler(): Sampler {
  return (u, v, s) => {
    const br = N.perlin(u * 400, v * 4, 400) * 0.5 + 0.5;
    const lo = N2.fbm(u * 3, v * 3, 3, 3) * 0.5 + 0.5;
    const g = 0.75 + br * 0.12 + lo * 0.05;
    s.r = g;
    s.g = g;
    s.b = g * 1.02;
    s.h = br * 0.2;
    s.rough = 0.28 + br * 0.15 + lo * 0.1;
  };
}

export function shinglesSampler(base = [0.5, 0.2, 0.16]): Sampler {
  const rows = 12;
  return (u, v, s) => {
    const ry = v * rows;
    const ri = Math.floor(ry);
    const rv = ry - ri;
    const off = (ri % 2) * 0.5;
    const cols = 8;
    const rx = u * cols + off;
    const ci = Math.floor(rx);
    const cu = rx - ci;
    const id = hash2(ci, ri);
    const edge = Math.min(cu, 1 - cu);
    const sep = smoothstep(0.0, 0.05, edge);
    const shade = 0.7 + rv * 0.35;
    const nz = N.perlin(u * 100, v * 100, 100) * 0.5 + 0.5;
    const t = (0.8 + id * 0.3) * shade * lerp(0.6, 1, sep) * (0.92 + nz * 0.1);
    s.r = base[0] * t;
    s.g = base[1] * t;
    s.b = base[2] * t;
    s.h = rv * 0.7 * sep + nz * 0.05;
    s.rough = 0.8;
  };
}

export function fabricSampler(): Sampler {
  return (u, v, s) => {
    const wx = Math.sin(u * Math.PI * 2 * 160) * 0.5 + 0.5;
    const wy = Math.sin(v * Math.PI * 2 * 160) * 0.5 + 0.5;
    const weave = (Math.floor(u * 160) + Math.floor(v * 160)) % 2 === 0 ? wx : wy;
    const dirt = N.fbm(u * 3, v * 3, 3, 3) * 0.5 + 0.5;
    const g = 0.95 - smoothstep(0.6, 0.9, dirt) * 0.12;
    s.r = g;
    s.g = g;
    s.b = g;
    s.h = weave * 0.3;
    s.rough = 0.9;
  };
}

export function barkSampler(base = [0.32, 0.24, 0.18]): Sampler {
  // base color of bark
  return (u, v, s) => {
    const fib = N.fbm(u * 24, v * 3, 4, 24) * 0.5 + 0.5;
    const rid = N2.ridged(u * 12, v * 2, 4, 12);
    const fine = N3.perlin(u * 80, v * 40, 80) * 0.5 + 0.5;
    const t = 0.6 + fib * 0.35 + fine * 0.1 - rid * 0.25;
    s.r = base[0] * t * 1.1;
    s.g = base[1] * t * 1.05;
    s.b = base[2] * t;
    s.h = fib * 0.6 - rid * 0.6 + fine * 0.1;
    s.rough = 0.92;
  };
}

export function stoneSampler(base = [0.82, 0.8, 0.76]): Sampler {
  return (u, v, s) => {
    const t = N.fbm(u * 4, v * 4, 5, 4);
    const vein = smoothstep(0.03, 0.0, Math.abs(N2.fbm(u * 3, v * 3, 4, 3) + t * 0.3));
    const fine = N3.perlin(u * 120, v * 120, 120) * 0.5 + 0.5;
    const g = 0.92 + t * 0.08 + fine * 0.04 - vein * 0.25;
    s.r = base[0] * g;
    s.g = base[1] * g;
    s.b = base[2] * g;
    s.h = fine * 0.15 - vein * 0.1;
    s.rough = 0.55 + fine * 0.2;
  };
}

export function waterNormalSampler(): Sampler {
  return (u, v, s) => {
    const a = N.fbm(u * 6, v * 6, 4, 6);
    const b = N2.fbm(u * 14 + a * 0.4, v * 14, 3, 14);
    const c = N3.perlin(u * 32, v * 32, 32);
    s.r = s.g = s.b = 0.5;
    s.h = a * 0.6 + b * 0.3 + c * 0.1;
    s.rough = 0.1;
  };
}

export function gratingSampler(): Sampler {
  return (u, v, s) => {
    const gx = Math.min(fract(u * 16), 1 - fract(u * 16));
    const gy = Math.min(fract(v * 32), 1 - fract(v * 32));
    const bar = gx < 0.12 || gy < 0.1;
    s.r = s.g = s.b = 0.55;
    s.a = bar ? 1 : 0;
    s.h = bar ? 1 : 0;
    s.rough = 0.5;
  };
}

// ---------------------------------------------------------------- canvas-based textures

function canvasTex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

export type LeafKind = 'broad' | 'maple' | 'needle' | 'blossom' | 'small';

/**
 * A card of densely painted leaves with alpha. Drawn with Canvas2D for crisp leaf shapes.
 * Color is baked as a neutral-ish green so per-instance tinting (seasons) works multiplicatively.
 */
export function leafCard(kind: LeafKind, seed = 1): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const rng = new Rng(seed);
  g.clearRect(0, 0, S, S);
  const cx = S / 2;
  const cy = S / 2;
  const count = kind === 'needle' ? 260 : kind === 'small' ? 220 : kind === 'blossom' ? 170 : 120;
  for (let i = 0; i < count; i++) {
    // place leaves in a rough disc, denser toward center
    const a = rng.next() * Math.PI * 2;
    const r = Math.sqrt(rng.next()) * S * 0.42;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    const rot = a + (rng.next() - 0.5) * 1.2;
    const shade = Math.min(1, 0.62 + rng.next() * 0.42);
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    if (kind === 'needle') {
      const L = 18 + rng.next() * 14;
      g.strokeStyle = `rgb(${Math.round(200 * shade)},${Math.round(225 * shade)},${Math.round(200 * shade)})`;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-L / 2, 0);
      g.lineTo(L / 2, 0);
      g.stroke();
      for (let k = -3; k <= 3; k++) {
        g.beginPath();
        g.moveTo(k * L * 0.12, 0);
        g.lineTo(k * L * 0.12 + 5, -7);
        g.moveTo(k * L * 0.12, 0);
        g.lineTo(k * L * 0.12 + 5, 7);
        g.stroke();
      }
    } else if (kind === 'blossom') {
      const R = 6 + rng.next() * 4;
      const pink = rng.next() < 0.85;
      for (let p = 0; p < 5; p++) {
        g.rotate((Math.PI * 2) / 5);
        g.fillStyle = pink
          ? `rgb(${Math.round(250 * shade)},${Math.round(185 * shade)},${Math.round(205 * shade)})`
          : `rgb(${Math.round(110 * shade)},${Math.round(150 * shade)},${Math.round(80 * shade)})`;
        g.beginPath();
        g.ellipse(R * 0.6, 0, R * 0.65, R * 0.45, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#f7e08a';
      g.beginPath();
      g.arc(0, 0, 1.6, 0, Math.PI * 2);
      g.fill();
    } else if (kind === 'maple') {
      const R = 10 + rng.next() * 6;
      g.fillStyle = `rgb(${Math.round(225 * shade)},${Math.round(235 * shade)},${Math.round(210 * shade)})`;
      g.beginPath();
      for (let p = 0; p < 10; p++) {
        const ang = (p / 10) * Math.PI * 2;
        const rr = p % 2 === 0 ? R : R * 0.45;
        g.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
      }
      g.closePath();
      g.fill();
    } else {
      const L = kind === 'small' ? 7 + rng.next() * 4 : 12 + rng.next() * 8;
      const Wd = L * (kind === 'small' ? 0.5 : 0.42);
      const col = `rgb(${Math.round(222 * shade)},${Math.round(236 * shade)},${Math.round(205 * shade)})`;
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(-L / 2, 0);
      g.quadraticCurveTo(0, -Wd, L / 2, 0);
      g.quadraticCurveTo(0, Wd, -L / 2, 0);
      g.fill();
      g.strokeStyle = `rgba(255,255,230,${0.18 * shade})`;
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(-L / 2, 0);
      g.lineTo(L / 2, 0);
      g.stroke();
    }
    g.restore();
  }
  const t = canvasTex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Radial soft glow used for ground light pools and lamp halos */
export function glowTexture(inner = 'rgba(255,220,160,1)'): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.35, inner.replace(',1)', ',0.45)'));
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  const t = canvasTex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Striped awning fabric */
export function stripeTexture(a: string, b: string, stripes = 8): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const w = S / stripes;
  for (let i = 0; i < stripes; i++) {
    g.fillStyle = i % 2 === 0 ? a : b;
    g.fillRect(i * w, 0, w, S);
  }
  // subtle weave + soiling
  const img = g.getImageData(0, 0, S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const n = 0.93 + ((x + y) % 2) * 0.04 + (N.fbm(x / 64, y / 64, 2, 4) * 0.04);
      img.data[i] *= n;
      img.data[i + 1] *= n;
      img.data[i + 2] *= n;
    }
  }
  g.putImageData(img, 0, 0);
  return canvasTex(c);
}

/** Sign board with text; returns texture and aspect */
export function signTexture(
  text: string,
  opts: { bg?: string; fg?: string; border?: string; font?: string; w?: number; h?: number; bulbs?: boolean } = {},
): THREE.CanvasTexture {
  const W2 = opts.w ?? 512;
  const H2 = opts.h ?? 128;
  const c = document.createElement('canvas');
  c.width = W2;
  c.height = H2;
  const g = c.getContext('2d')!;
  const bg = opts.bg ?? '#1d2a4a';
  const fg = opts.fg ?? '#ffe9a8';
  const grad = g.createLinearGradient(0, 0, 0, H2);
  grad.addColorStop(0, bg);
  grad.addColorStop(1, shade(bg, -0.25));
  g.fillStyle = grad;
  roundRect(g, 4, 4, W2 - 8, H2 - 8, 18);
  g.fill();
  g.lineWidth = 8;
  g.strokeStyle = opts.border ?? '#e7c66a';
  roundRect(g, 8, 8, W2 - 16, H2 - 16, 14);
  g.stroke();
  if (opts.bulbs) {
    const n = Math.floor(W2 / 34);
    for (let i = 0; i < n; i++) {
      const x = 22 + (i * (W2 - 44)) / (n - 1);
      for (const y of [18, H2 - 18]) {
        g.fillStyle = '#fff6c8';
        g.beginPath();
        g.arc(x, y, 5, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  let size = Math.floor(H2 * 0.48);
  g.font = `800 ${size}px ${opts.font ?? '"Fredoka", "Nunito", "Trebuchet MS", sans-serif'}`;
  while (g.measureText(text).width > W2 * 0.84 && size > 10) {
    size -= 2;
    g.font = `800 ${size}px ${opts.font ?? '"Fredoka", "Nunito", "Trebuchet MS", sans-serif'}`;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillText(text, W2 / 2 + 3, H2 / 2 + 4);
  g.fillStyle = fg;
  g.fillText(text, W2 / 2, H2 / 2 + 1);
  const t = canvasTex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export function shade(hex: string, amt: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, clamp(hsl.l + amt, 0, 1));
  return '#' + c.getHexString();
}
