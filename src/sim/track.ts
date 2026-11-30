/**
 * Roller coaster track: piece definitions, state chaining and continuous centerline curves.
 *
 * Track state at a piece boundary: the center of a tile edge (x, z tile of the tile being
 * entered), rail height h (meters), heading dir, slope and bank.
 * Local frame of a piece: u = forward (along dir), v = right (dir + 1), y = up.
 * Pieces start at u = 0 which is the entry edge of tile (x, z).
 */
import * as THREE from 'three';
import { DX, DZ } from '../util/math';
import { TILE } from './world';

export type Slope = -2 | -1 | 0 | 1 | 2; // down60, down25, flat, up25, up60
export type Bank = 0 | 1 | 2; // none, left, right

export const SLOPE_GRAD: Record<Slope, number> = { [-2]: -2, [-1]: -0.5, 0: 0, 1: 0.5, 2: 2 } as Record<Slope, number>;

export interface TrackState {
  x: number; // tile being entered
  z: number;
  h: number; // rail height meters
  dir: number;
  slope: Slope;
  bank: Bank;
}

export type PieceFlag = 'station' | 'brakes' | 'blockbrake' | 'booster';

export interface PieceDef {
  id: string;
  name: string;
  group: 'straight' | 'slope' | 'turn' | 'bank' | 'special';
  slopeIn: Slope;
  slopeOut: Slope;
  bankIn: Bank;
  bankOut: Bank;
  /** end position in local tile offsets: forward tiles, right tiles; height delta (m) */
  fwd: number;
  right: number;
  dh: number;
  turn: number; // -1 left, 0, +1 right
  radius?: number;
  steep?: boolean;
  inversion?: boolean;
  /** riders' up follows the piece roll around their heartline (zero-g rolls) */
  heartline?: boolean;
  liftable?: boolean;
  flag?: PieceFlag;
  feature?: string; // unlock feature key
  /** local centerline: t in [0,1] -> (u, v, y) relative to start, plus roll (radians, +right) */
  curve: (t: number, out: { u: number; v: number; y: number; roll: number }) => void;
  length: number; // approx meters
}

const L = TILE;

function hermite(t: number, p0: number, m0: number, p1: number, m1: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * m1;
}

function slopePiece(id: string, name: string, sIn: Slope, sOut: Slope, rise: number, opts: Partial<PieceDef> = {}): PieceDef {
  const g0 = SLOPE_GRAD[sIn] * L;
  const g1 = SLOPE_GRAD[sOut] * L;
  return {
    id,
    name,
    group: sIn === 0 && sOut === 0 ? 'straight' : 'slope',
    slopeIn: sIn,
    slopeOut: sOut,
    bankIn: 0,
    bankOut: 0,
    fwd: 1,
    right: 0,
    dh: rise,
    turn: 0,
    steep: Math.abs(sIn) === 2 || Math.abs(sOut) === 2,
    liftable: sOut >= 0 && (sIn > 0 || sOut > 0),
    length: Math.hypot(L, rise),
    curve: (t, o) => {
      o.u = t * L;
      o.v = 0;
      o.y = hermite(t, 0, g0, rise, g1);
      o.roll = 0;
    },
    ...opts,
  };
}

function turnPiece(id: string, name: string, R: number, dirSign: 1 | -1, bank: Bank, opts: Partial<PieceDef> = {}): PieceDef {
  const rollMax = bank ? (dirSign > 0 ? 1 : -1) * (R <= 2 ? 0.5 : R <= 6 ? 0.75 : 0.6) : 0;
  const tiles = (R + 2) / 4;
  return {
    id,
    name,
    group: bank ? 'bank' : 'turn',
    slopeIn: 0,
    slopeOut: 0,
    bankIn: bank,
    bankOut: bank,
    fwd: tiles - 0.5 + 0.5,
    right: dirSign * (tiles - 0.5 + 0.5),
    dh: 0,
    turn: dirSign,
    radius: R,
    length: (Math.PI / 2) * R,
    curve: (t, o) => {
      const a = t * (Math.PI / 2);
      o.u = R * Math.sin(a);
      o.v = dirSign * R * (1 - Math.cos(a));
      o.y = 0;
      o.roll = rollMax;
    },
    ...opts,
  };
}

function bankTransition(id: string, name: string, from: Bank, to: Bank): PieceDef {
  const rollOf = (b: Bank) => (b === 1 ? -0.75 : b === 2 ? 0.75 : 0);
  const r0 = rollOf(from);
  const r1 = rollOf(to);
  return {
    id,
    name,
    group: 'bank',
    slopeIn: 0,
    slopeOut: 0,
    bankIn: from,
    bankOut: to,
    fwd: 1,
    right: 0,
    dh: 0,
    turn: 0,
    feature: 'feature_banked',
    length: L,
    curve: (t, o) => {
      o.u = t * L;
      o.v = 0;
      o.y = 0;
      const s = t * t * (3 - 2 * t);
      o.roll = r0 + (r1 - r0) * s;
    },
  };
}

function helix(id: string, name: string, dirSign: 1 | -1, up: boolean): PieceDef {
  const R = 6;
  const rise = up ? 5 : -5;
  const s: Slope = up ? 1 : -1;
  return {
    id,
    name,
    group: 'turn',
    slopeIn: s,
    slopeOut: s,
    bankIn: 0,
    bankOut: 0,
    fwd: 2,
    right: dirSign * 2,
    dh: rise,
    turn: dirSign,
    radius: R,
    feature: 'feature_helix',
    length: Math.hypot((Math.PI / 2) * R, rise),
    curve: (t, o) => {
      const a = t * (Math.PI / 2);
      o.u = R * Math.sin(a);
      o.v = dirSign * R * (1 - Math.cos(a));
      o.y = rise * t;
      o.roll = dirSign * 0.35 * Math.sin(t * Math.PI);
    },
  };
}

function loopPiece(id: string, name: string, dirSign: 1 | -1): PieceDef {
  // prolate cycloid loop: forward 3 tiles, lateral shift 1 tile, height ~15m
  const fwdLen = 3 * L;
  const a = fwdLen / (Math.PI * 2);
  const R = 7.5;
  const shift = dirSign * L;
  return {
    id,
    name,
    group: 'special',
    slopeIn: 0,
    slopeOut: 0,
    bankIn: 0,
    bankOut: 0,
    fwd: 3,
    right: dirSign,
    dh: 0,
    turn: 0,
    inversion: true,
    steep: true,
    feature: 'feature_loop',
    length: 52,
    curve: (t, o) => {
      const th = t * Math.PI * 2;
      o.u = a * th + R * Math.sin(th) - R * Math.sin(th) * 0; // prolate cycloid
      o.u = a * th + R * Math.sin(th);
      o.y = R * (1 - Math.cos(th));
      const s = t * t * t * (t * (t * 6 - 15) + 10);
      o.v = shift * s;
      o.roll = 0;
    },
  };
}

function zeroGRoll(id: string, name: string, dirSign: 1 | -1): PieceDef {
  // A 360° roll around the riders' heartline over a small hump, 4 tiles long. Riders stay on
  // an almost straight line while the rail twists around them, so the roll is smooth and floaty.
  const len = 4 * L;
  const H = 1.1; // heart height above the rail
  const A = 1.0; // hump height of the heartline (about weightless at 13 m/s)
  return {
    id,
    name,
    group: 'special',
    slopeIn: 0,
    slopeOut: 0,
    bankIn: 0,
    bankOut: 0,
    fwd: 4,
    right: 0,
    dh: 0,
    turn: 0,
    inversion: true,
    heartline: true,
    feature: 'feature_roll',
    length: len + 2,
    curve: (t, o) => {
      const e = t * t * t * (t * (t * 6 - 15) + 10);
      const th = e * Math.PI * 2;
      const heart = H + (A * (1 - Math.cos(Math.PI * 2 * t))) / 2;
      o.u = t * len;
      // the rail sits H below the riders' heart, rotated by the roll
      o.v = dirSign * H * Math.sin(th);
      o.y = heart - H * Math.cos(th);
      o.roll = -dirSign * th;
    },
  };
}

export const PIECES: PieceDef[] = [
  slopePiece('straight', 'Straight', 0, 0, 0),
  slopePiece('station', 'Station', 0, 0, 0, { flag: 'station', group: 'special' }),
  slopePiece('brakes', 'Brakes', 0, 0, 0, { flag: 'brakes', group: 'special' }),
  slopePiece('blockbrake', 'Block Brake', 0, 0, 0, { flag: 'blockbrake', group: 'special' }),
  slopePiece('booster', 'Booster', 0, 0, 0, { flag: 'booster', group: 'special', feature: 'feature_booster' }),
  slopePiece('flat_up25', 'Gentle Climb Start', 0, 1, 1),
  slopePiece('up25', 'Gentle Climb', 1, 1, 2),
  slopePiece('up25_flat', 'Gentle Climb End', 1, 0, 1),
  slopePiece('flat_down25', 'Gentle Drop Start', 0, -1, -1),
  slopePiece('down25', 'Gentle Drop', -1, -1, -2),
  slopePiece('down25_flat', 'Gentle Drop End', -1, 0, -1),
  slopePiece('up25_up60', 'Steep Climb Start', 1, 2, 5, { feature: 'feature_steep' }),
  slopePiece('up60', 'Steep Climb', 2, 2, 8, { feature: 'feature_steep' }),
  slopePiece('up60_up25', 'Steep Climb End', 2, 1, 5, { feature: 'feature_steep' }),
  slopePiece('down25_down60', 'Steep Drop Start', -1, -2, -5, { feature: 'feature_steep' }),
  slopePiece('down60', 'Steep Drop', -2, -2, -8, { feature: 'feature_steep' }),
  slopePiece('down60_down25', 'Steep Drop End', -2, -1, -5, { feature: 'feature_steep' }),
  turnPiece('turnS_L', 'Tight Left', 2, -1, 0),
  turnPiece('turnS_R', 'Tight Right', 2, 1, 0),
  turnPiece('turnM_L', 'Left Turn', 6, -1, 0),
  turnPiece('turnM_R', 'Right Turn', 6, 1, 0),
  turnPiece('turnL_L', 'Wide Left', 10, -1, 0),
  turnPiece('turnL_R', 'Wide Right', 10, 1, 0),
  turnPiece('bankM_L', 'Banked Left', 6, -1, 1, { feature: 'feature_banked' }),
  turnPiece('bankM_R', 'Banked Right', 6, 1, 2, { feature: 'feature_banked' }),
  turnPiece('bankL_L', 'Wide Banked Left', 10, -1, 1, { feature: 'feature_banked' }),
  turnPiece('bankL_R', 'Wide Banked Right', 10, 1, 2, { feature: 'feature_banked' }),
  bankTransition('bank_in_L', 'Bank Left', 0, 1),
  bankTransition('bank_out_L', 'Unbank Left', 1, 0),
  bankTransition('bank_in_R', 'Bank Right', 0, 2),
  bankTransition('bank_out_R', 'Unbank Right', 2, 0),
  helix('helixUp_L', 'Helix Up Left', -1, true),
  helix('helixUp_R', 'Helix Up Right', 1, true),
  helix('helixDown_L', 'Helix Down Left', -1, false),
  helix('helixDown_R', 'Helix Down Right', 1, false),
  loopPiece('loop_L', 'Vertical Loop (left)', -1),
  loopPiece('loop_R', 'Vertical Loop (right)', 1),
  zeroGRoll('roll_L', 'Zero-G Roll (left)', -1),
  zeroGRoll('roll_R', 'Zero-G Roll (right)', 1),
];

export const PIECE = new Map(PIECES.map((p) => [p.id, p]));

export interface TrackPiece {
  type: string;
  chain?: boolean;
}

export interface TrackData {
  start: TrackState;
  pieces: TrackPiece[];
  complete: boolean;
}

// ------------------------------------------------------------------ state math

/** Entry point (world meters) of a state: center of the tile edge being entered */
export function stateEntryPoint(s: TrackState, out = new THREE.Vector3()): THREE.Vector3 {
  // tile center minus half a tile along heading
  const cx = (s.x + 0.5) * TILE - DX[s.dir] * TILE * 0.5;
  const cz = (s.z + 0.5) * TILE - DZ[s.dir] * TILE * 0.5;
  return out.set(cx, s.h, cz);
}

export function nextState(s: TrackState, p: PieceDef): TrackState {
  const f = s.dir;
  const r = (s.dir + 1) & 3;
  // end position: entry point + fwd tiles forward + right tiles; convert to "tile being entered"
  const endDir = (s.dir + p.turn + 4) & 3;
  // entry point of start
  const ex = (s.x + 0.5) * TILE - DX[f] * TILE * 0.5;
  const ez = (s.z + 0.5) * TILE - DZ[f] * TILE * 0.5;
  // local end point
  const o = { u: 0, v: 0, y: 0, roll: 0 };
  p.curve(1, o);
  const wx = ex + DX[f] * o.u + DX[r] * o.v;
  const wz = ez + DZ[f] * o.u + DZ[r] * o.v;
  // tile being entered: step half a tile forward along end direction from the edge point
  const tx = Math.floor((wx + DX[endDir] * TILE * 0.5) / TILE);
  const tz = Math.floor((wz + DZ[endDir] * TILE * 0.5) / TILE);
  return { x: tx, z: tz, h: s.h + p.dh, dir: endDir, slope: p.slopeOut, bank: p.bankOut };
}

export function statesEqual(a: TrackState, b: TrackState) {
  return a.x === b.x && a.z === b.z && Math.abs(a.h - b.h) < 0.01 && a.dir === b.dir && a.slope === b.slope && a.bank === b.bank;
}

/** All piece start states for a track */
export function trackStates(t: TrackData): TrackState[] {
  const out: TrackState[] = [t.start];
  let s = t.start;
  for (const pc of t.pieces) {
    s = nextState(s, PIECE.get(pc.type)!);
    out.push(s);
  }
  return out;
}

export function compatible(s: TrackState, p: PieceDef): boolean {
  return p.slopeIn === s.slope && p.bankIn === s.bank;
}

// ------------------------------------------------------------------ sampling

export interface TrackSample {
  p: THREE.Vector3;
  t: THREE.Vector3; // tangent
  up: THREE.Vector3; // track up (including bank)
  /** heartline rolls: riders' up rolled around the roll axis (keeps their heart on the axis) */
  heartUp?: THREE.Vector3;
  s: number; // arc length from track start
  piece: number;
  flag?: PieceFlag;
  chain: boolean;
}

const _o = { u: 0, v: 0, y: 0, roll: 0 };

/** Sample a single piece in world space at approximately `step` meters spacing. */
export function samplePiece(s: TrackState, p: PieceDef, step = 0.5): { p: THREE.Vector3; roll: number }[] {
  const f = s.dir;
  const r = (s.dir + 1) & 3;
  const e = stateEntryPoint(s);
  const n = Math.max(4, Math.ceil(p.length / step));
  const out: { p: THREE.Vector3; roll: number }[] = [];
  for (let i = 0; i <= n; i++) {
    p.curve(i / n, _o);
    out.push({
      p: new THREE.Vector3(e.x + DX[f] * _o.u + DX[r] * _o.v, e.y + _o.y, e.z + DZ[f] * _o.u + DZ[r] * _o.v),
      roll: _o.roll,
    });
  }
  return out;
}

/**
 * Sample the whole track into a dense polyline with orientation frames.
 * Up vectors are computed by parallel transport (handles loops) and then rolled by bank.
 */
export function sampleTrack(t: TrackData, step = 0.5): TrackSample[] {
  const samples: TrackSample[] = [];
  let st = t.start;
  let acc = 0;
  let prevUp = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < t.pieces.length; i++) {
    const pd = PIECE.get(t.pieces[i].type)!;
    const pts = samplePiece(st, pd, step);
    for (let k = i === 0 ? 0 : 1; k < pts.length; k++) {
      const P = pts[k].p;
      const prev = k > 0 ? pts[k - 1].p : P;
      const next = k < pts.length - 1 ? pts[k + 1].p : P;
      const T = next.clone().sub(prev);
      if (T.lengthSq() < 1e-8) T.set(DX[st.dir], 0, DZ[st.dir]);
      T.normalize();
      // parallel transport of up vector
      const up = prevUp.clone().sub(T.clone().multiplyScalar(prevUp.dot(T)));
      if (up.lengthSq() < 1e-6) up.set(0, 1, 0);
      up.normalize();
      prevUp = up.clone();
      // for non-inverting pieces (and heartline rolls, whose roll is explicit), re-align with
      // world up to avoid drift
      if (!pd.inversion || pd.heartline) {
        const wu = new THREE.Vector3(0, 1, 0).sub(T.clone().multiplyScalar(T.y)).normalize();
        if (wu.lengthSq() > 0.5) prevUp.copy(wu);
      }
      const finalUp = prevUp.clone();
      // positive roll tilts the riders' up toward the right (into a right-hand turn)
      if (pts[k].roll !== 0) finalUp.applyAxisAngle(T, pts[k].roll);
      if (samples.length) acc += P.distanceTo(samples[samples.length - 1].p);
      let heartUp: THREE.Vector3 | undefined;
      if (pd.heartline) heartUp = new THREE.Vector3(0, 1, 0).applyAxisAngle(new THREE.Vector3(DX[st.dir], 0, DZ[st.dir]), pts[k].roll);
      samples.push({ p: P.clone(), t: T, up: finalUp, heartUp, s: acc, piece: i, flag: pd.flag, chain: !!t.pieces[i].chain });
    }
    st = nextState(st, pd);
  }
  return samples;
}

/** Tiles covered by a piece, with vertical envelope [minY, maxY] in meters */
export function pieceEnvelope(s: TrackState, p: PieceDef): Map<number, [number, number, number, number]> {
  const pts = samplePiece(s, p, 0.6);
  const m = new Map<number, [number, number, number, number]>();
  for (const { p: P } of pts) {
    // shrink slightly so pieces touching tile edges don't claim neighbours
    for (const [ox, oz] of [[0, 0], [0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]) {
      const tx = Math.floor((P.x + ox) / TILE);
      const tz = Math.floor((P.z + oz) / TILE);
      const key = tz * 4096 + tx;
      const lo = P.y - (p.inversion ? 3.2 : 0.6);
      const hi = P.y + (p.inversion && !p.heartline ? 1 : 3.2);
      const e = m.get(key);
      if (!e) m.set(key, [lo, hi, tx, tz]);
      else {
        e[0] = Math.min(e[0], lo);
        e[1] = Math.max(e[1], hi);
      }
    }
  }
  return m;
}
