/**
 * Park rating & star rating, scenery influence grid, garden watering, marketing campaigns and awards.
 */
import type { Park } from './park';
import type { GuestSystem } from './guests';
import { def, SceneryDef } from '../data/defs';
import { clamp } from '../util/math';
import { Entity } from './entities';

// ------------------------------------------------------------------ scenery grid

export class SceneryGrid {
  value: Float32Array;
  /** flower bed water level by entity id */
  water = new Map<number, number>();
  constructor(private park: Park) {
    this.value = new Float32Array(park.world.size * park.world.size);
    park.events.on('entityAdded', (e) => this.apply(e, 1));
    park.events.on('entityRemoved', (e) => this.apply(e, -1));
  }

  private sv(e: Entity): number {
    if (e.kind !== 'scenery' && e.kind !== 'tree') return 0;
    const d = def(e.defId) as SceneryDef;
    let v = d.sceneryValue;
    if (e.defId.startsWith('flowerbed') || e.defId === 'planter') {
      const wl = this.water.get(e.id) ?? 100;
      if (wl < 30) v *= 0.4;
    }
    return v;
  }

  apply(e: Entity, sign: number) {
    if (e.kind !== 'scenery' && e.kind !== 'tree') return;
    if (e.defId.startsWith('flowerbed') || e.defId === 'planter') {
      if (sign > 0) this.water.set(e.id, 100);
    }
    const v = this.sv(e) * sign;
    const w = this.park.world;
    const R = 3;
    for (let dz = -R; dz <= R; dz++)
      for (let dx = -R; dx <= R; dx++) {
        const x = e.x + dx;
        const z = e.z + dz;
        if (!w.inBounds(x, z)) continue;
        const f = 1 - Math.hypot(dx, dz) / (R + 1);
        if (f <= 0) continue;
        this.value[w.idx(x, z)] += v * f;
      }
    if (sign < 0) this.water.delete(e.id);
  }

  at(tile: number) {
    return Math.max(0, this.value[tile]);
  }

  rebuild() {
    this.value.fill(0);
    for (const e of this.park.entities.values()) this.apply(e, 1);
  }

  /** daily: gardens dry out unless it rained */
  daily(raining: boolean) {
    for (const [id, wl] of this.water) {
      const e = this.park.entities.get(id);
      if (!e) continue;
      const before = wl >= 30;
      const nw = raining ? 100 : Math.max(0, wl - 22);
      this.water.set(id, nw);
      if (before !== nw >= 30) {
        // re-apply influence with new value
        this.water.set(id, wl);
        this.apply(e, -1);
        this.water.set(id, nw);
        this.apply(e, 1);
        this.park.events.emit('entityChanged', e);
      }
    }
  }

  /** nearest path tile next to a dry garden (for handymen) */
  gardenNeedingWater(from: number, ok: (t: number) => boolean): number {
    const w = this.park.world;
    const S = w.size;
    let best = -1;
    let bd = Infinity;
    for (const [id, wl] of this.water) {
      if (wl > 45) continue;
      const e = this.park.entities.get(id);
      if (!e) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = e.x + dx;
        const z = e.z + dz;
        if (!w.inBounds(x, z)) continue;
        const t = w.idx(x, z);
        if (!w.pathType[t] || w.pathQueue[t] || !ok(t)) continue;
        const d = Math.abs(x - (from % S)) + Math.abs(z - Math.floor(from / S));
        if (d < bd && d < 40) {
          bd = d;
          best = t;
        }
      }
    }
    return best;
  }

  waterNear(tile: number) {
    const w = this.park.world;
    const S = w.size;
    const tx = tile % S;
    const tz = Math.floor(tile / S);
    for (const [id] of this.water) {
      const e = this.park.entities.get(id);
      if (!e) continue;
      if (Math.abs(e.x - tx) + Math.abs(e.z - tz) <= 2) {
        const old = this.water.get(id)!;
        if (old < 30) {
          this.apply(e, -1);
          this.water.set(id, 100);
          this.apply(e, 1);
          this.park.events.emit('entityChanged', e);
        } else this.water.set(id, 100);
      }
    }
  }
}

// ------------------------------------------------------------------ rating

export class RatingSystem {
  value = 500;
  history: number[] = [];
  breakdown: { label: string; value: number }[] = [];
  private t = 0;
  litterTiles = 0;
  vomitTiles = 0;
  brokenAddons = 0;

  constructor(private park: Park, private guests: GuestSystem) {}

  get stars(): number {
    const v = this.value;
    return v >= 850 ? 5 : v >= 700 ? 4 : v >= 520 ? 3 : v >= 320 ? 2 : 1;
  }

  /** fractional star value for UI (0..5) */
  get starFrac(): number {
    return clamp(this.value / 1000 * 5.4 - 0.2, 0, 5);
  }

  compute() {
    const p = this.park;
    const w = p.world;
    let litter = 0;
    let vomit = 0;
    let broken = 0;
    let pathTiles = 0;
    for (let i = 0; i < w.pathType.length; i++) {
      if (!w.pathType[i]) continue;
      pathTiles++;
      if (w.litter[i] > 1) litter++;
      if (w.vomit[i]) vomit++;
      if (w.addonBroken[i]) broken++;
    }
    this.litterTiles = litter;
    this.vomitTiles = vomit;
    this.brokenAddons = broken;
    const n = this.guests.count;
    const happy = this.guests.averageHappiness();
    const rides = p.rides.filter((r) => r.status === 'open');
    const types = new Set(rides.map((r) => r.defId));
    const brokenRides = p.rides.filter((r) => r.status === 'broken').length;
    let scen = 0;
    for (const e of p.entities.values()) if (e.kind === 'scenery' || e.kind === 'tree') scen += (def(e.defId) as SceneryDef).sceneryValue;
    const parts = [
      { label: 'Base', value: 150 },
      { label: 'Guest happiness', value: n > 0 ? Math.round((happy - 50) * 5) : 0 },
      { label: 'Number of rides', value: Math.min(rides.length, 20) * 14 },
      { label: 'Ride variety', value: Math.min(types.size, 12) * 10 },
      { label: 'Scenery', value: Math.round(Math.min(120, scen * 0.35)) },
      { label: 'Guests', value: Math.round(Math.min(150, Math.sqrt(n) * 6)) },
      { label: 'Litter', value: -Math.min(200, litter * 6) },
      { label: 'Sickness', value: -Math.min(150, vomit * 10) },
      { label: 'Vandalism', value: -Math.min(100, broken * 8) },
      { label: 'Broken rides', value: -brokenRides * 35 },
      { label: 'Crowding', value: -Math.round(Math.max(0, n / Math.max(1, pathTiles) - 1.2) * 60) },
    ];
    let total = 0;
    for (const x of parts) total += x.value;
    this.breakdown = parts;
    const target = clamp(total, 0, 1000);
    // smooth
    this.value = Math.round(this.value + (target - this.value) * 0.15);
  }

  update(dt: number) {
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 4;
      this.compute();
    }
  }

  daily() {
    this.history.push(this.value);
    if (this.history.length > 120) this.history.shift();
  }
}

// ------------------------------------------------------------------ marketing

export interface Campaign {
  id: string;
  name: string;
  costPerDay: number;
  boost: number;
  rideId?: number;
  daysLeft: number;
}

export const CAMPAIGN_TYPES = [
  { id: 'flyers', name: 'Flyer drop', costPerDay: 150, boost: 0.25, desc: 'Cheap local flyers. A small, steady boost to arrivals.' },
  { id: 'radio', name: 'Radio ads', costPerDay: 450, boost: 0.6, desc: 'Catchy jingles across the region. A big boost to arrivals.' },
  { id: 'tv', name: 'TV commercial', costPerDay: 1100, boost: 1.2, desc: 'Prime-time spots. A huge boost to arrivals.' },
  { id: 'ride', name: 'Ride promotion', costPerDay: 250, boost: 0.2, desc: 'Spotlight one ride. Guests flock to it.' },
  { id: 'free', name: 'Free entry vouchers', costPerDay: 200, boost: 0.8, desc: 'Lots more visitors, but they pay no entrance fee while it runs.' },
];

export class Marketing {
  active: Campaign[] = [];
  constructor(private park: Park, private guests: GuestSystem) {}

  start(typeId: string, days: number, rideId?: number): boolean {
    const t = CAMPAIGN_TYPES.find((c) => c.id === typeId);
    if (!t) return false;
    if (this.active.some((c) => c.id === typeId && c.rideId === rideId)) {
      this.park.toast('That campaign is already running', 'bad');
      return false;
    }
    const total = t.costPerDay * days;
    if (!this.park.finance.canAfford(total)) {
      this.park.toast('Not enough money', 'bad');
      return false;
    }
    this.park.finance.spend('marketing', total);
    this.active.push({ id: t.id, name: t.name, costPerDay: t.costPerDay, boost: t.boost, rideId, daysLeft: days });
    this.park.addNews(`Marketing campaign started: ${t.name}.`, 'info');
    this.apply();
    return true;
  }

  apply() {
    let boost = 1;
    let free = false;
    for (const c of this.active) {
      boost += c.boost;
      if (c.id === 'free') free = true;
      if (c.rideId) {
        const r = this.park.entities.get(c.rideId);
        if (r && r.kind === 'ride') r.hype = Math.max(r.hype, 4);
      }
    }
    this.guests.arrivalBoost = boost * ((this.park as any).boostMult ?? 1);
    (this.park as any).freeEntry = free;
  }

  update(_dt: number) {}

  daily() {
    for (const c of this.active) c.daysLeft--;
    const ended = this.active.filter((c) => c.daysLeft <= 0);
    this.active = this.active.filter((c) => c.daysLeft > 0);
    for (const c of ended) this.park.addNews(`Your ${c.name} campaign has finished.`, 'info');
    this.apply();
  }
}

// ------------------------------------------------------------------ awards

export const AWARDS = [
  { id: 'cleanest', name: 'Cleanest Park', test: (p: Park, r: RatingSystem, g: GuestSystem) => g.count > 150 && r.litterTiles < 3 && r.vomitTiles === 0 },
  { id: 'happiest', name: 'Happiest Guests', test: (_p: Park, _r: RatingSystem, g: GuestSystem) => g.count > 150 && g.averageHappiness() > 82 },
  { id: 'beautiful', name: 'Most Beautiful Park', test: (p: Park) => [...p.entities.values()].filter((e) => e.kind === 'scenery' || e.kind === 'tree').length > 150 },
  { id: 'thrills', name: 'Best Thrill Rides', test: (p: Park) => p.rides.filter((r) => r.status === 'open' && r.ratings.excitement > 5.5).length >= 3 },
  { id: 'value', name: 'Best Value Park', test: (p: Park, _r: RatingSystem, g: GuestSystem) => g.count > 200 && p.entranceFee <= 10 && g.averageHappiness() > 70 },
  { id: 'worst', name: 'Worst Park in the Region', bad: true, test: (_p: Park, r: RatingSystem, g: GuestSystem) => g.count > 50 && r.value < 250 },
] as { id: string; name: string; bad?: boolean; test: (p: Park, r: RatingSystem, g: GuestSystem) => boolean }[];

export class Awards {
  won: { id: string; name: string; date: string; bad?: boolean }[] = [];
  constructor(private park: Park, private rating: RatingSystem, private guests: GuestSystem) {}
  update(_dt: number) {}
  monthly() {
    for (const a of AWARDS) {
      if (a.test(this.park, this.rating, this.guests)) {
        this.won.unshift({ id: a.id, name: a.name, date: this.park.clock.dateString(), bad: a.bad });
        this.park.addNews(a.bad ? `Your park has been named "${a.name}". Guests are staying away.` : `Congratulations! Your park won the "${a.name}" award!`, a.bad ? 'bad' : 'award');
        if (!a.bad) {
          this.guests.arrivalBoost += 0.05;
          (this.park as any).prog?.addXp(150, 'Award: ' + a.name);
          (this.park as any).prog?.addTickets(2);
        }
        break;
      }
    }
  }
}
