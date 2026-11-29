/**
 * Core tile world. One tile = TILE meters. Terrain heights live on tile corners (integers, meters).
 */
import { DX, DZ } from '../util/math';

export const TILE = 4;
export const HALF = TILE / 2;
export const MAX_H = 64;
export const MIN_H = 0;

export const enum Own {
  Outside = 0,
  ForSale = 1,
  Owned = 2,
}

export const enum Surface {
  Grass = 0,
  Dirt = 1,
  Sand = 2,
  Rock = 3,
  Forest = 4,
}

export interface PathSurfaceDef {
  id: number;
  name: string;
  cost: number;
  tex: string;
}

export const PATH_SURFACES: PathSurfaceDef[] = [
  { id: 1, name: 'Concrete', cost: 12, tex: 'concrete' },
  { id: 2, name: 'Red Brick', cost: 16, tex: 'brick' },
  { id: 3, name: 'Cobblestone', cost: 18, tex: 'cobble' },
  { id: 4, name: 'Boardwalk', cost: 20, tex: 'boardwalk' },
  { id: 5, name: 'Asphalt', cost: 10, tex: 'asphalt' },
  { id: 6, name: 'Sandstone', cost: 16, tex: 'sandbrick' },
];
export const QUEUE_COST = 14;

export const enum Addon {
  None = 0,
  Bench = 1,
  Bin = 2,
  Lamp = 3,
  Sign = 4,
}

export class World {
  readonly size: number;
  readonly csize: number;
  /** corner heights (size+1)^2 */
  hv: Int16Array;
  waterLevel: number; // meters
  own: Uint8Array;
  surface: Uint8Array;

  // ---- paths (per tile)
  pathType: Uint8Array;
  pathQueue: Uint8Array;
  pathH: Int16Array;
  pathSlope: Int8Array;
  addon: Uint8Array;
  addonBroken: Uint8Array;
  litter: Uint8Array;
  vomit: Uint8Array;
  binFill: Uint8Array;
  /** ride id owning a queue tile (computed) */
  queueRide: Int32Array;

  /** entity occupying the ground of a tile (0 = none) */
  occ: Int32Array;
  /** fence type per tile edge, index tile*4+dir */
  fence: Uint8Array;

  /** bumps whenever the walkable path network changes */
  pathVersion = 1;
  /** bumps whenever terrain heights change */
  terrainVersion = 1;
  dirtyTerrain = new Set<number>(); // chunk ids
  dirtyPaths = new Set<number>();
  dirtyFences = new Set<number>();
  static readonly CHUNK = 16;

  parkEntrance = { x: 0, z: 0, dir: 0 };

  constructor(size = 128) {
    this.size = size;
    this.csize = size + 1;
    const n = size * size;
    this.hv = new Int16Array(this.csize * this.csize);
    this.waterLevel = 2.5;
    this.own = new Uint8Array(n);
    this.surface = new Uint8Array(n);
    this.pathType = new Uint8Array(n);
    this.pathQueue = new Uint8Array(n);
    this.pathH = new Int16Array(n);
    this.pathSlope = new Int8Array(n).fill(-1);
    this.addon = new Uint8Array(n);
    this.addonBroken = new Uint8Array(n);
    this.litter = new Uint8Array(n);
    this.vomit = new Uint8Array(n);
    this.binFill = new Uint8Array(n);
    this.queueRide = new Int32Array(n);
    this.occ = new Int32Array(n);
    this.fence = new Uint8Array(n * 4);
  }

  inBounds(x: number, z: number) {
    return x >= 0 && z >= 0 && x < this.size && z < this.size;
  }
  idx(x: number, z: number) {
    return z * this.size + x;
  }
  ch(cx: number, cz: number) {
    return this.hv[cz * this.csize + cx];
  }
  setCh(cx: number, cz: number, h: number) {
    if (cx < 0 || cz < 0 || cx > this.size || cz > this.size) return;
    h = Math.max(MIN_H, Math.min(MAX_H, h));
    const i = cz * this.csize + cx;
    if (this.hv[i] === h) return;
    this.hv[i] = h;
    this.terrainVersion++;
    // mark chunks touching this corner
    const C = World.CHUNK;
    for (const dz of [-1, 0]) for (const dx of [-1, 0]) {
      const tx = cx + dx;
      const tz = cz + dz;
      if (!this.inBounds(tx, tz)) continue;
      this.dirtyTerrain.add(this.chunkOf(tx, tz));
      this.dirtyPaths.add(this.chunkOf(tx, tz));
      this.dirtyFences.add(this.chunkOf(tx, tz));
    }
    void C;
  }
  chunkOf(x: number, z: number) {
    const C = World.CHUNK;
    const per = Math.ceil(this.size / C);
    return Math.floor(z / C) * per + Math.floor(x / C);
  }
  get chunksPerSide() {
    return Math.ceil(this.size / World.CHUNK);
  }

  /** 4 corner heights of tile: [nw(x,z), ne(x+1,z), se(x+1,z+1), sw(x,z+1)] */
  corners(x: number, z: number): [number, number, number, number] {
    return [this.ch(x, z), this.ch(x + 1, z), this.ch(x + 1, z + 1), this.ch(x, z + 1)];
  }
  tileMinH(x: number, z: number) {
    const c = this.corners(x, z);
    return Math.min(c[0], c[1], c[2], c[3]);
  }
  tileMaxH(x: number, z: number) {
    const c = this.corners(x, z);
    return Math.max(c[0], c[1], c[2], c[3]);
  }
  isFlat(x: number, z: number) {
    const c = this.corners(x, z);
    return c[0] === c[1] && c[1] === c[2] && c[2] === c[3];
  }
  /**
   * If the tile is a simple one-unit slope, return the direction it rises toward, else -1.
   * Returns -2 if the tile is flat.
   */
  slopeDir(x: number, z: number): number {
    const [nw, ne, se, sw] = this.corners(x, z);
    if (nw === ne && ne === se && se === sw) return -2;
    const lo = Math.min(nw, ne, se, sw);
    // rises toward east: ne,se high
    if (ne === se && nw === sw && ne === nw + 1) return 0;
    if (sw === se && nw === ne && sw === nw + 1) return 1;
    if (nw === sw && ne === se && nw === ne + 1) return 2;
    if (nw === ne && sw === se && nw === sw + 1) return 3;
    void lo;
    return -1;
  }

  /** Terrain height (meters) at world position, bilinear over corners (matches render mesh). */
  heightAt(wx: number, wz: number): number {
    const fx = wx / TILE;
    const fz = wz / TILE;
    let x = Math.floor(fx);
    let z = Math.floor(fz);
    if (x < 0 || z < 0 || x >= this.size || z >= this.size) {
      x = Math.max(0, Math.min(this.size - 1, x));
      z = Math.max(0, Math.min(this.size - 1, z));
    }
    const u = Math.max(0, Math.min(1, fx - x));
    const v = Math.max(0, Math.min(1, fz - z));
    const [nw, ne, se, sw] = this.corners(x, z);
    return (nw * (1 - u) + ne * u) * (1 - v) + (sw * (1 - u) + se * u) * v;
  }

  isWater(x: number, z: number) {
    return this.tileMinH(x, z) < this.waterLevel;
  }
  isOwned(x: number, z: number) {
    return this.inBounds(x, z) && this.own[this.idx(x, z)] === Own.Owned;
  }

  // ------------------------------------------------------------------ paths
  hasPath(x: number, z: number) {
    return this.inBounds(x, z) && this.pathType[this.idx(x, z)] !== 0;
  }
  /** Height of the path surface on the given edge of tile (meters). */
  pathEdgeH(x: number, z: number, d: number): number {
    const i = this.idx(x, z);
    const h = this.pathH[i];
    const s = this.pathSlope[i];
    if (s < 0) return h;
    if (d === s) return h + 1;
    if (d === ((s + 2) & 3)) return h;
    return NaN; // side of a sloped path: no connection
  }
  /** Surface height of the path at the tile center */
  pathCenterH(x: number, z: number): number {
    const i = this.idx(x, z);
    return this.pathH[i] + (this.pathSlope[i] >= 0 ? 0.5 : 0);
  }
  /** Path surface height at a local position within a tile (lx, lz in [0,1]) */
  pathHeightLocal(x: number, z: number, lx: number, lz: number): number {
    const i = this.idx(x, z);
    const h = this.pathH[i];
    const s = this.pathSlope[i];
    if (s < 0) return h;
    const t = s === 0 ? lx : s === 1 ? lz : s === 2 ? 1 - lx : 1 - lz;
    return h + t;
  }
  pathConnects(x: number, z: number, d: number): boolean {
    const nx = x + DX[d];
    const nz = z + DZ[d];
    if (!this.hasPath(x, z) || !this.hasPath(nx, nz)) return false;
    const a = this.pathEdgeH(x, z, d);
    const b = this.pathEdgeH(nx, nz, (d + 2) & 3);
    return a === b;
  }
  isElevated(x: number, z: number) {
    const i = this.idx(x, z);
    if (!this.pathType[i]) return false;
    return this.pathH[i] > this.tileMaxH(x, z) + 0.01 ||
      (this.pathSlope[i] < 0 && this.pathH[i] > this.tileMinH(x, z) && !this.isFlat(x, z));
  }
  markPathDirty(x: number, z: number) {
    this.pathVersion++;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const tx = x + dx;
        const tz = z + dz;
        if (this.inBounds(tx, tz)) this.dirtyPaths.add(this.chunkOf(tx, tz));
      }
  }

  // ------------------------------------------------------------------ fences
  setFence(x: number, z: number, d: number, type: number) {
    if (!this.inBounds(x, z)) return;
    this.fence[this.idx(x, z) * 4 + d] = type;
    this.dirtyFences.add(this.chunkOf(x, z));
  }
}
