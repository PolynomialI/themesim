/**
 * Placed objects: scenery, trees, shops and rides.
 */
import { DX, DZ } from '../util/math';
import { AnyDef, def, ITEMS, RideDef, ShopDef } from '../data/defs';
import type { TrackData } from './track';

export type EntityKind = 'scenery' | 'tree' | 'shop' | 'ride';

export interface EntityBase {
  id: number;
  kind: EntityKind;
  defId: string;
  x: number; // anchor tile (min corner of footprint)
  z: number;
  rot: number; // 0..3
  baseH: number; // ground level (meters)
  builtAt: number; // game time
  /** total money spent building (for refunds / park value) */
  value: number;
}

export interface SceneryEntity extends EntityBase {
  kind: 'scenery';
  ox: number; // sub-tile offset (meters) for quarter items
  oz: number;
  variant: number;
}

export interface TreeEntity extends EntityBase {
  kind: 'tree';
  species: string;
  variant: number;
  ox: number;
  oz: number;
  yaw: number;
  scale: number;
  tint: number;
}

export interface ShopStats {
  sold: Record<string, number>;
  income: number;
  stockCost: number;
  customers: number;
  monthIncome: number;
  monthProfit: number;
}

export interface ShopEntity extends EntityBase {
  kind: 'shop';
  name: string;
  prices: Record<string, number>;
  open: boolean;
  serving: number[]; // guest ids being served
  stats: ShopStats;
  color: number;
  /** purchased shop upgrade ids */
  upgrades?: string[];
}

export type RideStatus = 'closed' | 'open' | 'testing' | 'broken';

export interface RideRatings {
  excitement: number;
  intensity: number;
  nausea: number;
  measured: boolean;
}

export interface RideStats {
  totalRiders: number;
  income: number;
  monthIncome: number;
  monthRiders: number;
  runningCostTotal: number;
  downtime: number; // seconds broken
  breakdowns: number;
  crashes: number;
  ridersLastHour: number[];
  satisfaction: number; // 0..100 average rider happiness after ride
  satCount: number;
  /** tracked rides: measured values */
  maxSpeed?: number;
  avgSpeed?: number;
  length?: number;
  rideTime?: number;
  maxPosG?: number;
  maxNegG?: number;
  maxLatG?: number;
  airtime?: number;
  drops?: number;
  highestDrop?: number;
  inversions?: number;
  splashes?: number;
  maxHeight?: number;
  graph?: { t: number; v: number; h: number; vg: number; lg: number }[];
}

export interface Portal {
  x: number;
  z: number;
  dir: number; // direction from portal tile toward the path it connects to
}

export interface RideEntity extends EntityBase {
  kind: 'ride';
  rideType: 'flat' | 'tracked';
  name: string;
  status: RideStatus;
  price: number;
  entrance: Portal | null;
  exit: Portal | null;
  queue: number[]; // guest ids in queue (front first)
  riders: number[]; // guest ids currently riding / boarding
  ratings: RideRatings;
  stats: RideStats;
  reliability: number; // 0..1 current
  inspectEvery: number; // minutes of game time (0 = never)
  lastInspect: number;
  brokenSince: number;
  mechanicAssigned: number;
  colors: { a: number; b: number; c: number };
  minWait: number; // seconds to wait for more riders
  /** operating state machine */
  phase: 'idle' | 'loading' | 'running' | 'unloading';
  phaseT: number;
  cycleT: number; // animation clock for current run
  /** tracked ride data */
  track?: TrackData;
  styleId?: string;
  trains?: number;
  carsPerTrain?: number;
  themeBonus: number;
  /** ride is new this month (hype) */
  hype: number;
  /** purchased ride upgrade ids */
  upgrades?: string[];
  /** paused by the operator because of a thunderstorm */
  weatherHold?: boolean;
}

export const hasUpgrade = (e: { upgrades?: string[] }, id: string) => !!e.upgrades?.includes(id);

/** Open and running: guests can queue for it */
export const rideAvailable = (r: RideEntity) => r.status === 'open' && !r.weatherHold;

/** Rating changes from purchased upgrades */
export function upgradeRatingBonus(r: RideEntity): { excitement: number; nausea: number } {
  return { excitement: hasUpgrade(r, 'lights') ? 0.35 : 0, nausea: hasUpgrade(r, 'comfort') ? 0.8 : 1 };
}

export type Entity = SceneryEntity | TreeEntity | ShopEntity | RideEntity;

// ------------------------------------------------------------------ footprint helpers

export function footprintSize(d: { w: number; d: number }, rot: number): [number, number] {
  return rot & 1 ? [d.d, d.w] : [d.w, d.d];
}

/** Map a local tile coordinate (in rot-0 footprint space) to world tile coordinates */
export function localToWorld(dd: { w: number; d: number }, x: number, z: number, rot: number, lx: number, lz: number): [number, number] {
  const cx = (dd.w - 1) / 2;
  const cz = (dd.d - 1) / 2;
  let ox = lx - cx;
  let oz = lz - cz;
  for (let i = 0; i < (rot & 3); i++) {
    const t = ox;
    ox = -oz;
    oz = t;
  }
  const [W, D] = footprintSize(dd, rot);
  return [Math.round(x + (W - 1) / 2 + ox), Math.round(z + (D - 1) / 2 + oz)];
}

/** Rotate a direction by rot steps */
export const rotDir = (d: number, rot: number) => (d + rot) & 3;

export function entityTiles(e: { x: number; z: number; rot: number; defId: string }): [number, number][] {
  const dd = def(e.defId);
  const [W, D] = footprintSize(dd, e.rot);
  const out: [number, number][] = [];
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) out.push([e.x + i, e.z + j]);
  return out;
}

/** World-space center of an entity's footprint */
export function entityCenter(e: { x: number; z: number; rot: number; defId: string }, tile: number): [number, number] {
  const dd = def(e.defId);
  const [W, D] = footprintSize(dd, e.rot);
  return [(e.x + W / 2) * tile, (e.z + D / 2) * tile];
}

/** The path tile a guest stands on to use a shop (in front of its counter) */
export function shopFront(e: ShopEntity): [number, number] {
  const dd = def(e.defId);
  if (dd.w === 1 && dd.d === 1) {
    const dir = rotDir(1, e.rot);
    return [e.x + DX[dir], e.z + DZ[dir]];
  }
  const [fx, fz] = localToWorld(dd, e.x, e.z, e.rot, Math.floor((dd.w - 1) / 2), dd.d);
  return [fx, fz];
}

export function defaultRideRatings(d: RideDef): RideRatings {
  return { excitement: d.excitement, intensity: d.intensity, nausea: d.nausea, measured: d.rideType === 'flat' };
}

export function newRideStats(): RideStats {
  return {
    totalRiders: 0,
    income: 0,
    monthIncome: 0,
    monthRiders: 0,
    runningCostTotal: 0,
    downtime: 0,
    breakdowns: 0,
    crashes: 0,
    ridersLastHour: [],
    satisfaction: 70,
    satCount: 0,
  };
}

export function defaultShopPrices(d: ShopDef): Record<string, number> {
  const p: Record<string, number> = {};
  for (const it of d.items) p[it] = ITEMS[it].price;
  return p;
}

export function isRideDef(d: AnyDef): d is RideDef {
  return d.kind === 'ride';
}
export function isShopDef(d: AnyDef): d is ShopDef {
  return d.kind === 'shop';
}
