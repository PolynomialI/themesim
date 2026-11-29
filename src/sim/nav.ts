/**
 * Navigation on the path network: cached BFS distance fields toward destinations, queue line
 * tracing for ride entrances.
 */
import { World } from './world';
import { DX, DZ } from '../util/math';

export const UNREACHABLE = 0xffff;

export interface QueueInfo {
  rideId: number;
  /** tiles from the one next to the entrance outward (index 0 nearest the entrance) */
  tiles: number[];
  /** the tile where new guests join (furthest queue tile, or the entrance approach tile) */
  joinTile: number;
  /** total walkable length (meters) */
  length: number;
}

export class Nav {
  private fields = new Map<string, Uint16Array>();
  private version = -1;
  queues = new Map<number, QueueInfo>();

  constructor(private world: World) {}

  invalidate() {
    this.fields.clear();
  }

  private check() {
    if (this.version !== this.world.pathVersion) {
      this.version = this.world.pathVersion;
      this.fields.clear();
    }
  }

  /** Walkable for general navigation: non-queue path tiles */
  isWalk(i: number) {
    const w = this.world;
    return w.pathType[i] !== 0 && w.pathQueue[i] === 0;
  }

  /**
   * Distance field (in tiles) to the given seed tiles. Expands only through non-queue paths.
   * Seeds themselves may be queue tiles (queue join points).
   */
  field(key: string, seeds: number[]): Uint16Array {
    this.check();
    let f = this.fields.get(key);
    if (f) return f;
    const w = this.world;
    const S = w.size;
    f = new Uint16Array(S * S).fill(UNREACHABLE);
    const q = new Int32Array(S * S);
    let head = 0;
    let tail = 0;
    for (const s of seeds) {
      if (s < 0 || f[s] === 0) continue;
      f[s] = 0;
      q[tail++] = s;
    }
    while (head < tail) {
      const i = q[head++];
      const x = i % S;
      const z = (i - x) / S;
      const d = f[i] + 1;
      for (let dir = 0; dir < 4; dir++) {
        const nx = x + DX[dir];
        const nz = z + DZ[dir];
        if (nx < 0 || nz < 0 || nx >= S || nz >= S) continue;
        const j = nz * S + nx;
        if (f[j] <= d) continue;
        if (!this.isWalk(j)) continue;
        if (!w.pathConnects(x, z, dir) && !this.portalLink(i, j)) continue;
        f[j] = d;
        q[tail++] = j;
      }
    }
    this.fields.set(key, f);
    return f;
  }

  /** extra links (e.g. seed tiles that are not paths, such as the park gate) */
  portalLinks = new Map<number, number[]>();
  private portalLink(a: number, b: number) {
    const l = this.portalLinks.get(a);
    return !!l && l.includes(b);
  }

  /** Neighbouring walkable tiles connected to tile i */
  neighbours(i: number, includeQueue = false): number[] {
    const w = this.world;
    const S = w.size;
    const x = i % S;
    const z = (i - x) / S;
    const out: number[] = [];
    for (let dir = 0; dir < 4; dir++) {
      const nx = x + DX[dir];
      const nz = z + DZ[dir];
      if (nx < 0 || nz < 0 || nx >= S || nz >= S) continue;
      const j = nz * S + nx;
      if (!w.pathType[j]) continue;
      if (!includeQueue && w.pathQueue[j]) continue;
      if (!w.pathConnects(x, z, dir)) continue;
      out.push(j);
    }
    return out;
  }

  /** Next tile from i stepping down the field. Returns -1 if none. */
  step(f: Uint16Array, i: number, rnd: number): number {
    const w = this.world;
    const S = w.size;
    const x = i % S;
    const z = (i - x) / S;
    const cur = f[i];
    let best = -1;
    let bestD = cur;
    let ties = 0;
    for (let k = 0; k < 4; k++) {
      const dir = (k + Math.floor(rnd * 4)) & 3;
      const nx = x + DX[dir];
      const nz = z + DZ[dir];
      if (nx < 0 || nz < 0 || nx >= S || nz >= S) continue;
      const j = nz * S + nx;
      const d = f[j];
      if (d === UNREACHABLE || d >= cur) continue;
      if (!w.pathConnects(x, z, dir) && !this.portalLink(i, j)) continue;
      if (d < bestD) {
        best = j;
        bestD = d;
        ties = 1;
      } else if (d === bestD) {
        ties++;
      }
    }
    return best;
  }

  /**
   * Trace the queue line for a ride entrance. `approach` is the tile adjacent to the entrance.
   */
  traceQueue(rideId: number, approach: number): QueueInfo {
    const w = this.world;
    const S = w.size;
    const tiles: number[] = [];
    if (approach >= 0 && w.pathType[approach] && w.pathQueue[approach]) {
      const seen = new Set<number>();
      let cur = approach;
      while (cur >= 0 && !seen.has(cur)) {
        seen.add(cur);
        tiles.push(cur);
        w.queueRide[cur] = rideId;
        const x = cur % S;
        const z = (cur - x) / S;
        let next = -1;
        for (let dir = 0; dir < 4; dir++) {
          const nx = x + DX[dir];
          const nz = z + DZ[dir];
          if (nx < 0 || nz < 0 || nx >= S || nz >= S) continue;
          const j = nz * S + nx;
          if (seen.has(j) || !w.pathType[j] || !w.pathQueue[j]) continue;
          if (!w.pathConnects(x, z, dir)) continue;
          next = j;
          break;
        }
        cur = next;
      }
    }
    const joinTile = tiles.length ? tiles[tiles.length - 1] : approach;
    const info: QueueInfo = { rideId, tiles, joinTile, length: Math.max(1, tiles.length) * 4 };
    this.queues.set(rideId, info);
    return info;
  }

  clearQueues() {
    this.world.queueRide.fill(0);
    this.queues.clear();
  }
}
