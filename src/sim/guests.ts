/**
 * Guest simulation: needs, preferences, decisions, movement on the path network, queueing,
 * shopping, eating, litter, nausea, vandalism and leaving.
 */
import type { Park } from './park';
import { TILE, Addon, Own } from './world';
import { UNREACHABLE } from './nav';
import { DX, DZ, clamp, lerp } from '../util/math';
import { ITEMS, def, ShopDef, RideDef, COASTER } from '../data/defs';
import { RideEntity, ShopEntity, shopFront, hasUpgrade, rideAvailable } from './entities';

export type GuestState =
  | 'arriving'
  | 'walking'
  | 'queuing'
  | 'riding'
  | 'shopping'
  | 'sitting'
  | 'leaving'
  | 'gone'
  | 'sick'
  | 'watching';

export type TargetKind = 'ride' | 'shop' | 'food' | 'drink' | 'toilet' | 'firstaid' | 'atm' | 'bench' | 'gate' | 'road' | 'merch';

export type ThoughtKind =
  | 'ride_fun' | 'ride_great' | 'ride_boring' | 'ride_scary' | 'ride_sick' | 'ride_expensive' | 'ride_queue' | 'ride_broken'
  | 'hungry' | 'thirsty' | 'toilet' | 'tired' | 'sick' | 'lost' | 'litter' | 'vomit' | 'crowded' | 'rain' | 'beautiful'
  | 'expensive_item' | 'great_value' | 'cant_find' | 'no_money' | 'park_expensive' | 'park_great' | 'want_go_home'
  | 'yum' | 'refreshing' | 'entertainer' | 'night' | 'vandal' | 'clean' | 'ride_storm' | 'fireworks' | 'ride_splash' | 'ride_cold';

export interface Thought {
  k: ThoughtKind;
  ref: number;
  t: number;
}

export const FIRST_NAMES = ['Ava', 'Liam', 'Mia', 'Noah', 'Zoe', 'Ethan', 'Isla', 'Leo', 'Ruby', 'Omar', 'Nina', 'Kai', 'Ella', 'Max', 'Lily', 'Sam', 'Aria', 'Finn', 'Maya', 'Jack', 'Chloe', 'Ravi', 'Sofia', 'Ben', 'Hana', 'Theo', 'Lucy', 'Diego', 'Ivy', 'Owen', 'Nora', 'Eli', 'Grace', 'Luca', 'Ada', 'Jonah', 'Emi', 'Felix', 'Rosa', 'Milo', 'Tara', 'Yusuf', 'Wren', 'Arlo', 'Lena', 'Hugo', 'Priya', 'Cole', 'Iris', 'Mateo'];
const LAST = 'ABCDEFGHIJKLMNOPRSTVWY';

export const SHIRT_COLORS = [0xe74c3c, 0x3498db, 0x2ecc71, 0xf1c40f, 0x9b59b6, 0xe67e22, 0x1abc9c, 0xecf0f1, 0x34495e, 0xff7eb6, 0x6c5ce7, 0x00b894, 0xfd79a8, 0xd63031, 0x0984e3, 0xfdcb6e];
export const PANTS_COLORS = [0x2d3436, 0x34495e, 0x2c3e75, 0x6d4c41, 0x7f8c8d, 0x1e3799, 0xb2bec3, 0x40407a, 0x5d4037];
export const SKIN_COLORS = [0xf5d0b5, 0xe8b893, 0xd49a6a, 0xb07850, 0x8d5a3b, 0x6b4128, 0xfde0c8];
export const HAIR_COLORS = [0x2b1b12, 0x4a2f1c, 0x7a4b28, 0xc8a165, 0xe8cf8a, 0x1a1a1a, 0x8a3c22, 0x9a9a9a];
export const BALLOON_COLORS = [0xe74c3c, 0x3498db, 0x2ecc71, 0xf1c40f, 0x9b59b6, 0xff7eb6, 0xe67e22];

export interface Guest {
  id: number;
  name: string;
  state: GuestState;
  stateT: number;
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  pz: number;
  heading: number;
  moving: boolean;
  tile: number;
  prevTile: number;
  next: number;
  /** destination point (meters) */
  dx: number;
  dz: number;
  lane: number;
  speed: number;
  target: TargetKind | null;
  targetId: number;
  targetTries: number;
  inPark: boolean;
  money: number;
  spent: number;
  happiness: number;
  hunger: number;
  thirst: number;
  bladder: number;
  energy: number;
  nausea: number;
  intensityMax: number;
  intensityMin: number;
  nauseaTol: number;
  thoughts: Thought[];
  ridden: Record<number, number>;
  lastRide: number;
  queueRide: number;
  queueT: number;
  shopId: number;
  holding: string | null;
  holdT: number;
  balloon: number; // color or -1
  hat: number;
  umbrella: number;
  hasMap: boolean;
  plush: number;
  colors: [number, number, number, number]; // shirt, pants, skin, hair (indices)
  height: number;
  child: boolean;
  visitT: number;
  visitLen: number;
  lostT: number;
  thinkT: number;
  benchTile: number;
  sickT: number;
  happyBoost: number;
  /** last fun from rides (for happiness target) */
  funMemory: number;
}

const _tmp = { x: 0, z: 0 };

export class GuestSystem {
  list: Guest[] = [];
  map = new Map<number, Guest>();
  nextId = 1;
  spawnAcc = 0;
  /** desired arrival rate multiplier from marketing etc */
  arrivalBoost = 1;
  /** word of mouth after a fireworks show (0..0.3) */
  buzz = 0;
  benchUse = new Map<number, number>();
  thoughtLog: Thought[] = [];
  private tickIdx = 0;
  maxGuests = 3500;
  /** probability multipliers from staff presence (filled by staff system) */
  securityCover: (tile: number) => boolean = () => false;
  entertainerNear: (x: number, z: number) => boolean = () => false;
  onRideExit?: (g: Guest, r: RideEntity) => void;

  constructor(private park: Park) {}

  get count() {
    let n = 0;
    for (const g of this.list) if (g.inPark) n++;
    return n;
  }

  // ------------------------------------------------------------------ spawning
  spawn(): Guest {
    const p = this.park;
    const rng = p.rng;
    const w = p.world;
    // appear on the approach road a short walk from the gate
    const gx = p.gateTile % w.size;
    const gz = Math.floor(p.gateTile / w.size);
    let tile = p.roadEnd;
    for (let k = 7; k >= 2; k--) {
      const tz = gz + k;
      if (tz < w.size && w.pathType[w.idx(gx, tz)]) {
        tile = w.idx(gx, tz);
        break;
      }
    }
    const x = (tile % w.size + 0.5) * TILE + rng.range(-1, 1);
    const z = (Math.floor(tile / w.size) + 0.5) * TILE + rng.range(-1, 1);
    const child = rng.chance(0.22);
    const g: Guest = {
      id: this.nextId++,
      name: `${rng.pick(FIRST_NAMES)} ${LAST[rng.int(0, LAST.length)]}.`,
      state: 'arriving',
      stateT: 0,
      x,
      y: w.pathCenterH(tile % w.size, Math.floor(tile / w.size)),
      z,
      px: x,
      py: 0,
      pz: z,
      heading: Math.PI,
      moving: true,
      tile,
      prevTile: -1,
      next: -1,
      dx: x,
      dz: z,
      lane: rng.range(-1.2, 1.2),
      speed: rng.range(1.05, 1.45) * (child ? 0.95 : 1),
      target: 'gate',
      targetId: 0,
      targetTries: 0,
      inPark: false,
      money: Math.round(rng.range(35, 140)),
      spent: 0,
      happiness: rng.range(60, 85),
      hunger: rng.range(5, 45),
      thirst: rng.range(5, 45),
      bladder: rng.range(0, 35),
      energy: rng.range(75, 100),
      nausea: 0,
      intensityMax: child ? rng.range(2.5, 5.5) : rng.range(3.5, 9.5),
      intensityMin: child ? 0 : rng.range(0, 3.5),
      nauseaTol: rng.range(1.5, 7),
      thoughts: [],
      ridden: {},
      lastRide: 0,
      queueRide: 0,
      queueT: 0,
      shopId: 0,
      holding: null,
      holdT: 0,
      balloon: -1,
      hat: -1,
      umbrella: -1,
      hasMap: false,
      plush: -1,
      colors: [rng.int(0, SHIRT_COLORS.length), rng.int(0, PANTS_COLORS.length), rng.int(0, SKIN_COLORS.length), rng.int(0, HAIR_COLORS.length)],
      height: child ? rng.range(0.62, 0.78) : rng.range(0.92, 1.08),
      child,
      visitT: 0,
      visitLen: rng.range(420, 900),
      lostT: 0,
      thinkT: rng.range(0, 3),
      benchTile: -1,
      sickT: 0,
      happyBoost: 0,
      funMemory: 0,
    };
    g.py = g.y;
    this.list.push(g);
    this.map.set(g.id, g);
    return g;
  }

  /** Target number of guests the park can attract right now */
  attraction(): number {
    const p = this.park;
    let cap = 0;
    let rides = 0;
    for (const r of p.rides) {
      if (!rideAvailable(r)) continue;
      rides++;
      const rd = def(r.defId) as RideDef;
      cap += (r.ratings.excitement * 10 + rd.capacity * 0.8) * (r.rideType === 'tracked' ? 1.8 : 1);
    }
    for (const s of p.shops) if (s.open) cap += 6;
    const rating = (p as any).rating?.value ?? 500;
    const ratingF = 0.35 + rating / 1000;
    const base = rides === 0 ? 8 : 25;
    return (base + cap) * ratingF * this.arrivalBoost * (1 + this.buzz);
  }

  private spawnUpdate(dt: number) {
    const p = this.park;
    if (!p.open) return;
    const hour = p.clock.hour;
    // opening hours curve: busiest late morning / afternoon
    let tod = 0;
    if (hour >= 7 && hour < 21) tod = hour < 10 ? (hour - 7) / 3 : hour > 17 ? (21 - hour) / 4 : 1;
    const weather = (p as any).weather;
    const wf = weather ? weather.arrivalFactor() : 1;
    const target = this.attraction();
    let n = 0;
    for (const g of this.list) if (g.inPark || g.state === 'arriving') n++;
    if (n >= this.maxGuests) return;
    const gap = Math.max(0, target - n) / Math.max(20, target);
    // fee deterrent
    const value = p.parkValue();
    const fair = 4 + Math.sqrt(value) * 0.05;
    const feeF = p.entranceFee <= fair ? 1 : Math.max(0.15, 1 - (p.entranceFee - fair) / (fair * 1.5));
    const rate = (0.06 + gap * 0.9) * tod * wf * feeF; // guests per second
    this.spawnAcc += rate * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      this.spawn();
    }
  }

  // ------------------------------------------------------------------ helpers
  think(g: Guest, k: ThoughtKind, ref = 0) {
    const t = this.park.clock.t;
    const last = g.thoughts[0];
    if (last && last.k === k && last.ref === ref && t - last.t < 60) return;
    const th = { k, ref, t };
    g.thoughts.unshift(th);
    if (g.thoughts.length > 8) g.thoughts.pop();
    this.thoughtLog.push(th);
    if (this.thoughtLog.length > 4000) this.thoughtLog.splice(0, 1000);
  }

  tileCenter(i: number, out = _tmp) {
    const S = this.park.world.size;
    out.x = (i % S + 0.5) * TILE;
    out.z = (Math.floor(i / S) + 0.5) * TILE;
    return out;
  }

  surfaceY(x: number, z: number, tile: number): number {
    const w = this.park.world;
    const S = w.size;
    const tx = tile % S;
    const tz = Math.floor(tile / S);
    if (!w.pathType[tile]) return w.heightAt(x, z);
    const lx = clamp(x / TILE - tx, 0, 1);
    const lz = clamp(z / TILE - tz, 0, 1);
    return w.pathHeightLocal(tx, tz, lx, lz) + 0.08;
  }

  /** set the next tile to walk to and compute the destination point with lane offset */
  private goTo(g: Guest, next: number) {
    const S = this.park.world.size;
    const c = this.tileCenter(next);
    const dxT = (next % S) - (g.tile % S);
    const dzT = Math.floor(next / S) - Math.floor(g.tile / S);
    // perpendicular lane offset (right side of travel)
    const px = -dzT;
    const pz = dxT;
    g.next = next;
    g.dx = c.x + px * g.lane + (Math.random() - 0.5) * 0.4;
    g.dz = c.z + pz * g.lane + (Math.random() - 0.5) * 0.4;
  }

  // ------------------------------------------------------------------ fields
  private fieldFor(g: Guest): Uint16Array | null {
    const p = this.park;
    const nav = p.nav;
    switch (g.target) {
      case 'gate':
        return nav.field('gate', [p.gateTile]);
      case 'road':
        return nav.field('road', [p.roadEnd]);
      case 'ride': {
        const q = nav.queues.get(g.targetId);
        if (!q || q.joinTile < 0) return null;
        return nav.field('ride:' + g.targetId, [q.joinTile]);
      }
      case 'shop': {
        const s = p.entities.get(g.targetId) as ShopEntity | undefined;
        if (!s) return null;
        const [fx, fz] = shopFront(s);
        if (!p.world.inBounds(fx, fz)) return null;
        return nav.field('shop:' + s.id, [p.world.idx(fx, fz)]);
      }
      case 'bench': {
        const seeds: number[] = [];
        const w = p.world;
        for (let i = 0; i < w.addon.length; i++) if (w.addon[i] === Addon.Bench && !w.addonBroken[i]) seeds.push(i);
        return seeds.length ? nav.field('benches', seeds) : null;
      }
      default:
        return null;
    }
  }

  /** Choose a shop selling a kind of item / facility, nearest by field */
  private pickShop(g: Guest, want: (s: ShopEntity, d: ShopDef) => boolean): ShopEntity | null {
    const p = this.park;
    let best: ShopEntity | null = null;
    let bestScore = Infinity;
    for (const s of p.shops) {
      if (!s.open) continue;
      const d = def(s.defId) as ShopDef;
      if (!want(s, d)) continue;
      const [fx, fz] = shopFront(s);
      if (!p.world.inBounds(fx, fz)) continue;
      const f = p.nav.field('shop:' + s.id, [p.world.idx(fx, fz)]);
      const dist = f[g.tile];
      if (dist === UNREACHABLE) continue;
      const score = dist * (hasUpgrade(s, 'neon') ? 0.66 : 1) + s.serving.length * 3 + Math.random() * 4;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  private rideScore(g: Guest, r: RideEntity): number {
    const p = this.park;
    if (!rideAvailable(r) || !r.entrance) return -Infinity;
    const q = p.nav.queues.get(r.id);
    if (!q || q.joinTile < 0) return -Infinity;
    const f = p.nav.field('ride:' + r.id, [q.joinTile]);
    const dist = f[g.tile];
    if (dist === UNREACHABLE) return -Infinity;
    const rt = r.ratings;
    if (rt.intensity > g.intensityMax + 0.6) return -Infinity;
    if (rt.nausea > g.nauseaTol + 1 || (g.nausea > 30 && rt.nausea > 2)) return -Infinity;
    const rd = def(r.defId) as RideDef;
    const cap = Math.max(4, rd.capacity * (r.trains ?? 1));
    const waitMin = (r.queue.length / cap) * (rd.cycle + 20) / 60;
    const ridden = g.ridden[r.id] ?? 0;
    let score = rt.excitement * 2 - dist * 0.12 - waitMin * 1.5 - ridden * 3.5 + Math.random() * 3 + r.hype;
    if (rt.intensity < g.intensityMin) score -= 3;
    if (r.id === g.lastRide) score -= 8;
    // water rides draw crowds in the heat and empty out in the cold
    if (r.rideType === 'tracked' && COASTER.get(r.styleId ?? '')?.water) score += clamp(((p as any).weather?.temperature ?? 20) - 18, -10, 14) * 0.2;
    return score;
  }

  /** value a guest puts on a ride (max price they'll pay) */
  rideValue(g: Guest, r: RideEntity): number {
    const p = this.park;
    let v = 0.6 + r.ratings.excitement * 0.75;
    if (!p.payPerRide && p.entranceFee > 0) v *= 0.75;
    return v;
  }

  // ------------------------------------------------------------------ decisions
  private decide(g: Guest) {
    const p = this.park;
    const hour = p.clock.hour;
    // leaving?
    const late = hour >= 21.5 || hour < 6;
    if (
      g.visitT > g.visitLen ||
      g.energy < 10 ||
      (g.happiness < 22 && Math.random() < 0.4) ||
      (g.money < 1.5 && !this.hasAtm()) ||
      (late && Math.random() < 0.15) ||
      (g.nausea > 85 && Math.random() < 0.3)
    ) {
      if (g.energy < 10) this.think(g, 'tired');
      else if (g.money < 1.5) this.think(g, 'no_money');
      else if (late) this.think(g, 'night');
      else this.think(g, 'want_go_home');
      g.state = 'leaving';
      g.target = 'gate';
      return;
    }
    // urgent needs
    if (g.bladder > 72) {
      const s = this.pickShop(g, (_s, d) => d.facility === 'toilet');
      if (s) return this.setTarget(g, 'shop', s.id);
      this.think(g, 'toilet');
    }
    if (g.nausea > 60) {
      const s = this.pickShop(g, (_s, d) => d.facility === 'firstaid');
      if (s) return this.setTarget(g, 'shop', s.id);
    }
    if (g.money < 6 && this.hasAtm() && Math.random() < 0.6) {
      const s = this.pickShop(g, (_s, d) => d.facility === 'atm');
      if (s) return this.setTarget(g, 'shop', s.id);
    }
    if (g.thirst > 55 && !g.holding && g.money > 2) {
      const s = this.pickShop(g, (sh, d) => d.items.some((it) => ITEMS[it].kind === 'drink' && sh.prices[it] <= g.money));
      if (s) return this.setTarget(g, 'shop', s.id);
      if (g.thirst > 75) this.think(g, 'thirsty');
    }
    if (g.hunger > 55 && !g.holding && g.money > 2) {
      const s = this.pickShop(g, (sh, d) => d.items.some((it) => ITEMS[it].kind === 'food' && sh.prices[it] <= g.money));
      if (s) return this.setTarget(g, 'shop', s.id);
      if (g.hunger > 75) this.think(g, 'hungry');
    }
    if (g.energy < 30) {
      const f = this.fieldForKind(g, 'bench');
      if (f && f[g.tile] !== UNREACHABLE && f[g.tile] < 25) return this.setTarget(g, 'bench', 0);
    }
    // weather purchases
    const weather = (p as any).weather;
    if (weather?.raining && g.umbrella < 0 && g.money > 10 && Math.random() < 0.5) {
      const s = this.pickShop(g, (_s, d) => d.items.includes('umbrella'));
      if (s) return this.setTarget(g, 'shop', s.id);
    }
    // rides
    let best: RideEntity | null = null;
    let bestScore = -Infinity;
    for (const r of p.rides) {
      const sc = this.rideScore(g, r);
      if (sc > bestScore) {
        bestScore = sc;
        best = r;
      }
    }
    if (best && bestScore > -2) return this.setTarget(g, 'ride', best.id);
    // treats / merch occasionally
    if (Math.random() < 0.18 && g.money > 8) {
      const s = this.pickShop(g, (_s, d) => d.items.some((it) => ITEMS[it].kind === 'merch' && ((it === 'balloon' && g.balloon < 0) || (it === 'hat' && g.hat < 0) || (it === 'plush' && g.plush < 0) || (it === 'map' && !g.hasMap))));
      if (s) return this.setTarget(g, 'shop', s.id);
    }
    // nothing to do: wander
    g.target = null;
  }

  private hasAtm() {
    return this.park.shops.some((s) => s.open && (def(s.defId) as ShopDef).facility === 'atm');
  }

  private fieldForKind(g: Guest, k: TargetKind) {
    const old = g.target;
    g.target = k;
    const f = this.fieldFor(g);
    g.target = old;
    return f;
  }

  private setTarget(g: Guest, k: TargetKind, id: number) {
    g.target = k;
    g.targetId = id;
    g.targetTries = 0;
  }

  // ------------------------------------------------------------------ arrival at targets
  private arrive(g: Guest) {
    const p = this.park;
    const w = p.world;
    switch (g.target) {
      case 'gate': {
        if (g.state === 'leaving') {
          g.inPark = false;
          g.target = 'road';
          return;
        }
        // pay entrance fee
        const fee = (p as any).freeEntry ? 0 : p.entranceFee;
        if (fee > g.money * 0.6) {
          this.think(g, 'park_expensive');
          g.state = 'leaving';
          g.target = 'road';
          g.inPark = false;
          return;
        }
        if (fee > 0) {
          g.money -= fee;
          g.spent += fee;
          p.finance.earn('admissions', fee);
        }
        g.inPark = true;
        g.state = 'walking';
        g.target = null;
        p.counters.totalGuests++;
        (p as any).prog?.addXp(2);
        g.thinkT = 1;
        return;
      }
      case 'road':
        g.state = 'gone';
        return;
      case 'ride': {
        const r = p.entities.get(g.targetId) as RideEntity | undefined;
        g.target = null;
        if (!r || !rideAvailable(r)) {
          if (r?.status === 'broken') this.think(g, 'ride_broken', r.id);
          else if (r?.weatherHold) this.think(g, 'ride_storm', r.id);
          return;
        }
        const q = p.nav.queues.get(r.id);
        const cap = q ? Math.floor((q.tiles.length ? q.length : 6) / 0.9) : 6;
        if (r.queue.length >= cap) {
          this.think(g, 'ride_queue', r.id);
          return;
        }
        const price = p.payPerRide || p.entranceFee === 0 ? r.price : r.price;
        if (price > this.rideValue(g, r) * (g.money > 60 ? 1.3 : 1)) {
          this.think(g, 'ride_expensive', r.id);
          return;
        }
        if (price > g.money) {
          this.think(g, 'no_money');
          return;
        }
        g.state = 'queuing';
        g.queueRide = r.id;
        g.queueT = 0;
        r.queue.push(g.id);
        return;
      }
      case 'shop': {
        const s = p.entities.get(g.targetId) as ShopEntity | undefined;
        g.target = null;
        if (!s || !s.open) return;
        g.state = 'shopping';
        g.shopId = s.id;
        g.stateT = 0;
        return;
      }
      case 'bench': {
        const used = this.benchUse.get(g.tile) ?? 0;
        if (w.addon[g.tile] === Addon.Bench && !w.addonBroken[g.tile] && used < 2) {
          this.benchUse.set(g.tile, used + 1);
          g.benchTile = g.tile;
          g.state = 'sitting';
          g.stateT = 0;
          // sit on bench side
          const c = this.tileCenter(g.tile);
          g.x = c.x + (used ? 0.6 : -0.6) * (g.tile % 2 ? 1 : 0);
          g.z = c.z + (used ? 0.6 : -0.6) * (g.tile % 2 ? 0 : 1);
          g.target = null;
          return;
        }
        g.target = null;
        return;
      }
      default:
        g.target = null;
    }
  }

  /** Called by shop system when a purchase completes */
  purchase(g: Guest, s: ShopEntity) {
    const p = this.park;
    const d = def(s.defId) as ShopDef;
    const weather = (p as any).weather;
    const temp = weather?.temperature ?? 20;
    // choose item
    let item: string | null = null;
    if (d.facility === 'toilet') {
      g.bladder = 0;
      g.happiness = Math.min(100, g.happiness + 5);
      this.recordSale(s, 'toilet', 0);
      return;
    }
    if (d.facility === 'firstaid') {
      g.nausea = Math.max(0, g.nausea - 70);
      g.happiness = Math.min(100, g.happiness + 8);
      this.recordSale(s, 'firstaid', 0);
      return;
    }
    if (d.facility === 'atm') {
      const amt = Math.round(30 + Math.random() * 50);
      g.money += amt;
      this.recordSale(s, 'cash', 0);
      return;
    }
    const opts = d.items.filter((it) => {
      const I = ITEMS[it];
      if (s.prices[it] > g.money) return false;
      if (I.kind === 'food') return g.hunger > 25 && !g.holding;
      if (I.kind === 'drink') return g.thirst > 20 && !g.holding;
      if (it === 'balloon') return g.balloon < 0;
      if (it === 'hat') return g.hat < 0;
      if (it === 'umbrella') return g.umbrella < 0;
      if (it === 'map') return !g.hasMap;
      if (it === 'plush') return g.plush < 0;
      return true;
    });
    if (!opts.length) return;
    // prefer by need
    opts.sort((a, b) => this.itemDesire(g, b, temp) - this.itemDesire(g, a, temp));
    item = opts[0];
    const I = ITEMS[item];
    const price = s.prices[item];
    let fair = I.price;
    if (I.hot && temp > 24) fair *= 1.25;
    if (I.cold && temp < 10) fair *= 1.25;
    if (item === 'umbrella' && weather?.raining) fair *= 1.6;
    if (price > fair * 1.7) {
      this.think(g, 'expensive_item', s.id);
      return;
    }
    if (price < fair * 0.8) this.think(g, 'great_value', s.id);
    // combo deals: many customers add a side order
    const spend = hasUpgrade(s, 'combo') && g.money >= price * 1.4 && p.rng.next() < 0.55 ? Math.round(price * 1.36 * 10) / 10 : price;
    g.money -= spend;
    g.spent += spend;
    this.recordSale(s, item, spend);
    const rng = p.rng;
    switch (I.carry) {
      case 'balloon':
        g.balloon = rng.int(0, BALLOON_COLORS.length);
        break;
      case 'hat':
        g.hat = rng.int(0, 6);
        break;
      case 'umbrella':
        g.umbrella = rng.int(0, BALLOON_COLORS.length);
        break;
      case 'map':
        g.hasMap = true;
        g.lostT = 0;
        break;
      case 'plush':
        g.plush = rng.int(0, 4);
        break;
      case 'food':
      case 'drink':
        g.holding = item;
        g.holdT = I.consumeTime ?? 30;
        break;
    }
    g.happiness = Math.min(100, g.happiness + 3);
  }

  private itemDesire(g: Guest, it: string, temp: number): number {
    const I = ITEMS[it];
    let d = 0;
    if (I.kind === 'food') d = g.hunger + (I.hot && temp > 24 ? 15 : 0);
    else if (I.kind === 'drink') d = g.thirst + (I.cold && temp < 10 ? 20 : 0) + (I.hot && temp > 24 ? 10 : 0);
    else d = 20;
    return d + Math.random() * 10;
  }

  private recordSale(s: ShopEntity, item: string, price: number) {
    const p = this.park;
    const I = ITEMS[item];
    s.stats.sold[item] = (s.stats.sold[item] ?? 0) + 1;
    s.stats.customers++;
    s.stats.income += price;
    s.stats.monthIncome += price;
    s.stats.stockCost += I.cost;
    s.stats.monthProfit += price - I.cost;
    p.counters.sold[item] = (p.counters.sold[item] ?? 0) + 1;
    if (price > 0) {
      const cat = I.kind === 'food' ? 'food' : I.kind === 'drink' ? 'drinks' : I.kind === 'merch' ? 'merchandise' : 'facilities';
      p.finance.earn(cat, price);
      p.events.emit('money', { amount: price, x: (s.x + 0.5) * TILE, y: s.baseH + 4, z: (s.z + 0.5) * TILE });
    }
    if (I.cost > 0) p.finance.spend('stock', I.cost);
  }

  /** Called by ride system after a ride ends */
  rideFinished(g: Guest, r: RideEntity) {
    const p = this.park;
    const rt = r.ratings;
    g.ridden[r.id] = (g.ridden[r.id] ?? 0) + 1;
    g.lastRide = r.id;
    let fun = rt.excitement * 6 - Math.max(0, rt.intensity - g.intensityMax) * 8;
    if (rt.intensity < g.intensityMin) fun -= 6;
    if (hasUpgrade(r, 'comfort')) fun += 4;
    // water rides soak their riders: bliss in a heatwave, miserable in the cold
    const temp: number = (p as any).weather?.temperature ?? 20;
    const soaked = r.rideType === 'tracked' && !!COASTER.get(r.styleId ?? '')?.water && (r.stats.splashes ?? 0) > 0;
    if (soaked) fun += temp >= 22 ? 6 : temp < 12 ? -7 : 0;
    g.nausea = clamp(g.nausea + rt.nausea * 9 * (6 / (g.nauseaTol + 2)), 0, 100);
    g.energy = Math.max(0, g.energy - 2);
    g.happiness = clamp(g.happiness + fun * 0.6, 0, 100);
    g.funMemory = clamp(fun, -20, 40);
    if (soaked && temp >= 22) this.think(g, 'ride_splash', r.id);
    else if (soaked && temp < 12) this.think(g, 'ride_cold', r.id);
    else if (rt.intensity > g.intensityMax + 0.3) this.think(g, 'ride_scary', r.id);
    else if (g.nausea > 55) this.think(g, 'ride_sick', r.id);
    else if (rt.excitement >= 5.5) this.think(g, 'ride_great', r.id);
    else if (rt.excitement < 1.8) this.think(g, 'ride_boring', r.id);
    else this.think(g, 'ride_fun', r.id);
    const sat = clamp(50 + fun * 2, 0, 100);
    r.stats.satisfaction = (r.stats.satisfaction * r.stats.satCount + sat) / (r.stats.satCount + 1);
    r.stats.satCount = Math.min(200, r.stats.satCount + 1);
    p.counters.riders[r.defId] = (p.counters.riders[r.defId] ?? 0) + 1;
    // put at exit
    const ex = r.exit ?? r.entrance;
    if (ex) {
      const w = p.world;
      const ax = ex.x + DX[ex.dir];
      const az = ex.z + DZ[ex.dir];
      const at = w.inBounds(ax, az) && w.pathType[w.idx(ax, az)] ? w.idx(ax, az) : w.idx(ex.x, ex.z);
      const c = this.tileCenter(w.idx(ex.x, ex.z));
      g.x = c.x + DX[ex.dir] * 1.2 + (Math.random() - 0.5);
      g.z = c.z + DZ[ex.dir] * 1.2 + (Math.random() - 0.5);
      g.px = g.x;
      g.pz = g.z;
      g.tile = at;
      g.prevTile = -1;
      g.next = -1;
      g.y = this.surfaceY(g.x, g.z, at);
      g.py = g.y;
    }
    g.state = 'walking';
    g.target = null;
    g.thinkT = 2 + Math.random() * 3;
    this.onRideExit?.(g, r);
  }

  // ------------------------------------------------------------------ per-tick
  update(dt: number) {
    const p = this.park;
    this.spawnUpdate(dt);
    const w = p.world;
    const weather = (p as any).weather;
    const raining = !!weather?.raining;
    const temp = weather?.temperature ?? 20;
    const list = this.list;
    this.tickIdx++;
    for (let gi = 0; gi < list.length; gi++) {
      const g = list[gi];
      g.px = g.x;
      g.py = g.y;
      g.pz = g.z;
      g.stateT += dt;
      if (g.inPark) {
        g.visitT += dt;
        // needs
        g.hunger = Math.min(100, g.hunger + 0.1 * dt);
        g.thirst = Math.min(100, g.thirst + (0.11 + Math.max(0, temp - 22) * 0.012) * dt);
        g.bladder = Math.min(100, g.bladder + 0.075 * dt);
        if (g.state === 'sitting') g.energy = Math.min(100, g.energy + 1.6 * dt);
        else if (g.state !== 'riding') g.energy = Math.max(0, g.energy - (g.child ? 0.055 : 0.07) * dt);
        g.nausea = Math.max(0, g.nausea - 0.22 * dt);
        // holding food/drink
        if (g.holding) {
          g.holdT -= dt;
          const I = ITEMS[g.holding];
          const rate = dt / (I.consumeTime ?? 30);
          if (I.hunger) g.hunger = clamp(g.hunger - I.hunger * rate, 0, 100);
          if (I.thirst) g.thirst = clamp(g.thirst - I.thirst * rate, 0, 100);
          if (I.energy) g.energy = clamp(g.energy + I.energy * rate, 0, 100);
          if (I.kind === 'drink') g.bladder = Math.min(100, g.bladder + 14 * rate);
          if (g.holdT <= 0) {
            this.think(g, I.kind === 'drink' ? 'refreshing' : 'yum');
            if (I.litter) this.dropLitter(g);
            g.holding = null;
          }
        }
        // happiness drift toward target
        if ((this.tickIdx + gi) % 10 === 0) this.updateHappiness(g, dt * 10, raining);
      }
      switch (g.state) {
        case 'arriving':
        case 'walking':
        case 'leaving':
          this.walk(g, dt);
          break;
        case 'queuing':
          this.queueMove(g, dt);
          break;
        case 'shopping':
          if (g.stateT > 90) {
            g.state = 'walking';
            g.shopId = 0;
          }
          break;
        case 'sitting':
          g.moving = false;
          if (g.energy > 90 || g.stateT > 60) this.standUp(g);
          break;
        case 'sick':
          g.moving = false;
          if (g.stateT > 4) {
            g.state = 'walking';
            g.happiness = Math.max(0, g.happiness - 8);
          }
          break;
        case 'watching':
          g.moving = false;
          if (g.stateT > 8) g.state = 'walking';
          break;
        case 'riding':
          g.moving = false;
          break;
      }
      // nausea consequence
      if (g.inPark && g.nausea > 70 && g.state === 'walking' && Math.random() < 0.004 * dt * 20) {
        if (w.pathType[g.tile]) {
          w.vomit[g.tile] = Math.min(255, w.vomit[g.tile] + 1);
          w.dirtyPaths.add(w.chunkOf(g.tile % w.size, Math.floor(g.tile / w.size)));
        }
        g.nausea = Math.max(0, g.nausea - 50);
        g.state = 'sick';
        g.stateT = 0;
        this.think(g, 'sick');
      }
      // vandalism
      if (g.inPark && g.happiness < 18 && g.state === 'walking' && w.addon[g.tile] && !w.addonBroken[g.tile] && Math.random() < 0.002 * dt * 20) {
        if (!this.securityCover(g.tile)) {
          w.addonBroken[g.tile] = 1;
          w.dirtyPaths.add(w.chunkOf(g.tile % w.size, Math.floor(g.tile / w.size)));
          this.think(g, 'vandal');
        }
      }
    }
    // cleanup gone guests
    if (this.tickIdx % 20 === 0) {
      let j = 0;
      for (let i = 0; i < list.length; i++) {
        const g = list[i];
        if (g.state === 'gone') {
          this.map.delete(g.id);
          continue;
        }
        list[j++] = g;
      }
      list.length = j;
    }
  }

  private nearSign(tile: number): boolean {
    const w = this.park.world;
    const S = w.size;
    const x = tile % S;
    const z = Math.floor(tile / S);
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      if (!w.inBounds(x + dx, z + dz)) continue;
      if (w.addon[w.idx(x + dx, z + dz)] === Addon.Sign) return true;
    }
    return false;
  }

  private standUp(g: Guest) {
    if (g.benchTile >= 0) {
      this.benchUse.set(g.benchTile, Math.max(0, (this.benchUse.get(g.benchTile) ?? 1) - 1));
      g.benchTile = -1;
    }
    g.state = 'walking';
    g.thinkT = 1;
  }

  private dropLitter(g: Guest) {
    const w = this.park.world;
    // nearby bin?
    const S = w.size;
    const tiles = [g.tile, ...this.park.nav.neighbours(g.tile)];
    for (const t of tiles) {
      if (w.addon[t] === Addon.Bin && !w.addonBroken[t] && w.binFill[t] < 250) {
        w.binFill[t] = Math.min(255, w.binFill[t] + 10);
        return;
      }
    }
    if (Math.random() < 0.65 && w.pathType[g.tile]) {
      w.litter[g.tile] = Math.min(12, w.litter[g.tile] + 1);
      w.dirtyPaths.add(w.chunkOf(g.tile % S, Math.floor(g.tile / S)));
    }
  }

  private updateHappiness(g: Guest, dt: number, raining: boolean) {
    const p = this.park;
    const w = p.world;
    let target = 72 + g.funMemory * 0.5;
    if (g.hunger > 70) target -= (g.hunger - 70) * 0.6;
    if (g.thirst > 70) target -= (g.thirst - 70) * 0.6;
    if (g.bladder > 80) target -= (g.bladder - 80) * 1.2;
    if (g.energy < 25) target -= (25 - g.energy) * 0.8;
    if (g.nausea > 40) target -= (g.nausea - 40) * 0.4;
    const t = g.tile;
    if (w.pathType[t]) {
      const lit = w.litter[t] + (w.vomit[t] ? 4 : 0);
      if (lit > 2) {
        target -= lit * 1.5;
        if (Math.random() < 0.05) this.think(g, w.vomit[t] ? 'vomit' : 'litter');
      }
    }
    if (raining && g.umbrella < 0 && g.state !== 'riding') {
      target -= 12;
      if (Math.random() < 0.02) this.think(g, 'rain');
    }
    const scen = (p as any).sceneryAt?.(t) ?? 0;
    target += Math.min(14, scen);
    if (scen > 10 && Math.random() < 0.01) this.think(g, 'beautiful');
    if (this.entertainerNear(g.x, g.z)) {
      target += 10;
      if (Math.random() < 0.02) this.think(g, 'entertainer');
    }
    if (g.balloon >= 0 || g.plush >= 0) target += 3;
    target += g.happyBoost;
    g.funMemory *= Math.pow(0.97, dt);
    g.happiness = clamp(lerp(g.happiness, clamp(target, 0, 100), 1 - Math.pow(0.985, dt)), 0, 100);
  }

  private walk(g: Guest, dt: number) {
    const p = this.park;
    const w = p.world;
    g.thinkT -= dt;
    // arrived at destination point?
    const ddx = g.dx - g.x;
    const ddz = g.dz - g.z;
    const dist = Math.hypot(ddx, ddz);
    const step = g.speed * dt * (g.energy < 20 ? 0.75 : 1);
    if (dist > 0.05 && g.next >= 0) {
      const k = Math.min(1, step / dist);
      g.x += ddx * k;
      g.z += ddz * k;
      g.heading = Math.atan2(ddx, ddz);
      g.moving = true;
      // update current tile when crossing into next tile area
      const S = w.size;
      const tx = Math.floor(g.x / TILE);
      const tz = Math.floor(g.z / TILE);
      const ti = tz * S + tx;
      if (ti === g.next && g.tile !== g.next) {
        g.prevTile = g.tile;
        g.tile = g.next;
      }
      g.y = this.surfaceY(g.x, g.z, g.tile);
      if (dist > step) return;
    }
    // at a node: decide next
    if (g.next >= 0) {
      g.prevTile = g.tile === g.next ? g.prevTile : g.tile;
      g.tile = g.next;
    }
    g.next = -1;
    g.moving = false;
    // thinking
    if (g.inPark && g.state === 'walking' && g.thinkT <= 0) {
      g.thinkT = 3 + Math.random() * 4;
      if (!g.target) this.decide(g);
      if ((g.state as GuestState) === 'leaving') g.target = 'gate';
    }
    if (g.target) {
      const f = this.fieldFor(g);
      if (!f || f[g.tile] === UNREACHABLE) {
        g.targetTries++;
        if (g.target === 'gate' || g.target === 'road') {
          // stuck: wander until a route appears; after a long time just vanish
          g.lostT += dt;
          if (g.lostT > 120) g.state = 'gone';
          if (g.target === 'gate' && g.lostT > 5 && !this.nearSign(g.tile)) this.think(g, 'lost');
          this.wander(g);
          return;
        }
        this.think(g, 'cant_find', g.targetId);
        g.target = null;
        this.wander(g);
        return;
      }
      if (f[g.tile] === 0) {
        this.arrive(g);
        return;
      }
      const n = p.nav.step(f, g.tile, Math.random());
      if (n < 0) {
        g.target = null;
        this.wander(g);
        return;
      }
      g.lostT = 0;
      this.goTo(g, n);
      return;
    }
    this.wander(g);
  }

  private wander(g: Guest) {
    const p = this.park;
    const w = p.world;
    const nb = p.nav.neighbours(g.tile).filter((j) => w.own[j] === Own.Owned || !g.inPark);
    if (!nb.length) {
      // dead end or off path: try any adjacent path
      g.moving = false;
      g.lostT += 0.5;
      if (g.lostT > 10 && !g.hasMap && !this.nearSign(g.tile)) this.think(g, 'lost');
      return;
    }
    let choices = nb.filter((j) => j !== g.prevTile);
    if (!choices.length) choices = nb;
    // prefer continuing straight
    let next = choices[Math.floor(Math.random() * choices.length)];
    if (g.prevTile >= 0 && Math.random() < 0.55) {
      const straight = g.tile + (g.tile - g.prevTile);
      if (choices.includes(straight)) next = straight;
    }
    this.goTo(g, next);
  }

  private queueMove(g: Guest, dt: number) {
    const p = this.park;
    const r = p.entities.get(g.queueRide) as RideEntity | undefined;
    if (!r || r.status === 'closed' || r.weatherHold || r.status === 'broken' && g.queueT > 90) {
      this.leaveQueue(g, r);
      return;
    }
    g.queueT += dt;
    const idx = r.queue.indexOf(g.id);
    if (idx < 0) {
      g.state = 'walking';
      return;
    }
    // patience
    const patience = (180 + (this.entertainerNear(g.x, g.z) ? 120 : 0)) * (hasUpgrade(r, 'queuetv') ? 1.6 : 1);
    if (g.queueT > patience && idx > 3 && Math.random() < 0.01) {
      this.think(g, 'ride_queue', r.id);
      g.happiness = Math.max(0, g.happiness - 10);
      this.leaveQueue(g, r);
      return;
    }
    const pos = this.queueSlot(r, idx);
    const ddx = pos.x - g.x;
    const ddz = pos.z - g.z;
    const d = Math.hypot(ddx, ddz);
    if (d > 0.05) {
      const k = Math.min(1, (g.speed * 0.8 * dt) / d);
      g.x += ddx * k;
      g.z += ddz * k;
      g.heading = Math.atan2(ddx, ddz);
      g.moving = d > 0.15;
    } else g.moving = false;
    const S = p.world.size;
    const tx = Math.floor(g.x / TILE);
    const tz = Math.floor(g.z / TILE);
    if (p.world.inBounds(tx, tz)) {
      g.tile = tz * S + tx;
      g.y = this.surfaceY(g.x, g.z, g.tile);
    }
  }

  leaveQueue(g: Guest, r?: RideEntity) {
    if (r) {
      const i = r.queue.indexOf(g.id);
      if (i >= 0) r.queue.splice(i, 1);
    }
    g.queueRide = 0;
    g.state = 'walking';
    g.target = null;
    g.next = -1;
    // snap to nearest walkable tile
    const p = this.park;
    const q = r ? p.nav.queues.get(r.id) : null;
    if (q && q.joinTile >= 0) {
      g.tile = q.joinTile;
      const c = this.tileCenter(q.joinTile);
      g.x = c.x;
      g.z = c.z;
    }
  }

  /** world position for queue slot k (0 = front) */
  queueSlot(r: RideEntity, k: number): { x: number; z: number } {
    const p = this.park;
    const S = p.world.size;
    const q = p.nav.queues.get(r.id);
    const ent = r.entrance!;
    const ex = (ent.x + 0.5 + DX[ent.dir] * 0.5) * TILE;
    const ez = (ent.z + 0.5 + DZ[ent.dir] * 0.5) * TILE;
    const pts: { x: number; z: number }[] = [{ x: ex, z: ez }];
    if (q && q.tiles.length) {
      for (const t of q.tiles) pts.push({ x: (t % S + 0.5) * TILE, z: (Math.floor(t / S) + 0.5) * TILE });
    } else {
      pts.push({ x: (ent.x + 0.5 + DX[ent.dir] * 1.2) * TILE, z: (ent.z + 0.5 + DZ[ent.dir] * 1.2) * TILE });
    }
    let dist = 0.6 + k * 0.85;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist <= L) {
        const t = dist / L;
        // zig-zag lanes within a tile for long queues
        const sx = -(b.z - a.z) / L;
        const sz = (b.x - a.x) / L;
        const off = ((r.id * 7 + k) % 3 - 1) * 0.25;
        return { x: a.x + (b.x - a.x) * t + sx * off, z: a.z + (b.z - a.z) * t + sz * off };
      }
      dist -= L;
    }
    const last = pts[pts.length - 1];
    return { x: last.x, z: last.z };
  }

  /** guests remove themselves from rides/queues when a ride is demolished */
  rideRemoved(r: RideEntity) {
    for (const id of r.queue) {
      const g = this.map.get(id);
      if (g) {
        g.state = 'walking';
        g.queueRide = 0;
      }
    }
    for (const id of r.riders) {
      const g = this.map.get(id);
      if (g) {
        this.rideFinished(g, r);
      }
    }
  }

  averageHappiness(): number {
    let s = 0;
    let n = 0;
    for (const g of this.list) {
      if (!g.inPark) continue;
      s += g.happiness;
      n++;
    }
    return n ? s / n : 70;
  }
}
