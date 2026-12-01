/**
 * Map overlays: a translucent heat map draped over the land and ground-level paths, coloured
 * per tile from live park data (crowding, happiness, litter, how far guests walk to the nearest
 * attraction, and scenery beauty). One data texture, one mesh, refreshed a few times a second.
 */
import * as THREE from 'three';
import type { GameSim } from '../sim/game';
import { TILE } from '../sim/world';
import { shopFront } from '../sim/entities';
import { DX, DZ } from '../util/math';

export type OverlayMode = 'off' | 'crowd' | 'happy' | 'litter' | 'reach' | 'beauty';

export interface OverlayInfo {
  id: Exclude<OverlayMode, 'off'>;
  name: string;
  icon: string;
  low: string;
  high: string;
  /** css gradient for the legend */
  ramp: string;
  tip: string;
}

export const OVERLAYS: OverlayInfo[] = [
  { id: 'crowd', name: 'Crowding', icon: 'people', low: 'Quiet', high: 'Packed', ramp: 'linear-gradient(90deg,#3cc8ff,#7ee06a,#ffd23a,#ff5a3a)', tip: 'Where guests are bunching up. Packed paths make guests unhappy.' },
  { id: 'happy', name: 'Happiness', icon: 'smile', low: 'Unhappy', high: 'Happy', ramp: 'linear-gradient(90deg,#ff4a4a,#ffb43a,#ffe14a,#5ad07a)', tip: 'How guests feel, averaged where they are standing.' },
  { id: 'litter', name: 'Litter', icon: 'bin', low: 'Clean', high: 'Filthy', ramp: 'linear-gradient(90deg,#e8d0a0,#c88a3a,#a8401a,#6a1a10)', tip: 'Litter and vomit on the paths. Send handymen, add bins.' },
  { id: 'reach', name: 'Reach', icon: 'path', low: 'Close', high: 'Far', ramp: 'linear-gradient(90deg,#3ad07a,#c8e04a,#ffb43a,#ff4a4a)', tip: 'Walking distance from each path to the nearest ride or shop. Red paths are dead zones.' },
  { id: 'beauty', name: 'Beauty', icon: 'flower', low: 'Plain', high: 'Lovely', ramp: 'linear-gradient(90deg,#4a3a8a,#9a5ad8,#ff7ab8,#ffd86a)', tip: 'Scenery value around each tile. Rides in lovely spots get more exciting.' },
];

/** colour ramp lookup: stops of [r,g,b] at even spacing */
function ramp(stops: [number, number, number][], t: number, out: number[]) {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  for (let k = 0; k < 3; k++) out[k] = stops[i][k] + (stops[i + 1][k] - stops[i][k]) * f;
}
const RAMPS: Record<string, [number, number, number][]> = {
  crowd: [[60, 200, 255], [126, 224, 106], [255, 210, 58], [255, 90, 58]],
  happy: [[255, 74, 74], [255, 180, 58], [255, 225, 74], [90, 208, 122]],
  litter: [[232, 208, 160], [200, 138, 58], [168, 64, 26], [106, 26, 16]],
  reach: [[58, 208, 122], [200, 224, 74], [255, 180, 58], [255, 74, 74]],
  beauty: [[74, 58, 138], [154, 90, 216], [255, 122, 184], [255, 216, 106]],
};

export class OverlayView {
  readonly mesh: THREE.Mesh;
  mode: OverlayMode = 'off';
  private tex: THREE.DataTexture;
  private data: Uint8Array;
  private S: number;
  private t = 0;
  private geoVersion = -1;
  private val: Float32Array;
  private cnt: Float32Array;

  constructor(private sim: GameSim, parent: THREE.Object3D) {
    const S = (this.S = sim.park.world.size);
    this.data = new Uint8Array(S * S * 4);
    this.val = new Float32Array(S * S);
    this.cnt = new Float32Array(S * S);
    this.tex = new THREE.DataTexture(this.data, S, S, THREE.RGBAFormat);
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, toneMapped: false, fog: false });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'overlay';
    parent.add(this.mesh);
  }

  /** the overlay colours per tile (RGBA), for the minimap */
  get pixels(): Uint8Array {
    return this.data;
  }

  setMode(m: OverlayMode) {
    this.mode = m;
    this.mesh.visible = m !== 'off';
    this.t = 0;
  }

  /** drape: one vertex per tile corner, just above the ground or a ground-level path */
  private buildGeometry() {
    const w = this.sim.park.world;
    const S = this.S;
    const N = S + 1;
    const pos = new Float32Array(N * N * 3);
    const uv = new Float32Array(N * N * 2);
    for (let z = 0; z <= S; z++)
      for (let x = 0; x <= S; x++) {
        let y = w.heightAt(Math.min(x, S - 0.001) * TILE, Math.min(z, S - 0.001) * TILE);
        for (const [tx, tz] of [[x - 1, z - 1], [x, z - 1], [x - 1, z], [x, z]])
          if (w.inBounds(tx, tz) && w.hasPath(tx, tz) && !w.isElevated(tx, tz)) y = Math.max(y, w.pathCenterH(tx, tz));
        const i = z * N + x;
        pos.set([x * TILE, y + 0.28, z * TILE], i * 3);
        uv.set([x / S, z / S], i * 2);
      }
    const idx = new Uint32Array(S * S * 6);
    let k = 0;
    for (let z = 0; z < S; z++)
      for (let x = 0; x < S; x++) {
        const a = z * N + x;
        idx.set([a, a + N, a + 1, a + 1, a + N, a + N + 1], k);
        k += 6;
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
  }

  update(dt: number, terrainVersion: number) {
    if (this.mode === 'off') return;
    if (terrainVersion !== this.geoVersion) {
      this.geoVersion = terrainVersion;
      this.buildGeometry();
    }
    this.t -= dt;
    if (this.t > 0) return;
    this.t = this.mode === 'crowd' || this.mode === 'happy' ? 0.35 : 1.2;
    this.compute();
  }

  /** fill the data texture for the current mode */
  private compute() {
    const sim = this.sim;
    const w = sim.park.world;
    const S = this.S;
    const val = this.val;
    const cnt = this.cnt;
    val.fill(0);
    cnt.fill(0);
    const d = this.data;
    d.fill(0);
    const c = [0, 0, 0];
    const put = (i: number, t: number, a: number) => {
      ramp(RAMPS[this.mode], t, c);
      d[i * 4] = c[0];
      d[i * 4 + 1] = c[1];
      d[i * 4 + 2] = c[2];
      d[i * 4 + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
    };
    if (this.mode === 'crowd' || this.mode === 'happy') {
      // splat guests into a 3x3 neighbourhood for a smooth map
      for (const g of sim.guests.list) {
        if (!g.inPark || g.state === 'riding') continue;
        const tx = Math.floor(g.x / TILE);
        const tz = Math.floor(g.z / TILE);
        for (let oz = -1; oz <= 1; oz++)
          for (let ox = -1; ox <= 1; ox++) {
            const x = tx + ox;
            const z = tz + oz;
            if (!w.inBounds(x, z)) continue;
            const wgt = ox === 0 && oz === 0 ? 1 : ox === 0 || oz === 0 ? 0.5 : 0.25;
            const i = w.idx(x, z);
            cnt[i] += wgt;
            val[i] += wgt * g.happiness;
          }
      }
      for (let i = 0; i < S * S; i++) {
        if (cnt[i] < 0.2) continue;
        if (this.mode === 'crowd') put(i, cnt[i] / 7, 0.25 + Math.min(0.5, cnt[i] * 0.12));
        else put(i, (val[i] / cnt[i] - 30) / 60, Math.min(0.72, 0.2 + cnt[i] * 0.18)); // 30% red .. 90% green
      }
    } else if (this.mode === 'litter') {
      for (let i = 0; i < S * S; i++) {
        const v = w.litter[i] + w.vomit[i] * 2;
        if (v > 0) put(i, v / 8, 0.35 + Math.min(0.45, v * 0.08));
      }
    } else if (this.mode === 'reach') {
      // walking distance along paths from every ride queue and shop counter
      const dist = new Int32Array(S * S).fill(-1);
      const q: number[] = [];
      const seed = (x: number, z: number) => {
        if (!w.inBounds(x, z)) return;
        const i = w.idx(x, z);
        if (w.pathType[i] && dist[i] < 0) {
          dist[i] = 0;
          q.push(i);
        }
      };
      for (const r of sim.park.rides) {
        const info = sim.park.nav.queues.get(r.id);
        if (info && info.joinTile >= 0) seed(info.joinTile % S, Math.floor(info.joinTile / S));
      }
      for (const s of sim.park.shops) {
        const [fx, fz] = shopFront(s);
        seed(fx, fz);
      }
      for (let h = 0; h < q.length; h++) {
        const i = q[h];
        const x = i % S;
        const z = Math.floor(i / S);
        for (let dd = 0; dd < 4; dd++) {
          const nx = x + DX[dd];
          const nz = z + DZ[dd];
          if (!w.inBounds(nx, nz)) continue;
          const j = w.idx(nx, nz);
          if (dist[j] >= 0 || !w.pathType[j] || w.pathQueue[j]) continue;
          if (!w.pathConnects(x, z, dd)) continue;
          dist[j] = dist[i] + 1;
          q.push(j);
        }
      }
      for (let i = 0; i < S * S; i++) {
        if (!w.pathType[i] || w.pathQueue[i]) continue;
        if (dist[i] < 0) put(i, 1, 0.7);
        else put(i, dist[i] / 26, 0.62);
      }
    } else if (this.mode === 'beauty') {
      const v = sim.scenery.value;
      let max = 1;
      for (let i = 0; i < S * S; i++) if (v[i] > max) max = v[i];
      for (let i = 0; i < S * S; i++) {
        if (v[i] <= 0.02 * max || !w.isOwned(i % S, Math.floor(i / S))) continue;
        put(i, v[i] / max, 0.25 + 0.4 * (v[i] / max));
      }
    }
    this.tex.needsUpdate = true;
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.tex.dispose();
  }
}
