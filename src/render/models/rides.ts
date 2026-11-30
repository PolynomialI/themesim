/**
 * Flat ride models with animation and seat anchors.
 * Origin = footprint center at ground level. Front (entrance side) faces +Z.
 */
import * as THREE from 'three';
import { ModelBuilder, T, V3, bulbRing, bulbs, signBoard, awning, coneRoof, flagPole, hipRoof } from './kit';
import { M } from '../assets';
import type { ModelInstance } from './props';
import { clamp, smoothstep } from '../../util/math';

export interface RideAnimCtx {
  phase: 'idle' | 'loading' | 'running' | 'unloading';
  cycleT: number;
  cycle: number;
  status: string;
  night: number;
}

/** 0..1 speed profile over the running phase */
function profile(c: RideAnimCtx, ramp = 0.14): number {
  if (c.phase !== 'running') return 0;
  const t = c.cycleT / c.cycle;
  return smoothstep(0, ramp, t) * (1 - smoothstep(1 - ramp, 1, t));
}

function seat(parent: THREE.Object3D, x: number, y: number, z: number, yaw = 0): THREE.Object3D {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  o.rotation.y = yaw;
  parent.add(o);
  return o;
}

const PAL = [0xd83a3a, 0x2f6ad8, 0xf2c94c, 0x2fae6a, 0x9b59b6, 0xff7eb6, 0xe67e22, 0x1abc9c];

// ------------------------------------------------------------------ paint schemes

export interface RideColors {
  a: number;
  b: number;
  c: number;
}

export interface FlatPaintDef {
  /** what each color slot paints, shown in the ride window */
  labels: [string, string, string];
  /** designed colors (used when a slot is 0) */
  a: number;
  b: number;
  c: number;
  /** slot c paints the vehicles and defaults to a mixed palette */
  mixed?: boolean;
}

export const FLAT_RIDE_PAINT: Record<string, FlatPaintDef> = {
  carousel: { labels: ['Canopy', 'Trim', 'Horses'], a: 0xc8283a, b: 0xf4e8d0, c: 0, mixed: true },
  ferris: { labels: ['Frame', 'Wheel', 'Gondolas'], a: 0x2f6ad8, b: 0xf2f2f6, c: 0, mixed: true },
  cups: { labels: ['Platform', 'Accents', 'Cups'], a: 0x8ad0e8, b: 0xff8ac0, c: 0, mixed: true },
  obstower: { labels: ['Cabin & rings', 'Roof', 'Tower'], a: 0x2f6ad8, b: 0xd83a3a, c: 0xe8e8ee },
  haunted: { labels: ['Walls', 'Roof', 'Trim'], a: 0x8a8aa0, b: 0x8a8aa0, c: 0x2a2236 },
  swings: { labels: ['Canopy', 'Tower', 'Seats'], a: 0x3a8ae8, b: 0xf2c94c, c: 0, mixed: true },
  droptower: { labels: ['Tower', 'Crown & seats', 'Gondola'], a: 0x2a2f3a, b: 0xd83a3a, c: 0xf2c94c },
  ship: { labels: ['Hull', 'Trim', 'Frame'], a: 0x7a4a2a, b: 0xd83a3a, c: 0x3a3a46 },
  scrambler: { labels: ['Arms', 'Hub', 'Cars'], a: 0x2f6ad8, b: 0xd83a3a, c: 0, mixed: true },
  bumper: { labels: ['Roof', 'Bumper rail', 'Cars'], a: 0xc84a3a, b: 0xf2c94c, c: 0, mixed: true },
};

/** Ready-made schemes offered in the ride window (0 = designed color / mixed) */
export const PAINT_PRESETS: { name: string; a: number; b: number; c: number }[] = [
  { name: 'Classic', a: 0, b: 0, c: 0 },
  { name: 'Candy', a: 0xff7eb6, b: 0xbff0e0, c: 0xc8a0f0 },
  { name: 'Ocean', a: 0x2f6ad8, b: 0x8ad0e8, c: 0x1abc9c },
  { name: 'Sunset', a: 0xe67e22, b: 0xf2c94c, c: 0xd83a3a },
  { name: 'Jungle', a: 0x2f8a4a, b: 0x9a6a3a, c: 0xf2c94c },
  { name: 'Royal', a: 0x5a2a8a, b: 0xe8c050, c: 0xd83a3a },
  { name: 'Midnight', a: 0x2a2f3a, b: 0x9b59b6, c: 0x3ad0ff },
  { name: 'Silver', a: 0xc8ccd4, b: 0x2a2f3a, c: 0x9aa0a8 },
];

interface Paint {
  a: number;
  b: number;
  c: number;
  /** which slots the player changed */
  setA: boolean;
  setB: boolean;
  setC: boolean;
  /** vehicle color for vehicle i (mixed palette unless the player chose one) */
  v(i: number, mix?: number[]): number;
}

function paintFor(defId: string, colors?: RideColors): Paint {
  const d = FLAT_RIDE_PAINT[defId] ?? { labels: ['', '', ''], a: 0x888888, b: 0x888888, c: 0x888888 };
  const a = colors?.a || d.a;
  const b = colors?.b || d.b;
  const c = colors?.c || d.c;
  return {
    a,
    b,
    c,
    setA: !!colors?.a,
    setB: !!colors?.b,
    setC: !!colors?.c,
    v: (i, mix = PAL) => (c ? c : mix[i % mix.length]),
  };
}

export const hexCss = (n: number) => '#' + (n & 0xffffff).toString(16).padStart(6, '0');

/** multiply a color's brightness */
function shade(n: number, f: number): number {
  const r = Math.min(255, Math.round(((n >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * f));
  const b = Math.min(255, Math.round((n & 255) * f));
  return (r << 16) | (g << 8) | b;
}

/** Main color of a flat ride (for portals, map markers) */
export function rideMainColor(defId: string, colors?: RideColors): number {
  return paintFor(defId, colors).a;
}

// ------------------------------------------------------------------ carousel

function horse(mb: ModelBuilder, m: THREE.Matrix4, color: number, saddle: number) {
  const body = M.plastic(color, 0.35);
  const gold = M.paint(0xe8c050, 0.25, 0.9);
  const mane = M.plastic(0x4a2a1a, 0.6);
  const p = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => m.clone().multiply(T(x, y, z, rx, ry, rz, sx, sy, sz));
  mb.geo(body, new THREE.CapsuleGeometry(0.22, 0.6, 6, 12), p(0, 0, 0, 0, 0, Math.PI / 2, 1, 1, 0.85));
  mb.geo(body, new THREE.CapsuleGeometry(0.11, 0.35, 4, 10), p(0.42, 0.25, 0, 0, 0, -0.6));
  mb.geo(body, new THREE.CapsuleGeometry(0.1, 0.22, 4, 10), p(0.62, 0.42, 0, 0, 0, -1.25, 1, 1, 0.85));
  mb.geo(mane, new THREE.CapsuleGeometry(0.05, 0.38, 4, 6), p(0.38, 0.38, 0, 0, 0, -0.6));
  for (const s of [-1, 1]) {
    mb.geo(body, new THREE.CapsuleGeometry(0.05, 0.38, 4, 8), p(0.3, -0.3, s * 0.1, 0, 0, s > 0 ? 0.9 : 0.4));
    mb.geo(body, new THREE.CapsuleGeometry(0.05, 0.38, 4, 8), p(-0.32, -0.3, s * 0.1, 0, 0, s > 0 ? -0.5 : -0.2));
    mb.sphere(M.plastic(0x111111), 0.025, p(0.7, 0.5, s * 0.07), 5, 4);
  }
  mb.geo(mane, new THREE.ConeGeometry(0.08, 0.4, 6), p(-0.5, 0.0, 0, 0, 0, 2.3));
  mb.box(M.plastic(saddle, 0.5), 0.3, 0.06, 0.34, p(0, 0.22, 0), 0.02);
  mb.box(gold, 0.04, 0.02, 0.36, p(0, 0.255, 0));
}

const HORSE_COATS = [0xf4f0e8, 0x2a2a2a, 0x8a5a3a, 0xd8c8a8];

function buildCarousel(p: Paint): ModelInstance {
  const root = new THREE.Group();
  const mb = new ModelBuilder();
  const gold = M.paint(0xe8c050, 0.25, 0.9);
  const R = 5.4;
  // static base & steps
  mb.cyl(M.stone(0xd8d0c4), R + 0.4, R + 0.5, 0.35, T(0, 0.175, 0), 48);
  const base = mb.build();
  root.add(base);
  const spin = new THREE.Group();
  root.add(spin);
  const sb = new ModelBuilder();
  sb.cyl(M.planks(0xf0d8b0, 3, 3), R, R, 0.15, T(0, 0.42, 0), 48);
  sb.cyl(M.paint(shade(p.a, 0.88), 0.45, 0.3), R + 0.02, R + 0.02, 0.18, T(0, 0.42, 0), 48, true);
  // center drum with mirrors
  sb.cyl(M.paint(p.b, 0.5, 0.2), 1.5, 1.5, 3.6, T(0, 2.3, 0), 24);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    sb.box(M.glass(0xe0f0ff), 0.6, 1.4, 0.04, T(Math.cos(a) * 1.52, 2.2, Math.sin(a) * 1.52, 0, -a + Math.PI / 2, 0));
    sb.box(gold, 0.66, 0.06, 0.06, T(Math.cos(a) * 1.53, 2.95, Math.sin(a) * 1.53, 0, -a + Math.PI / 2, 0));
  }
  // canopy
  sb.cyl(M.paint(p.b, 0.5, 0.2), R + 0.3, R + 0.3, 0.9, T(0, 4.55, 0), 48, true);
  const canopy = M.fabric(hexCss(p.a), p.setB ? hexCss(p.b) : '#f6eee0', 24);
  sb.lathe(canopy, [[R + 0.6, 0], [R - 0.5, 0.6], [2.5, 1.8], [0.6, 2.6], [0, 2.7]], T(0, 5.0, 0), 24);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    sb.sphere(M.paint(p.a, 0.6, 0.2), 0.22, T(Math.cos(a) * (R + 0.45), 4.02, Math.sin(a) * (R + 0.45), 0, 0, 0, 1, 0.6, 1), 8, 6);
  }
  sb.lathe(gold, [[0, 0], [0.3, 0], [0.4, 0.3], [0.15, 0.8], [0.05, 1.2], [0, 1.25]], T(0, 7.6, 0), 14);
  bulbRing(sb, 0, 4.2, 0, R + 0.32, 56, 0.07);
  bulbRing(sb, 0, 4.9, 0, R + 0.32, 56, 0.07);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const pts = [V3(Math.cos(a) * (R + 0.5), 5.05, Math.sin(a) * (R + 0.5)), V3(Math.cos(a) * 0.7, 7.55, Math.sin(a) * 0.7)];
    bulbs(sb, pts, 0.42, 0.05);
  }
  spin.add(sb.build());
  // horses on poles: 2 rings of 12
  const horses: { o: THREE.Object3D; phase: number }[] = [];
  const seats: THREE.Object3D[] = [];
  for (let ring = 0; ring < 2; ring++) {
    const r = ring === 0 ? 4.3 : 3.0;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + ring * 0.26;
      const pole = new ModelBuilder();
      pole.cyl(gold, 0.04, 0.04, 3.6, T(0, 2.3, 0), 8);
      const pg = pole.build();
      pg.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      spin.add(pg);
      const hb = new ModelBuilder();
      horse(hb, new THREE.Matrix4(), p.v(i + ring, HORSE_COATS), p.a);
      const h = hb.build();
      const holder = new THREE.Group();
      holder.position.set(Math.cos(a) * r, 1.6, Math.sin(a) * r);
      holder.rotation.y = -a - Math.PI;
      holder.add(h);
      spin.add(holder);
      horses.push({ o: holder, phase: i * 1.3 + ring });
      seats.push(seat(holder, 0, 0.25, 0, Math.PI / 2));
    }
  }
  let ang = 0;
  const update = (t: number, dt: number, c: RideAnimCtx) => {
    const sp = profile(c);
    ang += sp * 0.55 * dt;
    spin.rotation.y = ang;
    for (const h of horses) h.o.position.y = 1.55 + Math.sin(ang * 4 + h.phase) * 0.3 * sp;
  };
  return { root, update, seats };
}

// ------------------------------------------------------------------ ferris wheel

function buildFerris(p: Paint): ModelInstance {
  const root = new THREE.Group();
  const R = 9.2;
  const hubY = 10.6;
  const mb = new ModelBuilder();
  const steel = M.paint(p.b, 0.4, 0.6);
  const blue = M.paint(p.a, 0.4, 0.5);
  // A-frames on both sides (x = ±1.6), legs spread along z
  for (const s of [-1, 1]) {
    for (const lz of [-5.5, 5.5]) mb.rod(blue, V3(s * 2.1, 0.3, lz), V3(s * 1.5, hubY, 0), 0.22, 10);
    mb.rod(blue, V3(s * 2.0, 3.5, -3.8), V3(s * 2.0, 3.5, 3.8), 0.12, 8);
    mb.box(M.stone(0xc8c0b4), 1.2, 0.5, 1.2, T(s * 2.1, 0.25, -5.5), 0.05);
    mb.box(M.stone(0xc8c0b4), 1.2, 0.5, 1.2, T(s * 2.1, 0.25, 5.5), 0.05);
  }
  mb.cyl(steel, 0.35, 0.35, 3.6, T(0, hubY, 0, 0, 0, Math.PI / 2), 16);
  // boarding platform & control booth
  mb.box(M.planks(0xd8c8b0, 1, 1), 4.6, 0.4, 3.2, T(0, 0.2, 0), 0.04);
  mb.box(M.paint(0xf2c94c, 0.5, 0.2), 1.0, 2.2, 1.0, T(-2.6, 1.1, 4.0), 0.05);
  root.add(mb.build());
  const wheel = new THREE.Group();
  wheel.position.y = hubY;
  root.add(wheel);
  const wb = new ModelBuilder();
  const N = 16;
  for (const s of [-1, 1]) {
    wb.torus(steel, R, 0.12, T(s * 0.9, 0, 0, 0, Math.PI / 2, 0), 8, 80);
    wb.torus(steel, R * 0.62, 0.08, T(s * 0.9, 0, 0, 0, Math.PI / 2, 0), 6, 64);
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      wb.rod(steel, V3(s * 0.4, 0, 0), V3(s * 0.9, Math.sin(a) * R, Math.cos(a) * R), 0.06, 6);
      const b = ((i + 0.5) / N) * Math.PI * 2;
      wb.rod(steel, V3(s * 0.9, Math.sin(a) * R, Math.cos(a) * R), V3(s * 0.9, Math.sin(b) * R * 0.62, Math.cos(b) * R * 0.62), 0.04, 5);
    }
  }
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    wb.rod(steel, V3(-0.9, Math.sin(a) * R, Math.cos(a) * R), V3(0.9, Math.sin(a) * R, Math.cos(a) * R), 0.07, 6);
    // lights along spokes
    bulbs(wb, [V3(1.0, Math.sin(a) * 1.2, Math.cos(a) * 1.2), V3(1.0, Math.sin(a) * R, Math.cos(a) * R)], 0.7, 0.07, [0xfff0b0, 0xff8ac0, 0x8ad0ff][i % 3]);
  }
  bulbRing(wb, 1.0, 0, 0, 0, 0, 0); // noop to ensure material
  const rimPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    rimPts.push(V3(1.02, Math.sin(a) * R, Math.cos(a) * R));
  }
  bulbs(wb, rimPts, 0.5, 0.07, 0xfff0b0);
  wheel.add(wb.build());
  // gondolas
  const gondolas: THREE.Object3D[] = [];
  const seats: THREE.Object3D[] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.position.set(0, Math.sin(a) * R, Math.cos(a) * R);
    wheel.add(pivot);
    const gb = new ModelBuilder();
    const col = p.v(i);
    gb.rod(steel, V3(-0.7, 0, 0), V3(0.7, 0, 0), 0.04, 6);
    for (const s of [-1, 1]) gb.rod(steel, V3(s * 0.65, 0, 0), V3(s * 0.65, -1.1, 0), 0.03, 5);
    gb.box(M.paint(col, 0.4, 0.4), 1.4, 0.55, 1.5, T(0, -1.55, 0), 0.08);
    gb.box(M.paint(0xf2f2f2, 0.4, 0.2), 1.45, 0.1, 1.55, T(0, -1.25, 0), 0.03);
    gb.geo(M.paint(col, 0.4, 0.4), new THREE.SphereGeometry(0.9, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), T(0, -0.55, 0, 0, 0, 0, 0.85, 0.35, 0.95));
    for (const s of [-1, 1]) for (const z of [-0.65, 0.65]) gb.rod(steel, V3(s * 0.65, -1.25, z), V3(s * 0.55, -0.6, z * 0.9), 0.025, 5);
    const gg = gb.build();
    pivot.add(gg);
    gondolas.push(pivot);
    seats.push(seat(pivot, -0.3, -1.75, 0.35, Math.PI), seat(pivot, 0.3, -1.75, -0.35, 0));
  }
  let ang = 0;
  const update = (_t: number, dt: number, c: RideAnimCtx) => {
    const sp = c.phase === 'running' ? 0.35 + 0.65 * profile(c, 0.1) : 0;
    ang += sp * ((Math.PI * 2) / 80) * dt;
    wheel.rotation.x = ang;
    for (const gp of gondolas) gp.rotation.x = -ang + Math.sin(_t * 1.3 + gp.position.y) * 0.02 * sp;
  };
  return { root, update, seats };
}

// ------------------------------------------------------------------ spinning cups

function buildCups(p: Paint): ModelInstance {
  const root = new THREE.Group();
  const mb = new ModelBuilder();
  mb.cyl(M.stone(0xd8d0c4), 5.6, 5.7, 0.3, T(0, 0.15, 0), 48);
  root.add(mb.build());
  const plat = new THREE.Group();
  root.add(plat);
  const pb = new ModelBuilder();
  pb.cyl(M.paint(p.a, 0.35, 0.3), 5.3, 5.3, 0.2, T(0, 0.4, 0), 48);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    pb.geo(M.paint(i % 2 ? 0xffffff : p.b, 0.4, 0.2), new THREE.CylinderGeometry(5.31, 5.31, 0.005, 6, 1, false, a, Math.PI / 6), T(0, 0.51, 0));
  }
  // center teapot
  pb.lathe(M.paint(0xf6f2ea, 0.25, 0.2), [[0, 0], [1.2, 0], [1.5, 0.6], [1.4, 1.4], [0.9, 1.8], [0.5, 1.9], [0.55, 2.1], [0, 2.3]], T(0, 0.5, 0), 28);
  pb.torus(M.paint(0xf6f2ea, 0.25, 0.2), 0.5, 0.12, T(-1.6, 1.6, 0, 0, 0, 0), 8, 16, Math.PI * 1.3);
  pb.geo(M.paint(0xf6f2ea, 0.25, 0.2), new THREE.CylinderGeometry(0.12, 0.25, 1.4, 10), T(1.7, 1.6, 0, 0, 0, -0.9));
  pb.sphere(M.paint(p.b, 0.3, 0.3), 0.2, T(0, 2.9, 0), 10, 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    pb.sphere(M.plastic([p.b, p.a, 0xf2c94c][i % 3], 0.4), 0.14, T(Math.cos(a) * 1.25, 1.2, Math.sin(a) * 1.25), 8, 6);
  }
  bulbRing(pb, 0, 0.6, 0, 5.25, 48, 0.06);
  plat.add(pb.build());
  const cups: THREE.Object3D[] = [];
  const seats: THREE.Object3D[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const cup = new THREE.Group();
    cup.position.set(Math.cos(a) * 3.3, 0.5, Math.sin(a) * 3.3);
    plat.add(cup);
    const cb = new ModelBuilder();
    const col = p.v(i, [0xd83a7a, 0x3a8ae8, 0xf2c94c, 0x2fae6a, 0x9b59b6, 0xff8a3d]);
    cb.lathe(M.paint(col, 0.25, 0.3), [[0, 0], [0.5, 0], [0.55, 0.15], [1.05, 0.45], [1.25, 1.1], [1.28, 1.25], [1.18, 1.25], [1.12, 1.1], [0.95, 0.5], [0, 0.35]], T(), 32);
    cb.torus(M.paint(0xffffff, 0.3, 0.2), 1.26, 0.06, T(0, 1.25, 0, Math.PI / 2, 0, 0), 6, 32);
    cb.torus(M.paint(col, 0.25, 0.3), 0.35, 0.09, T(1.35, 0.8, 0, 0, 0, 0), 8, 16, Math.PI * 1.2);
    for (let k = 0; k < 8; k++) {
      const b = (k / 8) * Math.PI * 2;
      cb.sphere(M.plastic(0xffffff, 0.4), 0.07, T(Math.cos(b) * 1.15, 0.85, Math.sin(b) * 1.15), 6, 4);
    }
    cb.cyl(M.chrome(), 0.12, 0.12, 0.5, T(0, 0.6, 0), 10);
    cb.cyl(M.chrome(), 0.35, 0.35, 0.06, T(0, 0.9, 0), 16);
    cup.add(cb.build());
    cups.push(cup);
    for (let k = 0; k < 4; k++) {
      const b = (k / 4) * Math.PI * 2;
      seats.push(seat(cup, Math.cos(b) * 0.78, 0.45, Math.sin(b) * 0.78, -b - Math.PI / 2));
    }
  }
  let ang = 0;
  const cupAng = cups.map(() => 0);
  const update = (t: number, dt: number, c: RideAnimCtx) => {
    const sp = profile(c);
    ang += sp * 0.55 * dt;
    plat.rotation.y = ang;
    cups.forEach((cup, i) => {
      cupAng[i] += sp * (1.4 + Math.sin(t * 0.7 + i) * 0.9) * dt;
      cup.rotation.y = -cupAng[i] * (i % 2 ? 1.3 : 1);
    });
  };
  return { root, update, seats };
}

// ------------------------------------------------------------------ observation tower

function buildObsTower(p: Paint): ModelInstance {
  const root = new THREE.Group();
  const H = 40;
  const mb = new ModelBuilder();
  mb.cyl(M.stone(0xd8d0c4), 3.6, 3.8, 0.4, T(0, 0.2, 0), 32);
  mb.cyl(M.paint(p.c, 0.4, 0.5), 0.9, 1.1, H, T(0, H / 2, 0), 24);
  for (let i = 0; i < 20; i++) mb.torus(M.paint(p.a, 0.4, 0.5), 0.95, 0.06, T(0, 2 + i * 1.9, 0, Math.PI / 2, 0, 0), 6, 24);
  mb.cyl(M.paint(p.a, 0.4, 0.5), 2.4, 1.2, 1.6, T(0, H + 0.8, 0), 24);
  mb.geo(M.paint(p.b, 0.4, 0.4), new THREE.ConeGeometry(1.4, 4, 16), T(0, H + 3.6, 0));
  mb.rod(M.chrome(), V3(0, H + 5.5, 0), V3(0, H + 9, 0), 0.06, 6);
  mb.sphere(M.neon(0xff3030, 4), 0.25, T(0, H + 9.1, 0), 10, 8);
  bulbRing(mb, 0, H + 1.6, 0, 2.45, 32, 0.08);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    bulbs(mb, [V3(Math.cos(a) * 1.05, 2, Math.sin(a) * 1.05), V3(Math.cos(a) * 1.05, H, Math.sin(a) * 1.05)], 1.4, 0.08, 0x8ad0ff);
  }
  root.add(mb.build());
  const cabin = new THREE.Group();
  root.add(cabin);
  const cb = new ModelBuilder();
  cb.cyl(M.paint(p.a, 0.4, 0.4), 3.2, 3.2, 0.3, T(0, 0, 0), 32);
  cb.cyl(M.glass(0xa8d8f0), 3.1, 3.1, 2.2, T(0, 1.25, 0), 32, true);
  cb.cyl(M.paint(p.a, 0.4, 0.4), 3.25, 3.0, 0.35, T(0, 2.5, 0), 32);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    cb.box(M.paint(0xf2f2f2, 0.4, 0.4), 0.08, 2.2, 0.08, T(Math.cos(a) * 3.12, 1.25, Math.sin(a) * 3.12));
  }
  bulbRing(cb, 0, 2.7, 0, 3.15, 40, 0.06, 0xfff0b0);
  cabin.add(cb.build());
  const seats: THREE.Object3D[] = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    seats.push(seat(cabin, Math.cos(a) * 2.1, 0.15, Math.sin(a) * 2.1, -a + Math.PI / 2));
  }
  let rot = 0;
  const update = (_t: number, dt: number, c: RideAnimCtx) => {
    let y = 0.6;
    if (c.phase === 'running') {
      const u = c.cycleT / c.cycle;
      const up = smoothstep(0, 0.4, u) * (1 - smoothstep(0.6, 1, u));
      y = 0.6 + up * (H - 6);
      rot += up * 0.25 * dt;
    }
    cabin.position.y = y;
    cabin.rotation.y = rot;
  };
  return { root, update, seats };
}

// ------------------------------------------------------------------ haunted manor

function buildHaunted(p: Paint): ModelInstance {
  const root = new THREE.Group();
  const mb = new ModelBuilder();
  const wall = M.planks(p.a, 3, 2);
  const dark = M.paint(p.c, 0.6, 0.1);
  const roof = M.tex('slate', p.b, 2, 2);
  mb.box(M.stone(0x7a7486, 2, 1), 11, 0.6, 9.5, T(0, 0.3, -0.5), 0.05);
  mb.box(wall, 9, 6, 7.5, T(0, 3.6, -1.2));
  mb.box(dark, 9.3, 0.3, 7.8, T(0, 6.65, -1.2));
  // mansard roof
  mb.geo(roof, new THREE.CylinderGeometry(3.5, 5.6, 3, 4, 1), T(0, 8.3, -1.2, 0, Math.PI / 4, 0, 1.2, 1, 0.95));
  // tower
  mb.box(wall, 2.8, 9, 2.8, T(3.2, 5.1, 1.5));
  mb.geo(roof, new THREE.ConeGeometry(2.4, 4, 4), T(3.2, 11.6, 1.5, 0, Math.PI / 4, 0));
  mb.rod(M.paint(0x1a1a1a), V3(3.2, 13.5, 1.5), V3(3.2, 15, 1.5), 0.05, 5);
  // porch
  mb.box(dark, 4.5, 0.25, 2.2, T(-1, 3.3, 3.2));
  for (const x of [-3, -1, 1]) mb.box(dark, 0.2, 2.8, 0.2, T(x, 1.9, 4.1));
  mb.box(M.paint(0x3a0a12, 0.5, 0.1), 1.6, 2.6, 0.12, T(-1, 1.9, 2.55));
  // windows (glow at night)
  const win = M.neon(0x9aff7a, 1.6);
  const winB = M.neon(0xffa040, 1.4);
  for (const [x, y, z, ry] of [[-3, 4.8, 2.56, 0], [1.2, 4.8, 2.56, 0], [-3.5, 2.2, 2.56, 0], [3.2, 7.5, 2.92, 0], [3.2, 4.3, 2.92, 0], [-4.52, 4.8, -1, Math.PI / 2], [4.52, 2.5, -2, Math.PI / 2]] as number[][]) {
    mb.box(x > 2.5 && y > 7 ? winB : win, 1.0, 1.4, 0.05, T(x, y, z, 0, ry, 0));
    mb.box(dark, 1.15, 0.12, 0.12, T(x, y + 0.75, z + 0.03, 0, ry, 0));
    mb.box(dark, 0.06, 1.4, 0.07, T(x, y, z + 0.04, 0, ry, 0));
  }
  // dead trees & fence
  for (const s of [-1, 1]) {
    const g = mb.g(M.wood(0x3a2a22));
    const bx = s * 4.8;
    g.cylinder(V3(bx, 0.5, 4.2), V3(bx + s * 0.3, 4, 4.2), 0.14, 6);
    g.cylinder(V3(bx + s * 0.2, 2.6, 4.2), V3(bx + s * 1.2, 3.6, 4.4), 0.06, 5);
    g.cylinder(V3(bx + s * 0.25, 3.3, 4.2), V3(bx - s * 0.6, 4.4, 4.1), 0.05, 5);
  }
  root.add(mb.build());
  const sign = signBoard('HAUNTED MANOR', 4.2, 0.8, { bg: '#1a1022', fg: '#b8ff9a', border: '#5a3a6a' });
  sign.position.set(-1, 4.1, 4.4);
  sign.rotation.z = 0.06;
  root.add(sign);
  // floating ghost
  const ghost = new THREE.Mesh(
    new THREE.LatheGeometry([0, 0.35, 0.5, 0.55, 0.45, 0.3, 0].map((r, i) => new THREE.Vector2(r + 0.001, i * 0.25)).reverse(), 16),
    new THREE.MeshStandardMaterial({ color: 0xe8f0ff, emissive: 0x9ab0ff, emissiveIntensity: 0.6, transparent: true, opacity: 0.6 }),
  );
  ghost.material.userData.disposable = true;
  root.add(ghost);
  const bats = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const b = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.08, 3), M.plastic(0x111111));
    b.rotation.x = Math.PI / 2;
    bats.add(b);
  }
  root.add(bats);
  const update = (t: number, _dt: number, c: RideAnimCtx) => {
    ghost.position.set(-3.5 + Math.sin(t * 0.4) * 1.5, 7.8 + Math.sin(t * 1.3) * 0.4, 2.8);
    (ghost.material as THREE.MeshStandardMaterial).opacity = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(t * 0.9)) * (0.4 + c.night * 0.6);
    bats.children.forEach((b, i) => {
      const a = t * (0.8 + i * 0.1) + i * 1.3;
      b.position.set(3.2 + Math.cos(a) * (2 + i * 0.3), 12 + Math.sin(a * 2) * 0.6, 1.5 + Math.sin(a) * (2 + i * 0.3));
      b.rotation.z = Math.sin(t * 12 + i) * 0.6;
    });
    win.emissiveIntensity = (0.3 + c.night * 1.6) * (0.75 + 0.25 * Math.sin(t * 7.3) * Math.sin(t * 3.1));
  };
  return { root, update, seats: [] };
}

// ------------------------------------------------------------------ wave swinger

function buildSwings(p: Paint): ModelInstance {
  const root = new THREE.Group();
  const mb = new ModelBuilder();
  mb.cyl(M.stone(0xd8d0c4), 7.2, 7.4, 0.3, T(0, 0.15, 0), 48);
  mb.cyl(M.planks(0xe0d0b0, 3, 3), 3.2, 3.2, 0.2, T(0, 0.4, 0), 32);
  mb.cyl(M.paint(p.b, 0.4, 0.5), 0.55, 0.75, 9, T(0, 4.8, 0), 20);
  for (let i = 0; i < 9; i++) mb.torus(M.paint(p.setA ? p.a : 0xd83a3a, 0.4, 0.4), 0.62, 0.05, T(0, 1 + i, 0, Math.PI / 2, 0, 0), 6, 20);
  root.add(mb.build());
  const top = new THREE.Group();
  top.position.y = 9.4;
  root.add(top);
  const crown = new THREE.Group();
  top.add(crown);
  const cb = new ModelBuilder();
  cb.cyl(M.paint(0xf6eee0, 0.4, 0.3), 6.2, 6.2, 0.7, T(0, 0, 0), 40, true);
  cb.lathe(M.fabric(hexCss(p.a), '#f6eee0', 20), [[6.6, 0], [5.5, 0.6], [2, 1.9], [0, 2.4]], T(0, 0.3, 0), 20);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    cb.sphere(M.paint(p.a, 0.5, 0.2), 0.3, T(Math.cos(a) * 6.5, -0.35, Math.sin(a) * 6.5, 0, 0, 0, 1, 0.6, 1), 8, 6);
  }
  bulbRing(cb, 0, -0.2, 0, 6.25, 60, 0.07);
  bulbRing(cb, 0, 0.35, 0, 6.25, 60, 0.07, 0x8ad0ff);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    bulbs(cb, [V3(Math.cos(a) * 6.4, 0.4, Math.sin(a) * 6.4), V3(0, 2.6, 0)], 0.45, 0.05);
  }
  cb.sphere(M.paint(0xe8c050, 0.3, 0.9), 0.3, T(0, 2.8, 0), 10, 8);
  crown.add(cb.build());
  const chains: THREE.Object3D[] = [];
  const seats: THREE.Object3D[] = [];
  const steel = M.chrome();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = i % 2 ? 5.6 : 4.6;
    const pivot = new THREE.Group();
    pivot.position.set(Math.cos(a) * r, -0.3, Math.sin(a) * r);
    pivot.rotation.y = -a;
    crown.add(pivot);
    const sb = new ModelBuilder();
    const L = 4.4;
    sb.rod(steel, V3(0, 0, -0.25), V3(0, -L, -0.25), 0.015, 4);
    sb.rod(steel, V3(0, 0, 0.25), V3(0, -L, 0.25), 0.015, 4);
    sb.box(M.paint(p.v(i), 0.4, 0.4), 0.45, 0.08, 0.55, T(0.05, -L - 0.05, 0), 0.03);
    sb.box(M.paint(p.v(i), 0.4, 0.4), 0.08, 0.5, 0.55, T(-0.18, -L + 0.2, 0), 0.03);
    sb.rod(steel, V3(0.25, -L + 0.25, -0.25), V3(0.25, -L + 0.25, 0.25), 0.02, 4);
    pivot.add(sb.build());
    chains.push(pivot);
    seats.push(seat(pivot, 0.05, -L - 0.02, 0, Math.PI / 2));
  }
  let ang = 0;
  const update = (t: number, dt: number, c: RideAnimCtx) => {
    const sp = profile(c, 0.18);
    ang += sp * 1.15 * dt;
    crown.rotation.y = ang;
    const lift = sp;
    top.position.y = 9.4 + lift * 2.5;
    top.rotation.x = Math.sin(t * 0.35) * 0.12 * lift;
    top.rotation.z = Math.cos(t * 0.35) * 0.12 * lift;
    const swing = Math.atan((sp * 1.15) ** 2 * 5.5 / 9.81) ;
    for (const ch of chains) ch.rotation.z = swing;
  };
  return { root, update, seats };
}

// ------------------------------------------------------------------ drop tower

function buildDropTower(p: Paint): ModelInstance {
  const root = new THREE.Group();
  const H = 56;
  const mb = new ModelBuilder();
  mb.cyl(M.stone(0xc8c0b4), 3.8, 4.0, 0.5, T(0, 0.25, 0), 32);
  mb.cyl(M.paint(p.a, 0.4, 0.6), 1.3, 1.5, H, T(0, H / 2, 0), 6);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    mb.box(M.brushed(0xc8ccd0), 0.12, H - 2, 0.3, T(Math.cos(a) * 1.42, H / 2, Math.sin(a) * 1.42, 0, -a, 0));
  }
  mb.cyl(M.paint(p.b, 0.4, 0.5), 2.6, 1.6, 2.4, T(0, H + 1.2, 0), 6);
  mb.cyl(M.paint(0xf2f2f2, 0.4, 0.3), 2.65, 2.65, 0.3, T(0, H + 2.5, 0), 6);
  mb.rod(M.chrome(), V3(0, H + 2.6, 0), V3(0, H + 7, 0), 0.08, 6);
  mb.sphere(M.neon(0xff3030, 5), 0.3, T(0, H + 7.2, 0), 10, 8);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    bulbs(mb, [V3(Math.cos(a) * 1.35, 1, Math.sin(a) * 1.35), V3(Math.cos(a) * 1.35, H, Math.sin(a) * 1.35)], 1.2, 0.08, k % 2 ? 0xff4040 : 0xffffff);
  }
  // fence around
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    mb.rod(M.paint(p.a), V3(Math.cos(a) * 3.7, 0.5, Math.sin(a) * 3.7), V3(Math.cos(a) * 3.7, 1.6, Math.sin(a) * 3.7), 0.04, 5);
  }
  mb.torus(M.paint(p.c, 0.4, 0.4), 3.7, 0.05, T(0, 1.6, 0, Math.PI / 2, 0, 0), 6, 48);
  root.add(mb.build());
  const ring = new THREE.Group();
  root.add(ring);
  const rb = new ModelBuilder();
  rb.cyl(M.paint(p.c, 0.35, 0.4), 2.4, 2.4, 1.4, T(0, 0.7, 0), 24, true);
  rb.cyl(M.paint(p.a, 0.4, 0.5), 2.45, 2.45, 0.25, T(0, 1.5, 0), 24);
  const seats: THREE.Object3D[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const x = Math.cos(a) * 2.75;
    const z = Math.sin(a) * 2.75;
    rb.box(M.paint(p.b, 0.4, 0.3), 0.6, 1.0, 0.18, T(Math.cos(a) * 2.55, 0.9, Math.sin(a) * 2.55, 0, -a + Math.PI / 2, 0), 0.04);
    rb.box(M.paint(p.a, 0.5, 0.4), 0.55, 0.12, 0.45, T(x, 0.35, z, 0, -a + Math.PI / 2, 0), 0.03);
    rb.torus(M.chrome(), 0.22, 0.04, T(Math.cos(a) * 2.85, 1.0, Math.sin(a) * 2.85, 0, -a, 0), 6, 12, Math.PI);
    seats.push(seat(ring, x, 0.4, z, -a - Math.PI / 2));
  }
  ring.add(rb.build());
  const update = (t: number, _dt: number, c: RideAnimCtx) => {
    let y = 0.6;
    if (c.phase === 'running') {
      const u = c.cycleT / c.cycle;
      const top = H - 5;
      if (u < 0.55) y = 0.6 + smoothstep(0.02, 0.55, u) * top;
      else if (u < 0.72) y = 0.6 + top + Math.sin(t * 20) * 0.02;
      else if (u < 0.8) {
        const f = (u - 0.72) / 0.08;
        y = 0.6 + top * (1 - f * f);
      } else y = 0.6 + Math.max(0, Math.sin((u - 0.8) * 30) * 0.4 * (1 - (u - 0.8) * 5));
    }
    ring.position.y = clamp(y, 0.6, H);
  };
  return { root, update, seats };
}

// ------------------------------------------------------------------ pirate ship

function buildShip(p: Paint): ModelInstance {
  const root = new THREE.Group();
  const pivotY = 12;
  const mb = new ModelBuilder();
  const steel = M.paint(p.c, 0.4, 0.7);
  for (const s of [-1, 1]) {
    mb.rod(steel, V3(s * 4.6, 0.3, -5), V3(s * 1.7, pivotY, 0), 0.3, 10);
    mb.rod(steel, V3(s * 4.6, 0.3, 5), V3(s * 1.7, pivotY, 0), 0.3, 10);
    mb.box(M.stone(0xc8c0b4), 1.4, 0.6, 1.4, T(s * 4.6, 0.3, -5), 0.05);
    mb.box(M.stone(0xc8c0b4), 1.4, 0.6, 1.4, T(s * 4.6, 0.3, 5), 0.05);
  }
  mb.cyl(steel, 0.4, 0.4, 4, T(0, pivotY, 0, 0, 0, Math.PI / 2), 16);
  mb.box(M.planks(0xd8c8b0, 1, 1), 5, 0.6, 3, T(0, 0.3, 6.5), 0.04);
  root.add(mb.build());
  const arm = new THREE.Group();
  arm.position.y = pivotY;
  root.add(arm);
  const sb = new ModelBuilder();
  for (const s of [-1, 1]) {
    sb.rod(steel, V3(s * 1.5, 0, 0), V3(s * 1.2, -8.2, -4), 0.18, 8);
    sb.rod(steel, V3(s * 1.5, 0, 0), V3(s * 1.2, -8.2, 4), 0.18, 8);
  }
  // hull: lathe-like boat shape via a deformed cylinder
  const hullGeo = new THREE.CylinderGeometry(1, 1, 14, 24, 8, true, Math.PI / 2, Math.PI);
  const pos = hullGeo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const t = y / 7; // -1..1 along length
    const w = Math.cos(t * Math.PI / 2) ** 0.6;
    const sheer = t * t * 1.6;
    pos.setXYZ(i, -x * 2.3 * w, z * 2.0 * (0.4 + 0.6 * w) + sheer, y);
  }
  hullGeo.computeVertexNormals();
  const hullMat = M.wood(p.a, 4, 1).clone();
  hullMat.side = THREE.DoubleSide;
  hullMat.userData.disposable = true;
  sb.geo(hullMat, hullGeo, T(0, -9.2, 0, 0, 0, 0));
  // transom (flat stern & bow caps)
  sb.box(M.paint(shade(p.b, 0.55), 0.5, 0.2), 4.5, 1.6, 0.2, T(0, -9.0, -7.0), 0.05);
  sb.box(M.planks(0xc8a878, 1, 3), 4.2, 0.15, 12, T(0, -9.25, 0));
  // gunwale, stripes & shields
  for (const s of [-1, 1]) {
    sb.box(M.paint(0xd8b050, 0.4, 0.6), 0.12, 0.25, 13, T(s * 2.2, -8.9, 0));
    for (let k = -5; k <= 5; k += 2) sb.sphere(M.paint(k % 4 ? p.b : 0xf2f2f2, 0.4, 0.4), 0.4, T(s * 2.3, -9.5, k, 0, 0, 0, 0.3, 1, 1), 10, 8);
  }
  // benches
  for (let row = 0; row < 6; row++) {
    const z = -5 + row * 2;
    sb.box(M.wood(0x6a3a1a), 3.8, 0.4, 0.5, T(0, -9.0, z), 0.04);
    sb.box(M.wood(0x6a3a1a), 3.8, 0.6, 0.12, T(0, -8.6, z - 0.3), 0.03);
    sb.rod(M.chrome(), V3(-1.9, -8.6, z + 0.45), V3(1.9, -8.6, z + 0.45), 0.04, 6);
  }
  // mast & sail
  sb.cyl(M.wood(0x5a3a1a), 0.15, 0.2, 6, T(0, -6, 6.4), 10);
  sb.geo(M.fabric('#f6eee0', hexCss(p.b), 6), new THREE.PlaneGeometry(2.6, 2.4, 4, 4), T(0, -5.6, 6.4, 0, Math.PI / 2, 0));
  sb.geo(M.paint(0xd8b050, 0.4, 0.6), new THREE.ConeGeometry(0.6, 2.2, 10), T(0, -8.4, -7.3, -Math.PI / 2 - 0.3, 0, 0));
  bulbs(sb, [V3(-2.25, -8.7, -6), V3(-2.25, -8.7, 6)], 0.5, 0.06);
  bulbs(sb, [V3(2.25, -8.7, -6), V3(2.25, -8.7, 6)], 0.5, 0.06);
  arm.add(sb.build());
  const seats: THREE.Object3D[] = [];
  for (let row = 0; row < 6; row++)
    for (let k = 0; k < 5; k++) seats.push(seat(arm, -1.6 + k * 0.8, -8.8, -5 + row * 2 + 0.05, 0));
  let swingAmp = 0;
  let ph = 0;
  const update = (_t: number, dt: number, c: RideAnimCtx) => {
    const sp = profile(c, 0.3);
    swingAmp += (sp * 1.25 - swingAmp) * Math.min(1, dt * 0.25);
    ph += dt * (2 * Math.PI / 6.2);
    arm.rotation.x = Math.sin(ph) * swingAmp;
    if (swingAmp < 0.01 && c.phase !== 'running') {
      ph = 0;
      arm.rotation.x *= 0.9;
    }
  };
  return { root, update, seats };
}

// ------------------------------------------------------------------ scrambler

function buildScrambler(p: Paint): ModelInstance {
  const root = new THREE.Group();
  const mb = new ModelBuilder();
  mb.cyl(M.stone(0xd8d0c4), 7.4, 7.6, 0.25, T(0, 0.125, 0), 48);
  mb.cyl(M.paint(0x3a3a46, 0.35, 0.6), 7.2, 7.2, 0.12, T(0, 0.3, 0), 48);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    mb.geo(M.paint(i % 2 ? 0xf2c94c : 0x3a3a46, 0.4, 0.5), new THREE.CylinderGeometry(7.21, 7.21, 0.005, 4, 1, false, a, Math.PI / 9), T(0, 0.37, 0));
  }
  root.add(mb.build());
  const hub = new THREE.Group();
  root.add(hub);
  const hb = new ModelBuilder();
  hb.cyl(M.paint(p.b, 0.4, 0.5), 0.6, 0.9, 3.2, T(0, 1.9, 0), 16);
  hb.sphere(M.paint(0xf2c94c, 0.3, 0.8), 0.7, T(0, 3.6, 0), 14, 10);
  bulbRing(hb, 0, 3.0, 0, 0.92, 16, 0.06);
  hub.add(hb.build());
  const subs: THREE.Object3D[] = [];
  const seats: THREE.Object3D[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const ab = new ModelBuilder();
    ab.rod(M.paint(p.a, 0.4, 0.5), V3(0, 3.0, 0), V3(Math.cos(a) * 3.6, 2.3, Math.sin(a) * 3.6), 0.22, 10);
    bulbs(ab, [V3(0, 3.3, 0), V3(Math.cos(a) * 3.6, 2.6, Math.sin(a) * 3.6)], 0.4, 0.06);
    hub.add(ab.build());
    const sub = new THREE.Group();
    sub.position.set(Math.cos(a) * 3.6, 0, Math.sin(a) * 3.6);
    hub.add(sub);
    subs.push(sub);
    const sb = new ModelBuilder();
    sb.cyl(M.paint(p.a, 0.4, 0.5), 0.3, 0.3, 1.4, T(0, 1.8, 0), 12);
    for (let c = 0; c < 4; c++) {
      const b = (c / 4) * Math.PI * 2;
      const cx = Math.cos(b) * 1.9;
      const cz = Math.sin(b) * 1.9;
      sb.rod(M.paint(p.a, 0.4, 0.5), V3(0, 1.6, 0), V3(cx, 1.2, cz), 0.1, 8);
      const col = p.v(k * 4 + c);
      sb.box(M.paint(col, 0.3, 0.4), 1.3, 0.5, 1.0, T(cx, 0.75, cz, 0, -b, 0), 0.15);
      sb.box(M.paint(col, 0.3, 0.4), 0.15, 0.6, 1.0, T(cx + Math.cos(b) * 0.55, 1.2, cz + Math.sin(b) * 0.55, 0, -b, 0), 0.05);
      sb.rod(M.chrome(), V3(cx - Math.cos(b) * 0.2, 1.1, cz - Math.sin(b) * 0.2), V3(cx - Math.cos(b) * 0.2, 1.1, cz - Math.sin(b) * 0.2).add(V3(-Math.sin(b) * 0.4, 0, Math.cos(b) * 0.4)), 0.03, 4);
      seats.push(seat(sub, cx - Math.sin(b) * 0.25, 0.95, cz + Math.cos(b) * 0.25, -b - Math.PI / 2));
      seats.push(seat(sub, cx + Math.sin(b) * 0.25, 0.95, cz - Math.cos(b) * 0.25, -b - Math.PI / 2));
    }
    sub.add(sb.build());
  }
  let a1 = 0;
  let a2 = 0;
  const update = (_t: number, dt: number, c: RideAnimCtx) => {
    const sp = profile(c, 0.15);
    a1 += sp * 1.0 * dt;
    a2 += sp * 1.7 * dt;
    hub.rotation.y = a1;
    for (const s of subs) s.rotation.y = -a2;
  };
  return { root, update, seats };
}

// ------------------------------------------------------------------ bumper cars

function buildBumper(p: Paint): ModelInstance {
  const root = new THREE.Group();
  const mb = new ModelBuilder();
  const W = 15;
  const D = 13;
  mb.box(M.stone(0xb8b0a4, 2, 2), W + 0.6, 0.4, D + 0.6, T(0, 0.2, -0.3), 0.04);
  mb.box(M.brushed(0x9aa0a8), W, 0.06, D, T(0, 0.43, -0.3));
  // rubber bumper rail
  for (const [x, z, w, d] of [[0, -D / 2 - 0.3, W, 0.3], [0, D / 2 - 0.3, W, 0.3], [-W / 2, -0.3, 0.3, D], [W / 2, -0.3, 0.3, D]] as number[][])
    mb.box(M.plastic(p.b, 0.6), w, 0.5, d, T(x, 0.65, z), 0.08);
  // roof grid (electric ceiling)
  for (const x of [-W / 2 + 0.3, W / 2 - 0.3]) for (const z of [-D / 2, D / 2 - 0.6]) mb.box(M.paint(0x2a2f3a, 0.4, 0.6), 0.3, 5, 0.3, T(x, 2.9, z));
  mb.box(M.paint(0x2a2f3a, 0.3, 0.7), W, 0.15, D, T(0, 5.3, -0.3));
  mb.box(M.paint(0x6a6f7a, 0.3, 0.9), W - 0.4, 0.02, D - 0.4, T(0, 5.21, -0.3));
  awning(mb, M.fabric(p.setA ? hexCss(p.a) : "#d83a3a", "#f6eee0", 16), W + 1, 1.2, 5.4, 4.9, D / 2 - 0.3, 14);
  hipRoof(mb, M.tex("shingles", p.a, 3, 3), W, D, 5.35, 1.6, 0.4);
  mb.sphere(M.paint(0xe8c050, 0.3, 0.9), 0.25, T(0, 7.1, -0.3), 10, 8);
  bulbs(mb, [V3(-W / 2, 5.45, D / 2 - 0.25), V3(W / 2, 5.45, D / 2 - 0.25)], 0.4, 0.07);
  bulbs(mb, [V3(-W / 2, 5.45, -D / 2 - 0.35), V3(W / 2, 5.45, -D / 2 - 0.35)], 0.4, 0.07);
  root.add(mb.build());
  const sign = signBoard('BUMPER CARS', 5, 0.9, { bg: '#2a2f3a', fg: '#ffd84a', border: hexCss(p.setA ? p.a : 0xd83a3a), bulbs: true });
  sign.position.set(0, 6.3, D / 2 - 0.2);
  root.add(sign);
  const cars: { o: THREE.Group; x: number; z: number; vx: number; vz: number; yaw: number; spark: THREE.Mesh }[] = [];
  const seats: THREE.Object3D[] = [];
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0 });
  for (let i = 0; i < 12; i++) {
    const cb = new ModelBuilder();
    const col = p.v(i);
    cb.box(M.plastic(0x1a1a1a, 0.8), 1.7, 0.3, 1.2, T(0, 0.25, 0), 0.12);
    cb.box(M.paint(col, 0.25, 0.4), 1.5, 0.45, 1.05, T(0, 0.6, 0), 0.18);
    cb.box(M.paint(col, 0.25, 0.4), 0.35, 0.4, 1.0, T(-0.55, 0.95, 0), 0.1);
    cb.rod(M.chrome(), V3(-0.6, 1.0, 0), V3(-0.6, 4.7, 0), 0.03, 5);
    cb.torus(M.plastic(0x1a1a1a), 0.18, 0.03, T(0.35, 1.0, 0, 0, 0, Math.PI / 2 - 0.4), 6, 12);
    const g = new THREE.Group();
    g.add(cb.build());
    const sp = new THREE.Mesh(new THREE.SphereGeometry(0.15, 6, 4), sparkMat.clone());
    sp.material.userData.disposable = true;
    sp.position.set(-0.6, 4.85, 0);
    g.add(sp);
    root.add(g);
    const x = -W / 2 + 1.5 + (i % 4) * 3.6;
    const z = -D / 2 + 1.5 + Math.floor(i / 4) * 3.3;
    cars.push({ o: g, x, z, vx: 0, vz: 0, yaw: 0, spark: sp });
    seats.push(seat(g, 0.0, 0.55, 0, Math.PI / 2));
  }
  const update = (t: number, dt: number, c: RideAnimCtx) => {
    const sp = profile(c, 0.08);
    dt = Math.min(dt, 0.05);
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i];
      if (sp > 0.01) {
        const steer = Math.sin(t * (0.6 + i * 0.07) + i * 3.1) * 1.8;
        a.yaw += steer * dt;
        a.vx += Math.cos(a.yaw) * 2.6 * sp * dt;
        a.vz += -Math.sin(a.yaw) * 2.6 * sp * dt;
      }
      a.vx *= 1 - dt * 1.2;
      a.vz *= 1 - dt * 1.2;
      a.x += a.vx * dt;
      a.z += a.vz * dt;
      const mx = W / 2 - 1.1;
      const mz = D / 2 - 1.0;
      if (a.x < -mx || a.x > mx) {
        a.vx *= -0.6;
        a.x = clamp(a.x, -mx, mx);
        a.yaw = Math.PI - a.yaw;
      }
      if (a.z < -mz - 0.3 || a.z > mz - 0.3) {
        a.vz *= -0.6;
        a.z = clamp(a.z, -mz - 0.3, mz - 0.3);
        a.yaw = -a.yaw;
      }
      (a.spark.material as THREE.MeshBasicMaterial).opacity = sp > 0.1 && Math.random() < 0.08 ? 1 : 0;
    }
    // collisions
    for (let i = 0; i < cars.length; i++)
      for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i];
        const b = cars[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.7 && d > 0.001) {
          const nx = dx / d;
          const nz = dz / d;
          const push = (1.7 - d) / 2;
          a.x -= nx * push;
          a.z -= nz * push;
          b.x += nx * push;
          b.z += nz * push;
          const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
          if (rv < 0) {
            a.vx += rv * nx;
            a.vz += rv * nz;
            b.vx -= rv * nx;
            b.vz -= rv * nz;
          }
        }
      }
    for (const a of cars) {
      a.o.position.set(a.x, 0.45, a.z);
      a.o.rotation.y = a.yaw;
    }
  };
  return { root, update, seats };
}

// ------------------------------------------------------------------ registry

export function buildRide(defId: string, colors?: RideColors): ModelInstance {
  const p = paintFor(defId, colors);
  switch (defId) {
    case 'carousel':
      return buildCarousel(p);
    case 'ferris':
      return buildFerris(p);
    case 'cups':
      return buildCups(p);
    case 'obstower':
      return buildObsTower(p);
    case 'haunted':
      return buildHaunted(p);
    case 'swings':
      return buildSwings(p);
    case 'droptower':
      return buildDropTower(p);
    case 'ship':
      return buildShip(p);
    case 'scrambler':
      return buildScrambler(p);
    case 'bumper':
      return buildBumper(p);
  }
  const mb = new ModelBuilder();
  mb.box(M.plastic(0xff00ff), 4, 4, 4, T(0, 2, 0));
  return { root: mb.build() };
}

export { coneRoof, flagPole };
