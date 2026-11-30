/**
 * Coaster rendering: swept track geometry per style, supports, catwalks, lift chain, brakes,
 * boosters, station building and trains with rider seats.
 */
import * as THREE from 'three';
import { GeoBuilder } from './geo';
import { M } from './assets';
import { TrackData, TrackSample, sampleTrack, samplePiece, PieceDef, TrackState, trackStates, PIECE } from '../sim/track';
import { CoasterPath, frameAt, CAR_SPACING } from '../sim/coaster';
import { RideEntity } from '../sim/entities';
import { COASTER, CoasterStyle } from '../data/defs';
import { ModelBuilder, T, V3, signBoard, bulbs } from './models/kit';
import { TILE } from '../sim/world';

const _side = new THREE.Vector3();

/** Sweep a circular tube along samples at an offset in the (side, up) frame */
function sweepTube(g: GeoBuilder, smp: { p: THREE.Vector3; t: THREE.Vector3; up: THREE.Vector3 }[], ox: number, oy: number, r: number, seg: number) {
  const base = g.vcount;
  let v = 0;
  let prev: THREE.Vector3 | null = null;
  for (const s of smp) {
    _side.crossVectors(s.t, s.up).normalize();
    const c = s.p.clone().addScaledVector(_side, ox).addScaledVector(s.up, oy);
    if (prev) v += c.distanceTo(prev);
    prev = c;
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const nx = _side.x * Math.cos(a) + s.up.x * Math.sin(a);
      const ny = _side.y * Math.cos(a) + s.up.y * Math.sin(a);
      const nz = _side.z * Math.cos(a) + s.up.z * Math.sin(a);
      g.vert(c.x + nx * r, c.y + ny * r, c.z + nz * r, nx, ny, nz, k / seg, v * 0.5);
    }
  }
  for (let i = 0; i < smp.length - 1; i++)
    for (let k = 0; k < seg; k++) {
      const a = base + i * (seg + 1) + k;
      const b = a + seg + 1;
      g.tri(a, b, a + 1);
      g.tri(a + 1, b, b + 1);
    }
}

/** Sweep a rectangle (w along side, h along up) */
function sweepBox(g: GeoBuilder, smp: { p: THREE.Vector3; t: THREE.Vector3; up: THREE.Vector3 }[], ox: number, oy: number, w: number, h: number) {
  const corners: [number, number][] = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const normals: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  for (let f = 0; f < 4; f++) {
    const base = g.vcount;
    const [ax, ay] = corners[f];
    const [bx, by] = corners[(f + 1) % 4];
    const [nx, ny] = normals[f];
    let v = 0;
    let prev: THREE.Vector3 | null = null;
    for (const s of smp) {
      _side.crossVectors(s.t, s.up).normalize();
      const c = s.p.clone().addScaledVector(_side, ox).addScaledVector(s.up, oy);
      if (prev) v += c.distanceTo(prev);
      prev = c;
      const n = _side.clone().multiplyScalar(nx).addScaledVector(s.up, ny);
      const pa = c.clone().addScaledVector(_side, ax).addScaledVector(s.up, ay);
      const pb = c.clone().addScaledVector(_side, bx).addScaledVector(s.up, by);
      g.vert(pa.x, pa.y, pa.z, n.x, n.y, n.z, 0, v * 0.5);
      g.vert(pb.x, pb.y, pb.z, n.x, n.y, n.z, 1, v * 0.5);
    }
    for (let i = 0; i < smp.length - 1; i++) {
      const a = base + i * 2;
      g.tri(a, a + 2, a + 1);
      g.tri(a + 1, a + 2, a + 3);
    }
  }
}

let chainMat: THREE.MeshStandardMaterial | null = null;
function chainMaterial() {
  if (!chainMat) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#202022';
    g.fillRect(0, 0, 16, 64);
    for (let y = 0; y < 64; y += 8) {
      g.fillStyle = '#5a5a60';
      g.fillRect(3, y + 1, 10, 5);
      g.fillStyle = '#2a2a2e';
      g.fillRect(6, y + 2, 4, 3);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    chainMat = new THREE.MeshStandardMaterial({ map: t, metalness: 0.7, roughness: 0.4 });
  }
  return chainMat;
}

export function trackMaterials(style: CoasterStyle, colors: { a: number; b: number; c: number }) {
  if (style.id === 'wooden') {
    return { rail: M.wood(colors.a || style.railColor, 1, 4), support: M.wood(colors.b || style.supportColor, 1, 3), spine: M.wood(0x6a4a2a, 1, 4), tie: M.wood(0x8a6a4a, 1, 1) };
  }
  return { rail: M.paint(colors.a || style.railColor, 0.3, 0.7), support: M.paint(colors.b || style.supportColor, 0.4, 0.6), spine: M.paint(colors.a || style.railColor, 0.3, 0.7), tie: M.paint(colors.a || style.railColor, 0.35, 0.6) };
}

/** Build track geometry for a list of samples (used for full tracks and ghost previews). */
export function buildTrackMeshes(style: CoasterStyle, colors: { a: number; b: number; c: number }, smp: TrackSample[], groundAt: (x: number, z: number) => number, withSupports: boolean, ghostMat?: THREE.Material): THREE.Group {
  const mats = trackMaterials(style, colors);
  const parts = new Map<THREE.Material, GeoBuilder>();
  const P = (m: THREE.Material) => {
    const mm = ghostMat ?? m;
    let g = parts.get(mm);
    if (!g) parts.set(mm, (g = new GeoBuilder()));
    return g;
  };
  const wooden = style.id === 'wooden';
  const junior = style.id === 'junior';
  const gauge = 0.55;
  // split into runs (break at piece-flag changes doesn't matter for rails)
  if (wooden) {
    sweepBox(P(mats.rail), smp, -gauge, 0.05, 0.22, 0.2);
    sweepBox(P(mats.rail), smp, gauge, 0.05, 0.22, 0.2);
    sweepBox(P(M.brushed(0x9aa0a8)), smp, -gauge, 0.16, 0.12, 0.03);
    sweepBox(P(M.brushed(0x9aa0a8)), smp, gauge, 0.16, 0.12, 0.03);
  } else {
    sweepTube(P(mats.rail), smp, -gauge, 0, 0.065, 8);
    sweepTube(P(mats.rail), smp, gauge, 0, 0.065, 8);
    if (junior) sweepBox(P(mats.spine), smp, 0, -0.35, 0.32, 0.32);
    else sweepTube(P(mats.spine), smp, 0, -0.42, 0.2, 10);
  }
  // ties, chain, brakes, boosters, catwalks at intervals
  let nextTie = 0;
  let nextSupport = 2;
  const side = new THREE.Vector3();
  const chainRuns: TrackSample[][] = [];
  let run: TrackSample[] = [];
  for (let i = 0; i < smp.length; i++) {
    const s = smp[i];
    side.crossVectors(s.t, s.up).normalize();
    if (s.chain) run.push(s);
    else if (run.length) {
      chainRuns.push(run);
      run = [];
    }
    if (s.s >= nextTie) {
      nextTie = s.s + (wooden ? 0.6 : 1.1);
      if (wooden) {
        P(mats.tie).obox(s.p.clone().addScaledVector(s.up, -0.12), side, s.up, s.t, 0.85, 0.08, 0.1, 1);
      } else {
        const g = P(mats.tie);
        const bottom = s.p.clone().addScaledVector(s.up, junior ? -0.35 : -0.42);
        g.cylinder(s.p.clone().addScaledVector(side, -gauge), bottom.clone().addScaledVector(side, -0.08), 0.035, 5, false);
        g.cylinder(s.p.clone().addScaledVector(side, gauge), bottom.clone().addScaledVector(side, 0.08), 0.035, 5, false);
      }
      if (s.flag === 'brakes' || s.flag === 'blockbrake') {
        P(M.paint(0xd83a3a, 0.4, 0.6)).obox(s.p.clone().addScaledVector(s.up, 0.02), side, s.up, s.t, 0.03, 0.12, 0.45, 1);
      }
      if (s.flag === 'booster') {
        for (const sd of [-0.22, 0.22]) {
          const c = s.p.clone().addScaledVector(side, sd).addScaledVector(s.up, -0.05);
          P(M.rubber()).cylinder(c.clone().addScaledVector(s.up, -0.1), c.clone().addScaledVector(s.up, 0.1), 0.18, 10);
        }
      }
    }
    // supports
    if (withSupports && s.s >= nextSupport && s.up.y > 0.55) {
      nextSupport = s.s + (wooden ? 2.4 : 6.5);
      const bottom = s.p.clone().addScaledVector(s.up, wooden ? -0.3 : -0.62);
      const gy = groundAt(bottom.x, bottom.z);
      const h = bottom.y - gy;
      if (h > 0.4) {
        if (wooden) {
          const g = P(mats.support);
          const flat = new THREE.Vector3(side.x, 0, side.z).normalize();
          const l = bottom.clone().addScaledVector(flat, -1.0);
          const r = bottom.clone().addScaledVector(flat, 1.0);
          const lg = new THREE.Vector3(l.x, groundAt(l.x, l.z) - 0.2, l.z);
          const rg = new THREE.Vector3(r.x, groundAt(r.x, r.z) - 0.2, r.z);
          g.obox(l.clone().add(lg).multiplyScalar(0.5), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), 0.1, (l.y - lg.y) / 2, 0.1);
          g.obox(r.clone().add(rg).multiplyScalar(0.5), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), 0.1, (r.y - rg.y) / 2, 0.1);
          g.cylinder(l, r, 0.07, 4, false);
          // X bracing every 3m
          for (let y = Math.min(lg.y, rg.y) + 0.3; y < bottom.y - 1; y += 3) {
            const y2 = Math.min(bottom.y - 0.2, y + 3);
            g.cylinder(new THREE.Vector3(l.x, y, l.z), new THREE.Vector3(r.x, y2, r.z), 0.05, 4, false);
            g.cylinder(new THREE.Vector3(r.x, y, r.z), new THREE.Vector3(l.x, y2, l.z), 0.05, 4, false);
            g.cylinder(new THREE.Vector3(l.x, y, l.z), new THREE.Vector3(r.x, y, r.z), 0.05, 4, false);
          }
        } else {
          const g = P(mats.support);
          const top = bottom.clone();
          const foot = new THREE.Vector3(top.x, gy - 0.3, top.z);
          g.cylinder(foot, top, junior ? 0.14 : 0.2, 10);
          P(M.stone(0xc8c0b4)).cylinder(new THREE.Vector3(foot.x, gy - 0.2, foot.z), new THREE.Vector3(foot.x, gy + 0.25, foot.z), 0.45, 8);
          if (h > 9 && !junior) {
            const flat = new THREE.Vector3(side.x, 0, side.z).normalize();
            const off = top.clone().addScaledVector(flat, 1.6);
            const foot2 = new THREE.Vector3(off.x, groundAt(off.x, off.z) - 0.3, off.z);
            g.cylinder(foot2, top.clone().addScaledVector(s.up, -0.1), 0.16, 8);
            for (let y = gy + 3; y < top.y - 1; y += 4) {
              const a = new THREE.Vector3(top.x, y, top.z);
              const b = new THREE.Vector3(foot2.x + (top.x - foot2.x) * ((y - foot2.y) / (top.y - foot2.y)), y, foot2.z + (top.z - foot2.z) * ((y - foot2.y) / (top.y - foot2.y)));
              g.cylinder(a, b, 0.07, 6, false);
            }
            P(M.stone(0xc8c0b4)).cylinder(new THREE.Vector3(foot2.x, foot2.y + 0.1, foot2.z), new THREE.Vector3(foot2.x, foot2.y + 0.55, foot2.z), 0.4, 8);
          }
        }
      }
    }
  }
  if (run.length) chainRuns.push(run);
  for (const r of chainRuns) {
    if (r.length < 2) continue;
    sweepBox(P(chainMaterial()), r, 0, 0.0, 0.14, 0.05);
    // catwalk + handrail on one side
    const cw = r.map((s) => ({ p: s.p, t: s.t, up: s.up }));
    sweepBox(P(M.tex('grating', 0x9aa0a8, 1, 1)), cw, gauge + 0.65, -0.25, 0.6, 0.04);
    sweepTube(P(M.paint(0xf2c94c, 0.5, 0.4)), cw, gauge + 0.95, 0.75, 0.03, 5);
  }
  const grp = new THREE.Group();
  for (const [mat, g] of parts) {
    if (g.empty) continue;
    const mesh = new THREE.Mesh(g.build(), mat);
    mesh.castShadow = !ghostMat;
    mesh.receiveShadow = !ghostMat;
    grp.add(mesh);
  }
  return grp;
}

function buildCar(style: CoasterStyle, color: number, lead: boolean): { g: THREE.Group; seats: THREE.Object3D[] } {
  const mb = new ModelBuilder();
  const body = M.paint(color, 0.25, 0.5);
  const dark = M.paint(0x22242a, 0.5, 0.5);
  const L = 2.2;
  mb.box(dark, 1.5, 0.25, L - 0.2, T(0, 0.2, 0), 0.06);
  mb.box(body, 1.45, 0.45, L - 0.3, T(0, 0.55, 0), 0.12);
  for (const z of [-0.45, 0.45]) {
    mb.box(M.paint(0x1a1a20, 0.6, 0.2), 1.3, 0.12, 0.55, T(0, 0.75, z), 0.05);
    mb.box(body, 1.4, 0.55, 0.12, T(0, 1.0, z - 0.3), 0.05);
    mb.rod(M.chrome(), V3(-0.6, 1.05, z + 0.18), V3(0.6, 1.05, z + 0.18), 0.035, 6);
  }
  if (lead) {
    mb.geo(body, new THREE.SphereGeometry(0.75, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), T(0, 0.55, 1.0, Math.PI / 2, 0, 0, 1, 0.9, 0.6));
    mb.sphere(M.neon(0xfff0b0, 2), 0.07, T(-0.45, 0.65, 1.38), 8, 6);
    mb.sphere(M.neon(0xfff0b0, 2), 0.07, T(0.45, 0.65, 1.38), 8, 6);
  }
  // wheel assemblies
  for (const s of [-0.55, 0.55]) for (const z of [-0.7, 0.7]) {
    mb.cyl(M.rubber(), 0.09, 0.09, 0.08, T(s, 0.05, z, 0, 0, Math.PI / 2), 10);
  }
  const g = new THREE.Group();
  const built = mb.build('car');
  built.position.y = 0.05;
  g.add(built);
  const seats: THREE.Object3D[] = [];
  for (const z of [-0.45, 0.45])
    for (const x of [-0.33, 0.33]) {
      const o = new THREE.Object3D();
      o.position.set(x, 0.85, z);
      g.add(o);
      seats.push(o);
    }
  void style;
  return { g, seats };
}

function buildStation(r: RideEntity, states: TrackState[], style: CoasterStyle): THREE.Group {
  const mb = new ModelBuilder();
  const t = r.track!;
  const n = t.pieces.findIndex((p) => p.type !== 'station');
  const count = n < 0 ? t.pieces.length : n;
  if (count === 0) return new THREE.Group();
  const s0 = states[0];
  const h = s0.h;
  const dir = s0.dir;
  const fwd = V3(dir === 0 ? 1 : dir === 2 ? -1 : 0, 0, dir === 1 ? 1 : dir === 3 ? -1 : 0);
  const side = V3(-fwd.z, 0, fwd.x);
  const start = V3((s0.x + 0.5) * TILE - fwd.x * TILE * 0.5, h, (s0.z + 0.5) * TILE - fwd.z * TILE * 0.5);
  const len = count * TILE;
  const mid = start.clone().addScaledVector(fwd, len / 2);
  const yaw = Math.atan2(fwd.x, fwd.z);
  const roofCol = style.id === 'wooden' ? 0x7a3a2a : style.id === 'junior' ? 0xf2c94c : 0x2f6ad8;
  for (const sd of [-1, 1]) {
    const c = mid.clone().addScaledVector(side, sd * 1.9);
    mb.box(M.planks(0xd8c8a8, 1, 3), 1.5, h + 0.2, len, T(c.x, (h - 0.6) / 2, c.z, 0, yaw, 0));
    mb.box(M.paint(0xf2c94c, 0.5, 0.2), 0.12, 0.02, len, T(mid.x + side.x * sd * 1.2, h - 0.49, mid.z + side.z * sd * 1.2, 0, yaw, 0));
    for (let i = 0; i <= count; i++) {
      const p = start.clone().addScaledVector(fwd, i * TILE).addScaledVector(side, sd * 2.5);
      mb.cyl(M.paint(0xf2f2f2, 0.4, 0.4), 0.1, 0.12, 3.4, T(p.x, h + 1.1, p.z), 10);
    }
    // gates along platform edge
    for (let i = 0; i < count * 2; i++) {
      const p = start.clone().addScaledVector(fwd, (i + 0.5) * (TILE / 2)).addScaledVector(side, sd * 1.25);
      mb.box(M.chrome(), 0.05, 0.9, TILE / 2 - 0.3, T(p.x, h - 0.05, p.z, 0, yaw, 0));
    }
  }
  const roofY = h + 2.9;
  mb.box(M.paint(roofCol, 0.4, 0.4), 6.2, 0.3, len + 0.6, T(mid.x, roofY, mid.z, 0, yaw, 0), 0.06);
  mb.box(M.tex('slate', 0xffffff, 2, count), 6.4, 0.6, len + 0.8, T(mid.x, roofY + 0.4, mid.z, 0, yaw, 0), 0.08);
  const ends = [start, start.clone().addScaledVector(fwd, len)];
  bulbs(mb, [ends[0].clone().addScaledVector(side, 3.1).setY(roofY - 0.2), ends[1].clone().addScaledVector(side, 3.1).setY(roofY - 0.2)], 0.45, 0.07);
  bulbs(mb, [ends[0].clone().addScaledVector(side, -3.1).setY(roofY - 0.2), ends[1].clone().addScaledVector(side, -3.1).setY(roofY - 0.2)], 0.45, 0.07);
  const g = mb.build('station');
  const sign = signBoard(r.name.toUpperCase(), 4.6, 0.8, { bg: '#1e2a4a', fg: '#ffe9a8', border: '#e7c66a', bulbs: true });
  sign.position.copy(mid).add(V3(0, roofY + 1.3, 0));
  sign.rotation.y = yaw + Math.PI / 2;
  g.add(sign);
  return g;
}

export class CoasterView {
  readonly group = new THREE.Group();
  private track: THREE.Group | null = null;
  private station: THREE.Group | null = null;
  private trains: { cars: { g: THREE.Group; seats: THREE.Object3D[] }[] }[] = [];
  private builtKey = '';
  seatMap: THREE.Object3D[][] = []; // per train: flat list of seats
  constructor(private ride: RideEntity, private groundAt: (x: number, z: number) => number) {
    this.group.name = 'coaster:' + ride.id;
  }

  rebuild() {
    const r = this.ride;
    const style = COASTER.get(r.styleId!)!;
    const key = `${r.track!.pieces.length}:${r.track!.pieces.map((p) => p.type + (p.chain ? 'c' : '')).join(',')}:${r.colors.a}:${r.colors.b}:${r.colors.c}:${r.trains}:${r.carsPerTrain}:${r.name}`;
    if (key === this.builtKey) return;
    this.builtKey = key;
    for (const o of [this.track, this.station]) {
      if (o) {
        o.traverse((x) => (x as THREE.Mesh).geometry?.dispose());
        this.group.remove(o);
      }
    }
    const smp = sampleTrack(r.track!, 0.5);
    this.track = smp.length > 1 ? buildTrackMeshes(style, r.colors, smp, this.groundAt, true) : new THREE.Group();
    this.group.add(this.track);
    this.station = buildStation(r, trackStates(r.track!), style);
    this.group.add(this.station);
    // trains
    for (const t of this.trains) for (const c of t.cars) this.group.remove(c.g);
    this.trains = [];
    this.seatMap = [];
    const nt = r.trains ?? 1;
    const nc = r.carsPerTrain ?? 4;
    for (let i = 0; i < nt; i++) {
      const cars = [];
      const seats: THREE.Object3D[] = [];
      for (let c = 0; c < nc; c++) {
        const car = buildCar(style, r.colors.c || style.carColor, c === 0);
        car.g.visible = false;
        this.group.add(car.g);
        cars.push(car);
        seats.push(...car.seats);
      }
      this.trains.push({ cars });
      this.seatMap.push(seats);
    }
  }

  /** place trains from runtime state */
  updateTrains(path: CoasterPath | null | undefined, states: { s: number }[] | undefined) {
    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const up = new THREE.Vector3();
    const side = new THREE.Vector3();
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.trains.length; i++) {
      const tr = this.trains[i];
      const st = states?.[i];
      for (let c = 0; c < tr.cars.length; c++) {
        const car = tr.cars[c];
        if (!path || !st) {
          car.g.visible = false;
          continue;
        }
        car.g.visible = true;
        frameAt(path, st.s - c * CAR_SPACING - 1.1, pos, tan, up);
        side.crossVectors(tan, up).normalize();
        const realUp = new THREE.Vector3().crossVectors(side, tan).normalize();
        m.makeBasis(side.clone().negate(), realUp, tan);
        car.g.position.copy(pos);
        car.g.quaternion.setFromRotationMatrix(m);
      }
    }
  }

  /** ghost preview of a single piece */
  static ghost(style: CoasterStyle, colors: { a: number; b: number; c: number }, s: TrackState, pd: PieceDef, ok: boolean): THREE.Group {
    const pts = samplePiece(s, pd, 0.4);
    const smp: TrackSample[] = pts.map((p, i) => {
      const prev = pts[Math.max(0, i - 1)].p;
      const next = pts[Math.min(pts.length - 1, i + 1)].p;
      const t = next.clone().sub(prev).normalize();
      const up = new THREE.Vector3(0, 1, 0).sub(t.clone().multiplyScalar(t.y)).normalize();
      if (pd.inversion && !pd.heartline) {
        // approximate loop frame: rotate around side axis
        const sideAxis = new THREE.Vector3().crossVectors(t, new THREE.Vector3(0, 1, 0));
        const a = (i / (pts.length - 1)) * Math.PI * 2;
        up.set(0, 1, 0).applyAxisAngle(sideAxis.lengthSq() > 0.01 ? sideAxis.normalize() : new THREE.Vector3(1, 0, 0), -a);
      }
      if (p.roll) up.applyAxisAngle(t, p.roll);
      return { p: p.p, t, up, s: i * 0.4, piece: 0, chain: false };
    });
    const mat = new THREE.MeshBasicMaterial({ color: ok ? 0x7fd8ff : 0xff5050, transparent: true, opacity: 0.55, depthWrite: false });
    return buildTrackMeshes(style, colors, smp, () => 0, false, mat);
  }
}

export { PIECE };
