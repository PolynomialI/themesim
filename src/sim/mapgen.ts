/**
 * Procedural map generation for sandbox and scenario parks.
 */
import { World, Own, Surface } from './world';
import { Noise2D } from '../util/noise';
import { Rng } from '../util/rng';
import { clamp, smoothstep, lerp } from '../util/math';

export type MapStyle = 'meadow' | 'lake' | 'canyon' | 'forest' | 'island' | 'flat';

export interface MapGenResult {
  /** suggested tree positions (tile coords with sub-tile offsets) and species */
  trees: { x: number; z: number; species: string }[];
  rocks: { x: number; z: number }[];
  ocean: boolean;
}

export interface MapGenOptions {
  style: MapStyle;
  seed: number;
  ownedFraction?: number; // 0..1 of the map owned at start
  treeDensity?: number;
  ownedTreeFactor?: number;
}

export function generateMap(w: World, opt: MapGenOptions): MapGenResult {
  const S = w.size;
  const C = w.csize;
  const n = new Noise2D(opt.seed);
  const n2 = new Noise2D(opt.seed * 7 + 3);
  const rng = new Rng(opt.seed * 13 + 1);
  const base = 6;
  w.waterLevel = 3.4;
  const hf = new Float32Array(C * C);
  const cx = S / 2;
  const cz = S / 2;
  // pick a lake center for lake style
  const lakeX = cx + rng.range(-20, 20);
  const lakeZ = cz + rng.range(-10, 25);
  // river path for canyon style
  const riverPhase = rng.range(0, 6.28);
  for (let z = 0; z <= S; z++)
    for (let x = 0; x <= S; x++) {
      let h = base;
      const fx = x / S;
      const fz = z / S;
      const low = n.fbm(x / 48, z / 48, 5);
      const det = n2.fbm(x / 14, z / 14, 3);
      switch (opt.style) {
        case 'flat':
          h = base;
          break;
        case 'meadow': {
          h = base + low * 5 + det * 0.8;
          // keep the central area gentle
          const d = Math.hypot(x - cx, z - cz) / (S * 0.5);
          h = lerp(base + low * 1.6, h, smoothstep(0.25, 0.8, d));
          h += smoothstep(0.7, 1.0, d) * n.ridged(x / 30, z / 30, 3) * 10;
          break;
        }
        case 'lake': {
          const d = Math.hypot((x - lakeX) * 1.1, (z - lakeZ) * 0.9) + n.fbm(x / 20, z / 20, 3) * 14;
          h = base + low * 4 + det * 0.6;
          h = lerp(w.waterLevel - 4.5, h, smoothstep(12, 26, d));
          // little island in the lake
          const di = Math.hypot(x - lakeX - 6, z - lakeZ + 4);
          h = Math.max(h, lerp(base + 0.5, -10, smoothstep(2.5, 6, di)));
          break;
        }
        case 'canyon': {
          const rv = cz + Math.sin(fx * 5 + riverPhase) * 14 + n.fbm(x / 40, 0.5, 3) * 10;
          const dr = Math.abs(z - rv);
          const plateau = base + 14 + low * 4;
          const floor = w.waterLevel - 2.5;
          const t = smoothstep(4, 11, dr);
          const terr = Math.round(t * 4) / 4; // terraces
          h = lerp(floor, plateau, lerp(t, terr, 0.7));
          h += det * 0.6 * t;
          // gentle mesa area for the park on one side
          if (z < rv - 14) h = lerp(h, base + 8 + low * 2, smoothstep(rv - 14, rv - 30, z));
          break;
        }
        case 'forest': {
          h = base + low * 9 + det * 1.2 + n.ridged(x / 25, z / 25, 3) * 4;
          const d = Math.hypot(x - cx, z - cz) / (S * 0.5);
          h = lerp(base + 1 + low * 3, h, smoothstep(0.2, 0.7, d));
          // a stream
          const sx = cx + Math.sin(fz * 6 + riverPhase) * 22;
          const ds = Math.abs(x - sx);
          h = lerp(w.waterLevel - 1.2, h, smoothstep(1.2, 4.5, ds));
          break;
        }
        case 'island': {
          const d = Math.hypot(x - cx, z - cz) / (S * 0.5) + n.fbm(x / 30, z / 30, 4) * 0.22;
          h = base + low * 3 + det * 0.5;
          h = lerp(h, w.waterLevel - 8, smoothstep(0.55, 0.92, d));
          // hill in the middle
          h += smoothstep(0.35, 0.0, d) * 7;
          break;
        }
      }
      hf[z * C + x] = h;
    }
  for (let i = 0; i < hf.length; i++) w.hv[i] = clamp(Math.round(hf[i]), 0, 60);
  smoothSteps(w);

  // ---- ownership
  w.own.fill(Own.Outside);
  const ownR = (opt.ownedFraction ?? 0.42) * S * 0.5;
  for (let z = 0; z < S; z++)
    for (let x = 0; x < S; x++) {
      const i = w.idx(x, z);
      const margin = 4;
      if (x < margin || z < margin || x >= S - margin || z >= S - margin) {
        w.own[i] = Own.Outside;
        continue;
      }
      const dx = Math.abs(x + 0.5 - cx);
      const dz = Math.abs(z + 0.5 - (cz + 4));
      const d = Math.max(dx, dz);
      w.own[i] = d < ownR ? Own.Owned : Own.ForSale;
    }

  // ---- surfaces
  for (let z = 0; z < S; z++)
    for (let x = 0; x < S; x++) {
      const i = w.idx(x, z);
      const v = n2.fbm(x / 9, z / 9, 3);
      w.surface[i] = Surface.Grass;
      if (opt.style === 'canyon' && w.tileMaxH(x, z) - w.tileMinH(x, z) >= 2) w.surface[i] = Surface.Rock;
      if (v > 0.55 && opt.style !== 'flat') w.surface[i] = Surface.Dirt;
    }

  // ---- park entrance: center of the south edge of owned area, on flat ground
  const ez = Math.min(S - 6, Math.floor(cz + 4 + ownR) - 1);
  const ex = Math.floor(cx);
  w.parkEntrance = { x: ex, z: ez, dir: 3 }; // faces north into the park
  // flatten a plaza around the entrance and an approach road to the map edge
  const eh = Math.max(w.ch(ex, ez), Math.round(w.waterLevel + 1));
  for (let z = ez - 3; z <= S; z++)
    for (let x = ex - 3; x <= ex + 4; x++) {
      if (x < 0 || x > S || z < 0 || z > S) continue;
      const blend = z > ez + 2 ? Math.min(1, Math.abs(x - ex - 0.5) < 2.6 ? 1 : 0.5) : 1;
      if (blend >= 1) w.hv[z * C + x] = eh;
    }
  smoothSteps(w);

  // ---- trees
  const trees: MapGenResult['trees'] = [];
  const rocks: MapGenResult['rocks'] = [];
  const density = (opt.treeDensity ?? 1) * (opt.style === 'forest' ? 0.34 : opt.style === 'flat' ? 0.02 : 0.12);
  const speciesFor = (x: number, z: number): string => {
    const t = n.fbm(x / 22 + 9, z / 22, 2);
    const h = w.tileMinH(x, z);
    if (opt.style === 'island') return h < w.waterLevel + 2 ? 'palm' : rng.chance(0.5) ? 'palm' : 'cypress';
    if (h > base + 10) return rng.chance(0.7) ? 'pine' : 'birch';
    if (t > 0.25) return rng.chance(0.65) ? 'pine' : 'cypress';
    if (t < -0.25) return rng.chance(0.6) ? 'birch' : 'maple';
    return rng.weighted(['oak', 'maple', 'birch', 'pine', 'cherry'], [5, 2, 2, 2, 0.5]);
  };
  for (let z = 1; z < S - 1; z++)
    for (let x = 1; x < S - 1; x++) {
      if (w.isWater(x, z)) continue;
      if (Math.abs(x - ex) < 6 && z > ez - 6) continue;
      const own = w.own[w.idx(x, z)];
      const clump = smoothstep(-0.1, 0.5, n2.fbm(x / 12 + 40, z / 12, 3));
      let p = density * (0.25 + clump * 1.6);
      if (own === Own.Owned) p *= opt.ownedTreeFactor ?? 0.35;
      if (w.tileMaxH(x, z) - w.tileMinH(x, z) > 3) p *= 0.4;
      if (rng.chance(p)) {
        trees.push({ x: x + rng.range(0.2, 0.8), z: z + rng.range(0.2, 0.8), species: speciesFor(x, z) });
        if (clump > 0.6 && opt.style !== 'island') w.surface[w.idx(x, z)] = Surface.Forest;
      } else if (rng.chance(0.004)) rocks.push({ x: x + rng.range(0.2, 0.8), z: z + rng.range(0.2, 0.8) });
    }
  return { trees, rocks, ocean: opt.style === 'island' };
}

/** Ensure neighbouring corners never differ by more than 3m (avoids impossible spikes). */
function smoothSteps(w: World) {
  const C = w.csize;
  for (let it = 0; it < 4; it++)
    for (let z = 0; z < C; z++)
      for (let x = 0; x < C; x++) {
        const i = z * C + x;
        const h = w.hv[i];
        for (const [dx, dz] of [[1, 0], [0, 1]]) {
          const nx = x + dx;
          const nz = z + dz;
          if (nx >= C || nz >= C) continue;
          const j = nz * C + nx;
          const d = w.hv[j] - h;
          if (d > 3) w.hv[j] = h + 3;
          else if (d < -3) w.hv[i] = w.hv[j] + 3;
        }
      }
  w.terrainVersion++;
}
