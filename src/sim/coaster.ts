/**
 * Coaster physics and ratings. The track is sampled into a dense polyline with frames; trains
 * are point masses spread over several cars (gravity is averaged across the cars) moving along
 * the arc length. Includes chain lifts, station drive, brakes, boosters, friction and drag.
 */
import * as THREE from 'three';
import { TrackData, sampleTrack, TrackSample, PIECE } from './track';
import type { CoasterStyle } from '../data/defs';
import { clamp } from '../util/math';

export const G = 9.81;
export const CAR_SPACING = 2.6;
export const CHAIN_SPEED = 3.2;
export const STATION_SPEED = 2.4;
export const BRAKE_SPEED = 4;
export const BOOST_SPEED = 19;

export interface CoasterPath {
  samples: TrackSample[];
  length: number;
  /** riders' position derivatives along the track (first and second, per meter of track) */
  riderD: THREE.Vector3[];
  riderDD: THREE.Vector3[];
  /** arc length where station ends (train stops with lead car here) */
  stationEnd: number;
  stationStart: number;
}

/** height of the riders' heart above the rail (m) */
const RIDER_HEART = 1.1;

export function buildPath(track: TrackData): CoasterPath | null {
  if (!track.pieces.length) return null;
  const samples = sampleTrack(track, 0.5);
  if (samples.length < 4) return null;
  const length = samples[samples.length - 1].s;
  // G-forces are felt at the riders' heart, about a meter above the rail: rolls that twist
  // the rail around the riders barely move them
  const n = samples.length;
  const q = samples.map((s) => s.p.clone().addScaledVector(s.heartUp ?? s.up, RIDER_HEART));
  const riderD: THREE.Vector3[] = [];
  const dd: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    const h1 = Math.max(1e-3, samples[i].s - samples[a].s);
    const h2 = Math.max(1e-3, samples[b].s - samples[i].s);
    riderD.push(q[b].clone().sub(q[a]).divideScalar(h1 + h2));
    if (a === i || b === i) dd.push(new THREE.Vector3());
    else dd.push(q[b].clone().sub(q[i]).divideScalar(h2).sub(q[i].clone().sub(q[a]).divideScalar(h1)).multiplyScalar(2 / (h1 + h2)));
  }
  // light smoothing (1.5 m window) to keep sampling noise out of the ratings
  const riderDD = dd.map((v, i) => v.clone().add(dd[Math.max(0, i - 1)]).add(dd[Math.min(n - 1, i + 1)]).divideScalar(3));
  // station: contiguous station pieces starting at piece 0
  let stEnd = 0;
  let stStart = 0;
  let found = false;
  for (const s of samples) {
    if (s.flag === 'station') {
      if (!found) {
        stStart = s.s;
        found = true;
      }
      stEnd = s.s;
    } else if (found) break;
  }
  return { samples, length, riderD, riderDD, stationEnd: stEnd, stationStart: stStart };
}

/** Index of sample at or before arc length s (path is closed so s wraps) */
export function sampleIndex(path: CoasterPath, s: number): number {
  const L = path.length;
  s = ((s % L) + L) % L;
  // samples are ~uniform; estimate then refine
  const arr = path.samples;
  let i = Math.min(arr.length - 2, Math.floor((s / L) * (arr.length - 1)));
  while (i > 0 && arr[i].s > s) i--;
  while (i < arr.length - 2 && arr[i + 1].s <= s) i++;
  return i;
}

const _p = new THREE.Vector3();
const _t = new THREE.Vector3();
const _u = new THREE.Vector3();

/** Interpolated frame at arc length s */
export function frameAt(path: CoasterPath, s: number, pos: THREE.Vector3, tan: THREE.Vector3, up: THREE.Vector3) {
  const L = path.length;
  s = ((s % L) + L) % L;
  const i = sampleIndex(path, s);
  const a = path.samples[i];
  const b = path.samples[i + 1];
  const f = clamp((s - a.s) / Math.max(1e-4, b.s - a.s), 0, 1);
  pos.lerpVectors(a.p, b.p, f);
  tan.lerpVectors(a.t, b.t, f).normalize();
  up.lerpVectors(a.up, b.up, f).normalize();
  return i;
}

export interface TrainState {
  s: number; // lead car arc length
  v: number;
  cars: number;
  /** 'station' waiting, 'running', 'returning' (in station braking) */
  mode: 'station' | 'running';
  wait: number;
}

/** One physics step for a train. Returns sample index of lead car. */
/** a water ride boat moving faster than this (m/s) at the bottom of a drop makes a splash */
export const SPLASH_SPEED = 7;
/** quadratic drag coefficient of a boat ploughing through the channel (1/m) */
const WATER_DRAG = 0.11;

/** distance (m) a train keeps behind the one ahead when held by the block system */
export const SAFE_GAP = 3;

export function stepTrain(path: CoasterPath, style: CoasterStyle, tr: TrainState, dt: number, aheadGap = Infinity): void {
  const n = tr.cars;
  // average gravity over cars
  let gsum = 0;
  let onChain = false;
  let onStation = false;
  let onBrake = false;
  let onBoost = false;
  for (let c = 0; c < n; c++) {
    const i = sampleIndex(path, tr.s - c * CAR_SPACING);
    const smp = path.samples[i];
    gsum += smp.t.y;
    if (smp.chain) onChain = true;
    if (smp.flag === 'station') onStation = true;
    if (smp.flag === 'brakes' || smp.flag === 'blockbrake') onBrake = true;
    if (smp.flag === 'booster') onBoost = true;
  }
  const slope = gsum / n;
  let a = -G * slope;
  const v = tr.v;
  a -= Math.sign(v) * (style.friction * G + 0.0004 * v * v);
  tr.v += a * dt;
  if (onChain && tr.v < CHAIN_SPEED) tr.v = Math.min(CHAIN_SPEED, tr.v + 6 * dt);
  if (onBoost && tr.v < BOOST_SPEED) tr.v = Math.min(BOOST_SPEED, tr.v + 9 * dt);
  if (onBrake && tr.v > BRAKE_SPEED) tr.v = Math.max(BRAKE_SPEED, tr.v - 7 * dt);
  if (style.water && !onChain && !onStation && slope > -0.1) {
    // water drag: a boat hitting the run-out after a drop sheds most of its speed in a
    // few boat lengths (that's the splash)
    tr.v -= WATER_DRAG * tr.v * Math.abs(tr.v) * dt;
  }
  if (style.flow && !onChain && !onStation && slope < 0.05 && tr.v < style.flow) {
    // water current carries boats along level and falling channel
    tr.v = Math.min(style.flow, tr.v + 1.6 * dt);
  }
  if (onStation) {
    // station drive tyres: hold station speed
    if (tr.v > STATION_SPEED) tr.v = Math.max(STATION_SPEED, tr.v - 8 * dt);
    else if (tr.v < STATION_SPEED) tr.v = Math.min(STATION_SPEED, tr.v + 4 * dt);
  }
  if (aheadGap < 30) {
    // block safety: brake to a stop behind the train ahead and hold there (no rollback)
    const vmax = Math.max(0, (aheadGap - SAFE_GAP) * 0.7);
    if (tr.v > vmax) tr.v = Math.max(vmax, tr.v - 9 * dt);
    if (aheadGap < SAFE_GAP + 1 && tr.v < 0.05) tr.v = 0;
  }
  tr.s += tr.v * dt;
}

export interface TestResult {
  ok: boolean;
  reason?: string;
  maxSpeed: number;
  avgSpeed: number;
  rideTime: number;
  length: number;
  maxPosG: number;
  maxNegG: number;
  maxLatG: number;
  airtime: number;
  drops: number;
  highestDrop: number;
  inversions: number;
  /** water rides: drops that end in a splash (boat still fast at the bottom) */
  splashes?: number;
  maxHeight: number;
  excitement: number;
  intensity: number;
  nausea: number;
  graph: { t: number; v: number; h: number; vg: number; lg: number }[];
  stalledAt?: THREE.Vector3;
}

/** Measure G-forces for a rider at arc length s moving at v with tangential accel at */
export function gForces(path: CoasterPath, s: number, v: number, at: number): { vg: number; lg: number } {
  const i = sampleIndex(path, s);
  const smp = path.samples[i];
  // acceleration of the rider in the world
  const acc = _p.copy(path.riderDD[i]).multiplyScalar(v * v).addScaledVector(path.riderD[i], at);
  // specific force = acc - gravity
  acc.y += G;
  const up = smp.heartUp ?? smp.up;
  const side = _u.crossVectors(smp.t, up).normalize();
  return { vg: acc.dot(up) / G, lg: Math.abs(acc.dot(side)) / G };
}

export function testRun(track: TrackData, style: CoasterStyle, cars: number, groundAt: (x: number, z: number) => number, sceneryBonus = 0): TestResult {
  const res: TestResult = {
    ok: false,
    maxSpeed: 0,
    avgSpeed: 0,
    rideTime: 0,
    length: 0,
    maxPosG: 1,
    maxNegG: 1,
    maxLatG: 0,
    airtime: 0,
    drops: 0,
    highestDrop: 0,
    inversions: 0,
    maxHeight: 0,
    excitement: 0,
    intensity: 0,
    nausea: 0,
    graph: [],
    splashes: 0,
  };
  if (!track.complete) {
    res.reason = 'The circuit is not complete.';
    return res;
  }
  const path = buildPath(track);
  if (!path) {
    res.reason = 'Track too short.';
    return res;
  }
  res.length = path.length;
  for (const pc of track.pieces) if (PIECE.get(pc.type)?.inversion) res.inversions++;
  const tr: TrainState = { s: path.stationEnd - 0.5, v: 0, cars, mode: 'running', wait: 0 };
  const dt = 1 / 60;
  let t = 0;
  let travelled = 0;
  let lastV = 0;
  let dropTop = -1;
  let inDrop = false;
  let stillT = 0;
  let graphT = 0;
  const startS = tr.s;
  const maxT = 600;
  while (t < maxT) {
    const prevS = tr.s;
    stepTrain(path, style, tr, dt);
    t += dt;
    travelled += Math.abs(tr.s - prevS);
    const at = (tr.v - lastV) / dt;
    lastV = tr.v;
    // measure at middle car
    const mid = tr.s - (cars * CAR_SPACING) / 2;
    const { vg, lg } = gForces(path, mid, tr.v, at);
    const i = sampleIndex(path, tr.s);
    const smp = path.samples[i];
    const h = smp.p.y;
    const ground = groundAt(smp.p.x, smp.p.z);
    res.maxHeight = Math.max(res.maxHeight, h - ground);
    res.maxSpeed = Math.max(res.maxSpeed, tr.v);
    if (vg > res.maxPosG) res.maxPosG = vg;
    if (vg < res.maxNegG) res.maxNegG = vg;
    if (lg > res.maxLatG) res.maxLatG = lg;
    if (vg < 0.25) res.airtime += dt;
    // drops: descending runs
    if (smp.t.y < -0.15) {
      if (!inDrop) {
        inDrop = true;
        dropTop = h;
      }
    } else if (inDrop && smp.t.y > -0.05) {
      inDrop = false;
      const dh = dropTop - h;
      if (dh > 2) {
        res.drops++;
        res.highestDrop = Math.max(res.highestDrop, dh);
        if (style.water && tr.v > SPLASH_SPEED) res.splashes!++;
      }
    }
    graphT += dt;
    if (graphT >= 0.25) {
      graphT = 0;
      res.graph.push({ t, v: tr.v, h: h - ground, vg, lg });
    }
    if (Math.abs(tr.v) < 0.05) stillT += dt;
    else stillT = 0;
    if (stillT > 4) {
      res.reason = 'The train stalled: it could not make it up a hill. Add a chain lift or lower the hill.';
      res.stalledAt = smp.p.clone();
      return res;
    }
    if (tr.s - startS >= path.length) break;
    if (tr.s < startS - 40) {
      res.reason = 'The train rolled back into the station. Add a chain lift.';
      res.stalledAt = smp.p.clone();
      return res;
    }
  }
  if (t >= maxT) {
    res.reason = 'The ride took too long to complete.';
    return res;
  }
  res.ok = true;
  res.rideTime = t;
  res.avgSpeed = travelled / t;
  if (res.maxPosG > 6.5) res.reason = 'Warning: vertical G-forces are dangerously high.';
  else if (res.maxLatG > 2.8) res.reason = 'Warning: lateral G-forces are dangerously high.';
  computeRatings(res, sceneryBonus);
  return res;
}

export function computeRatings(r: TestResult, sceneryBonus: number) {
  const speedKmh = r.maxSpeed * 3.6;
  let exc =
    1.2 +
    Math.min(speedKmh, 110) * 0.022 +
    Math.min(r.drops, 8) * 0.22 +
    Math.min(r.highestDrop, 50) * 0.035 +
    r.inversions * 0.55 +
    Math.min(r.splashes ?? 0, 4) * 0.5 +
    Math.min(r.airtime, 6) * 0.35 +
    Math.min(r.length / 450, 1) * 1.1 +
    Math.min(r.maxLatG, 1.6) * 0.55 +
    Math.min(r.rideTime / 90, 1) * 0.5 +
    sceneryBonus;
  let inten =
    0.6 +
    Math.max(0, r.maxPosG - 1) * 1.05 +
    Math.max(0, -r.maxNegG + 0.2) * 1.3 +
    r.maxLatG * 1.25 +
    Math.min(speedKmh, 130) * 0.025 +
    r.inversions * 0.35;
  let naus = 0.4 + r.maxLatG * 1.1 + r.inversions * 0.5 + Math.max(0, -r.maxNegG) * 0.6 + Math.max(0, r.maxPosG - 3) * 0.4;
  if (r.rideTime < 25) exc *= 0.7;
  if (inten > 8) exc -= (inten - 8) * 0.8;
  if (r.maxPosG > 5.5 || r.maxLatG > 2.4) exc *= 0.8;
  r.excitement = Math.round(clamp(exc, 0, 12) * 100) / 100;
  r.intensity = Math.round(clamp(inten, 0, 15) * 100) / 100;
  r.nausea = Math.round(clamp(naus, 0, 12) * 100) / 100;
}
