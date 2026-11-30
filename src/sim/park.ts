/**
 * The Park: owns the world and all simulation systems, and exposes building operations.
 */
import { World, Own, TILE, PATH_SURFACES, QUEUE_COST, Addon } from './world';
import { Clock } from './clock';
import { Finance } from './finance';
import { Nav } from './nav';
import { Rng } from '../util/rng';
import { DX, DZ } from '../util/math';
import {
  AnyDef, def, DEF, RideDef, ShopDef, SceneryDef, unlockLevel, FENCES, BOUNDARY_FENCE, COASTER, UpgradeDef, upgradeCost,
} from '../data/defs';
import {
  Entity, RideEntity, ShopEntity, SceneryEntity, TreeEntity, footprintSize, localToWorld, rotDir,
  defaultRideRatings, newRideStats, defaultShopPrices, entityTiles, Portal, hasUpgrade,
} from './entities';

export type ParkEventMap = {
  entityAdded: Entity;
  entityRemoved: Entity;
  entityChanged: Entity;
  news: NewsItem;
  money: { amount: number; x: number; y: number; z: number };
  toast: { text: string; kind?: 'good' | 'bad' | 'info' };
  sound: { id: string; x?: number; z?: number; vol?: number };
};

export interface NewsItem {
  id: number;
  text: string;
  kind: 'info' | 'good' | 'bad' | 'award' | 'quest' | 'level';
  date: string;
  at?: { x: number; z: number };
  entityId?: number;
  read?: boolean;
}

type Listener<T> = (e: T) => void;

export class Emitter<M extends Record<string, unknown>> {
  private ls = new Map<keyof M, Set<Listener<any>>>();
  on<K extends keyof M>(k: K, f: Listener<M[K]>) {
    let s = this.ls.get(k);
    if (!s) this.ls.set(k, (s = new Set()));
    s.add(f);
    return () => s!.delete(f);
  }
  emit<K extends keyof M>(k: K, e: M[K]) {
    this.ls.get(k)?.forEach((f) => f(e));
  }
}

export interface CheckResult {
  ok: boolean;
  reason?: string;
  cost: number;
  level?: number; // flatten height
}

export interface ParkCounters {
  built: Record<string, number>; // by defId (cumulative)
  sold: Record<string, number>; // by item
  riders: Record<string, number>; // by ride defId
  totalGuests: number;
  pathsBuilt: number;
  treesPlanted: number;
  sceneryPlaced: number;
  staffHired: Record<string, number>;
  coastersBuilt: number;
  bestCoasterExcitement: number;
  landBought: number;
  peakGuests: number;
  litterSwept: number;
  repairs: number;
  fireworks?: number;
  upgrades?: number;
}

export class Park {
  world: World;
  clock = new Clock();
  finance = new Finance();
  nav: Nav;
  rng: Rng;
  events = new Emitter<ParkEventMap>();
  entities = new Map<number, Entity>();
  nextId = 1;
  name = 'Bramblewood Park';
  mode: 'story' | 'sandbox' | 'scenario' = 'story';
  scenarioId = '';
  seed = 1;
  mapStyle = 'meadow';
  entranceFee = 10;
  payPerRide = false;
  open = true;
  news: NewsItem[] = [];
  private newsId = 1;
  counters: ParkCounters = {
    built: {},
    sold: {},
    riders: {},
    totalGuests: 0,
    pathsBuilt: 0,
    treesPlanted: 0,
    sceneryPlaced: 0,
    staffHired: {},
    coastersBuilt: 0,
    bestCoasterExcitement: 0,
    landBought: 0,
    peakGuests: 0,
    litterSwept: 0,
    repairs: 0,
  };
  /** player level for unlock checks (set by progression system) */
  playerLevel = 1;
  allUnlocked = false;
  /** road tile where guests spawn / despawn */
  roadEnd = 0;
  gateTile = 0;
  landPrice = 90;
  /** coaster track occupancy per tile: vertical envelopes */
  trackTiles = new Map<number, { rideId: number; lo: number; hi: number }[]>();
  /** systems hook in here */
  systems: { update(dt: number): void; monthly?(): void; daily?(): void }[] = [];
  private lastDay = -1;
  private lastMonth = -1;

  constructor(seed = 1, size = 128) {
    this.seed = seed;
    this.rng = new Rng(seed);
    this.world = new World(size);
    this.nav = new Nav(this.world);
  }

  // ------------------------------------------------------------------ helpers
  isUnlocked(id: string): boolean {
    return this.allUnlocked || this.playerLevel >= unlockLevel(id);
  }

  addNews(text: string, kind: NewsItem['kind'] = 'info', at?: { x: number; z: number }, entityId?: number) {
    const n: NewsItem = { id: this.newsId++, text, kind, date: this.clock.dateString(), at, entityId };
    this.news.unshift(n);
    if (this.news.length > 80) this.news.pop();
    this.events.emit('news', n);
  }

  toast(text: string, kind: 'good' | 'bad' | 'info' = 'info') {
    this.events.emit('toast', { text, kind });
  }

  get rides(): RideEntity[] {
    const out: RideEntity[] = [];
    for (const e of this.entities.values()) if (e.kind === 'ride') out.push(e);
    return out;
  }
  get shops(): ShopEntity[] {
    const out: ShopEntity[] = [];
    for (const e of this.entities.values()) if (e.kind === 'shop') out.push(e);
    return out;
  }

  entityAt(x: number, z: number): Entity | undefined {
    if (!this.world.inBounds(x, z)) return undefined;
    const id = this.world.occ[this.world.idx(x, z)];
    return id > 0 ? this.entities.get(id) : undefined;
  }

  // ------------------------------------------------------------------ setup
  /** Lay the entrance road, gate and plaza after map generation */
  setupEntrance() {
    const w = this.world;
    const { x: ex, z: ez } = w.parkEntrance;
    // road from map edge to gate
    for (let z = ez; z < w.size; z++) {
      const i = w.idx(ex, z);
      w.pathType[i] = 5; // asphalt
      w.pathH[i] = w.tileMinH(ex, z);
      w.pathSlope[i] = -1;
      const sd = w.slopeDir(ex, z);
      if (sd >= 0) {
        w.pathSlope[i] = sd;
      } else if (sd === -1) {
        w.pathH[i] = w.tileMaxH(ex, z);
      }
      w.markPathDirty(ex, z);
    }
    // the gate tile itself is a path tile with a special occupant
    this.gateTile = w.idx(ex, ez);
    w.occ[this.gateTile] = -1;
    w.pathType[this.gateTile] = 2;
    this.roadEnd = w.idx(ex, w.size - 1);
    // plaza inside the gate
    for (let dz = -3; dz <= -1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = ex + dx;
        const z = ez + dz;
        if (!w.isOwned(x, z)) continue;
        const i = w.idx(x, z);
        if (!w.isFlat(x, z)) continue;
        w.pathType[i] = 2;
        w.pathH[i] = w.tileMinH(x, z);
        w.pathSlope[i] = -1;
        w.markPathDirty(x, z);
      }
    // lamps at plaza corners
    w.addon[w.idx(ex - 1, ez - 1)] = Addon.Lamp;
    w.addon[w.idx(ex + 1, ez - 1)] = Addon.Lamp;
    w.addon[w.idx(ex - 1, ez - 3)] = Addon.Bin;
    w.addon[w.idx(ex + 1, ez - 3)] = Addon.Bench;
    this.updateBoundaryFence();
    w.pathVersion++;
  }

  /** Boundary fence along the edges of owned land */
  updateBoundaryFence() {
    const w = this.world;
    for (let z = 0; z < w.size; z++)
      for (let x = 0; x < w.size; x++) {
        const i = w.idx(x, z);
        for (let d = 0; d < 4; d++) {
          const cur = w.fence[i * 4 + d];
          const nx = x + DX[d];
          const nz = z + DZ[d];
          const inside = w.own[i] === Own.Owned;
          const outside = !w.inBounds(nx, nz) || w.own[w.idx(nx, nz)] !== Own.Owned;
          const boundary = inside && outside && i !== this.gateTile && !(w.inBounds(nx, nz) && w.idx(nx, nz) === this.gateTile);
          // keep the road opening clear
          const road = w.inBounds(nx, nz) && w.pathType[w.idx(nx, nz)] && w.pathType[i] && w.pathConnects(x, z, d);
          if (boundary && !road) {
            if (cur !== BOUNDARY_FENCE) w.setFence(x, z, d, BOUNDARY_FENCE);
          } else if (cur === BOUNDARY_FENCE) w.setFence(x, z, d, 0);
        }
      }
  }

  // ------------------------------------------------------------------ placement checks
  /** tree entity occupying a tile (auto-cleared by construction) */
  treeAt(x: number, z: number): number {
    if (!this.world.inBounds(x, z)) return 0;
    const id = this.world.occ[this.world.idx(x, z)];
    if (id <= 0) return 0;
    const e = this.entities.get(id);
    return e && e.kind === 'tree' ? id : 0;
  }

  /** remove trees on tiles before building; returns clearing cost */
  clearTrees(tiles: [number, number][], dryRun = false): number {
    let cost = 0;
    for (const [x, z] of tiles) {
      const t = this.treeAt(x, z);
      if (!t) continue;
      cost += 10;
      if (!dryRun) this.removeEntity(t, false);
    }
    return cost;
  }

  tileFree(x: number, z: number, allowPath = false, allowTrees = true): string | null {
    const w = this.world;
    if (!w.inBounds(x, z)) return 'Outside the map';
    if (!w.isOwned(x, z)) return 'You don\'t own this land';
    const i = w.idx(x, z);
    if (w.occ[i] !== 0 && !(allowTrees && this.treeAt(x, z))) return 'Something is already here';
    if (this.trackTiles.has(i)) return 'A coaster track is in the way';
    if (!allowPath && w.pathType[i]) return 'There is a path here';
    if (w.isWater(x, z)) return 'Can\'t build on water';
    return null;
  }

  /** Cost & height to flatten a set of tiles; null reason if impossible */
  flattenPlan(tiles: [number, number][]): { h: number; cost: number; reason?: string } {
    const w = this.world;
    const counts = new Map<number, number>();
    let maxH = 0;
    for (const [x, z] of tiles)
      for (const h of w.corners(x, z)) {
        counts.set(h, (counts.get(h) ?? 0) + 1);
        maxH = Math.max(maxH, h);
      }
    // most common height, tie -> higher
    let best = maxH;
    let bc = -1;
    for (const [h, c] of counts) if (c > bc || (c === bc && h > best)) { best = h; bc = c; }
    if (best < w.waterLevel) best = Math.ceil(w.waterLevel);
    let cost = 0;
    const set = new Set(tiles.map(([x, z]) => w.idx(x, z)));
    const corners = new Set<number>();
    for (const [x, z] of tiles) for (const [cx, cz] of [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]]) corners.add(cz * w.csize + cx);
    for (const c of corners) {
      const cx = c % w.csize;
      const cz = Math.floor(c / w.csize);
      const h = w.hv[c];
      if (h === best) continue;
      cost += Math.abs(h - best) * 6;
      // affected neighbour tiles outside the footprint
      for (const [tx, tz] of [[cx - 1, cz - 1], [cx, cz - 1], [cx - 1, cz], [cx, cz]]) {
        if (!w.inBounds(tx, tz)) continue;
        const ti = w.idx(tx, tz);
        if (set.has(ti)) continue;
        if (w.occ[ti] !== 0 || w.pathType[ti]) {
          if (w.pathType[ti] && best <= w.pathH[ti] && !w.pathSlope[ti]) continue;
          return { h: best, cost, reason: 'Leveling would disturb something next to it' };
        }
      }
    }
    return { h: best, cost };
  }

  canPlace(defId: string, x: number, z: number, rot: number): CheckResult {
    const dd = DEF.get(defId);
    if (!dd) return { ok: false, reason: 'Unknown object', cost: 0 };
    if (!this.isUnlocked(defId)) return { ok: false, reason: `Unlocks at level ${unlockLevel(defId)}`, cost: dd.cost };
    const tiles = entityTiles({ x, z, rot, defId });
    const clearOk = dd.kind !== 'tree';
    for (const [tx, tz] of tiles) {
      const r = this.tileFree(tx, tz, false, clearOk);
      if (r) return { ok: false, reason: r, cost: dd.cost };
    }
    let cost = dd.cost + (clearOk ? this.clearTrees(tiles, true) : 0);
    let level: number | undefined;
    const needFlat = dd.kind !== 'tree' && !(dd.kind === 'scenery' && (dd as SceneryDef).quarter);
    if (needFlat && !tiles.every(([tx, tz]) => this.world.isFlat(tx, tz)) || tiles.length > 1) {
      const plan = this.flattenPlan(tiles);
      if (plan.reason) return { ok: false, reason: plan.reason, cost };
      if (needFlat || plan.cost === 0) {
        cost += plan.cost;
        level = plan.h;
      }
    }
    if (dd.kind === 'ride') {
      const rd = dd as RideDef;
      // entrance / exit tiles must be free (or be paths we can replace? no: must be free land)
      const ent = localToWorld(rd, x, z, rot, rd.entrance[0], rd.entrance[1]);
      const ext = localToWorld(rd, x, z, rot, rd.exit[0], rd.exit[1]);
      for (const [px, pz] of [ent, ext]) {
        const r = this.tileFree(px, pz);
        if (r) return { ok: false, reason: 'Entrance/exit: ' + r, cost };
      }
      cost += this.clearTrees([ent, ext], true);
    }
    if ((dd as AnyDef & { tickets?: number }).tickets && !this.ticketsAvailable((dd as SceneryDef).tickets!))
      return { ok: false, reason: `Needs ${(dd as SceneryDef).tickets} Golden Tickets`, cost };
    if (!this.finance.canAfford(cost)) return { ok: false, reason: 'Not enough money', cost };
    return { ok: true, cost, level };
  }

  /** overridden by progression system */
  ticketsAvailable(_n: number) {
    return true;
  }
  spendTickets(_n: number) {}

  private flatten(tiles: [number, number][], h: number) {
    const w = this.world;
    for (const [x, z] of tiles) for (const [cx, cz] of [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]]) w.setCh(cx, cz, h);
  }

  placeObject(defId: string, x: number, z: number, rot: number, opts: { ox?: number; oz?: number; free?: boolean } = {}): Entity | null {
    const chk = this.canPlace(defId, x, z, rot);
    if (!chk.ok && !opts.free) {
      this.toast(chk.reason ?? 'Can\'t build here', 'bad');
      this.events.emit('sound', { id: 'error' });
      return null;
    }
    const dd = def(defId);
    const tiles = entityTiles({ x, z, rot, defId });
    if (dd.kind !== 'tree') {
      this.clearTrees(tiles);
      if (dd.kind === 'ride') {
        const rd = dd as RideDef;
        this.clearTrees([localToWorld(rd, x, z, rot, rd.entrance[0], rd.entrance[1]), localToWorld(rd, x, z, rot, rd.exit[0], rd.exit[1])]);
      }
    }
    if (chk.level !== undefined) this.flatten(tiles, chk.level);
    if (!opts.free) this.finance.spend('construction', chk.cost);
    if ((dd as SceneryDef).tickets && !opts.free) this.spendTickets((dd as SceneryDef).tickets!);
    const id = this.nextId++;
    const baseH = this.world.tileMinH(tiles[0][0], tiles[0][1]);
    const base = { id, defId, x, z, rot, baseH, builtAt: this.clock.t, value: chk.cost };
    let e: Entity;
    if (dd.kind === 'tree') {
      const t: TreeEntity = {
        ...base,
        kind: 'tree',
        species: (dd as SceneryDef).species!,
        variant: this.rng.int(0, 4),
        ox: opts.ox ?? this.rng.range(-0.8, 0.8),
        oz: opts.oz ?? this.rng.range(-0.8, 0.8),
        yaw: this.rng.range(0, Math.PI * 2),
        scale: this.rng.range(0.85, 1.15),
        tint: this.rng.next(),
      };
      e = t;
      this.counters.treesPlanted++;
    } else if (dd.kind === 'scenery') {
      const s: SceneryEntity = { ...base, kind: 'scenery', ox: opts.ox ?? 0, oz: opts.oz ?? 0, variant: this.rng.int(0, 4) };
      e = s;
      this.counters.sceneryPlaced++;
    } else if (dd.kind === 'shop') {
      const sd = dd as ShopDef;
      const s: ShopEntity = {
        ...base,
        kind: 'shop',
        name: this.uniqueName(sd.name),
        prices: defaultShopPrices(sd),
        open: true,
        serving: [],
        stats: { sold: {}, income: 0, stockCost: 0, customers: 0, monthIncome: 0, monthProfit: 0 },
        color: 0,
      };
      e = s;
    } else {
      const rd = dd as RideDef;
      const ent = localToWorld(rd, x, z, rot, rd.entrance[0], rd.entrance[1]);
      const ext = localToWorld(rd, x, z, rot, rd.exit[0], rd.exit[1]);
      const outDir = rotDir(1, rot); // entrance faces away from the ride front
      const r = this.newRide(base, rd, { x: ent[0], z: ent[1], dir: outDir }, { x: ext[0], z: ext[1], dir: outDir });
      e = r;
    }
    this.entities.set(id, e);
    for (const [tx, tz] of tiles) this.world.occ[this.world.idx(tx, tz)] = id;
    if (e.kind === 'ride') this.claimPortals(e);
    this.counters.built[defId] = (this.counters.built[defId] ?? 0) + 1;
    this.events.emit('entityAdded', e);
    this.events.emit('sound', { id: dd.kind === 'tree' || dd.kind === 'scenery' ? 'place_small' : 'place_big' });
    if (dd.kind === 'ride' || dd.kind === 'shop') this.world.pathVersion++;
    return e;
  }

  newRide(base: Omit<RideEntity, 'kind' | 'rideType' | 'name' | 'status' | 'price' | 'entrance' | 'exit' | 'queue' | 'riders' | 'ratings' | 'stats' | 'reliability' | 'inspectEvery' | 'lastInspect' | 'brokenSince' | 'mechanicAssigned' | 'colors' | 'minWait' | 'phase' | 'phaseT' | 'cycleT' | 'themeBonus' | 'hype'>, rd: RideDef, entrance: Portal | null, exit: Portal | null): RideEntity {
    return {
      ...base,
      kind: 'ride',
      rideType: rd.rideType,
      name: this.uniqueName(rd.name),
      status: 'closed',
      price: rd.price,
      entrance,
      exit,
      queue: [],
      riders: [],
      ratings: defaultRideRatings(rd),
      stats: newRideStats(),
      reliability: rd.reliability,
      inspectEvery: 30,
      lastInspect: this.clock.t,
      brokenSince: 0,
      mechanicAssigned: 0,
      colors: { a: 0, b: 0, c: 0 },
      minWait: 12,
      phase: 'idle',
      phaseT: 0,
      cycleT: 0,
      themeBonus: 0,
      hype: 1,
    };
  }

  uniqueName(base: string): string {
    const names = new Set<string>();
    for (const e of this.entities.values()) if (e.kind === 'ride' || e.kind === 'shop') names.add(e.name);
    if (!names.has(base)) return base;
    for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
  }

  claimPortals(r: RideEntity) {
    const w = this.world;
    for (const p of [r.entrance, r.exit]) {
      if (!p || !w.inBounds(p.x, p.z)) continue;
      w.occ[w.idx(p.x, p.z)] = r.id;
    }
    w.pathVersion++;
  }

  releasePortals(r: RideEntity) {
    const w = this.world;
    for (const p of [r.entrance, r.exit]) {
      if (!p || !w.inBounds(p.x, p.z)) continue;
      const i = w.idx(p.x, p.z);
      if (w.occ[i] === r.id) w.occ[i] = 0;
    }
    w.pathVersion++;
  }

  /** Move a ride's entrance or exit to a new tile adjacent to the ride */
  movePortal(r: RideEntity, which: 'entrance' | 'exit', x: number, z: number): boolean {
    const w = this.world;
    const r0 = this.tileFree(x, z);
    if (r0) {
      this.toast(r0, 'bad');
      return false;
    }
    // must be adjacent to a ride tile; facing away from it
    let dir = -1;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d];
      const nz = z + DZ[d];
      if (w.inBounds(nx, nz) && w.occ[w.idx(nx, nz)] === r.id && !this.isPortalTile(r, nx, nz)) dir = (d + 2) & 3;
    }
    if (r.rideType === 'tracked') dir = this.stationAdjacentDir(r, x, z);
    if (dir < 0) {
      this.toast('Must be placed next to the ride', 'bad');
      return false;
    }
    this.releasePortals(r);
    r[which] = { x, z, dir };
    this.claimPortals(r);
    this.events.emit('entityChanged', r);
    return true;
  }

  isPortalTile(r: RideEntity, x: number, z: number) {
    return (r.entrance && r.entrance.x === x && r.entrance.z === z) || (r.exit && r.exit.x === x && r.exit.z === z);
  }

  /** overridden by coaster logic: dir from portal toward path if adjacent to a station tile */
  stationAdjacentDir(_r: RideEntity, _x: number, _z: number): number {
    return -1;
  }

  /** Price of an upgrade for this ride or shop */
  upgradePrice(e: RideEntity | ShopEntity, u: UpgradeDef): number {
    return upgradeCost(u, Math.max(e.value, def(e.defId).cost));
  }

  /** Buy a one-off upgrade for a ride or shop. Returns an error message or null. */
  buyUpgrade(e: RideEntity | ShopEntity, u: UpgradeDef): string | null {
    if (hasUpgrade(e, u.id)) return 'Already installed.';
    if (!this.isUnlocked('upgrade_' + u.id)) return `Unlocks at level ${unlockLevel('upgrade_' + u.id)}.`;
    const cost = this.upgradePrice(e, u);
    if (!this.finance.canAfford(cost)) return 'Not enough money.';
    this.finance.spend('construction', cost);
    e.value += Math.round(cost * 0.5);
    (e.upgrades ??= []).push(u.id);
    if (e.kind === 'ride' && e.ratings.measured) {
      if (u.id === 'lights') e.ratings.excitement = Math.round((e.ratings.excitement + 0.35) * 100) / 100;
      if (u.id === 'comfort') e.ratings.nausea = Math.round(e.ratings.nausea * 0.8 * 100) / 100;
    }
    this.counters.upgrades = (this.counters.upgrades ?? 0) + 1;
    this.addNews(`${e.name} now has ${u.name}.`, 'good', undefined, e.id);
    this.events.emit('entityChanged', e);
    this.events.emit('sound', { id: 'place_small' });
    return null;
  }

  removeEntity(id: number, refund = true) {
    const e = this.entities.get(id);
    if (!e) return;
    const w = this.world;
    for (let i = 0; i < w.occ.length; i++) if (w.occ[i] === id) w.occ[i] = 0;
    if (e.kind === 'ride') this.releasePortals(e);
    this.entities.delete(id);
    if (refund) {
      const back = Math.round(e.value * (e.kind === 'tree' || e.kind === 'scenery' ? 0.5 : 0.6));
      this.finance.earn('refund', back);
    }
    this.events.emit('entityRemoved', e);
    this.events.emit('sound', { id: 'demolish' });
    w.pathVersion++;
  }

  // ------------------------------------------------------------------ paths
  canBuildPath(x: number, z: number, surface: number, queue: boolean, elevH?: number): CheckResult & { h?: number; slope?: number } {
    const w = this.world;
    if (!w.inBounds(x, z)) return { ok: false, reason: 'Outside the map', cost: 0 };
    if (!w.isOwned(x, z)) return { ok: false, reason: 'You don\'t own this land', cost: 0 };
    const i = w.idx(x, z);
    if (w.occ[i] !== 0 && !this.treeAt(x, z)) return { ok: false, reason: 'Something is in the way', cost: 0 };
    const sdef = PATH_SURFACES.find((p) => p.id === surface);
    let cost = (queue ? QUEUE_COST : sdef?.cost ?? 12) + (this.treeAt(x, z) ? 10 : 0);
    let h: number;
    let slope = -1;
    if (elevH !== undefined && elevH > w.tileMaxH(x, z)) {
      h = elevH;
      cost += 25 + (elevH - w.tileMaxH(x, z)) * 4; // supports
    } else {
      const sd = w.slopeDir(x, z);
      if (sd === -2) h = w.tileMinH(x, z);
      else if (sd >= 0) {
        h = w.tileMinH(x, z);
        slope = sd;
      } else {
        // uneven: level it (cost)
        const plan = this.flattenPlan([[x, z]]);
        if (plan.reason) return { ok: false, reason: 'Ground too uneven', cost };
        h = plan.h;
        cost += plan.cost;
      }
      if (h < w.waterLevel) return { ok: false, reason: 'Path would be under water. Raise it into a bridge.', cost };
    }
    const tt = this.trackTiles.get(i);
    if (tt) {
      const top = h + (slope >= 0 ? 1 : 0) + 2.6;
      if (tt.some((t) => t.lo < top)) return { ok: false, reason: 'Not enough headroom under the coaster track', cost };
    }
    if (!this.finance.canAfford(cost)) return { ok: false, reason: 'Not enough money', cost };
    return { ok: true, cost, h, slope };
  }

  buildPath(x: number, z: number, surface: number, queue: boolean, elevH?: number, silent = false): boolean {
    const w = this.world;
    const c = this.canBuildPath(x, z, surface, queue, elevH);
    if (!c.ok) {
      if (!silent) this.toast(c.reason ?? 'Can\'t build path', 'bad');
      return false;
    }
    const i = w.idx(x, z);
    this.clearTrees([[x, z]]);
    const had = w.pathType[i] !== 0;
    if (!w.isFlat(x, z) && c.slope === -1 && (elevH === undefined || elevH <= w.tileMaxH(x, z))) this.flatten([[x, z]], c.h!);
    this.finance.spend('construction', had ? Math.round(c.cost * 0.5) : c.cost);
    w.pathType[i] = surface;
    w.pathQueue[i] = queue ? 1 : 0;
    w.pathH[i] = c.h!;
    w.pathSlope[i] = c.slope ?? -1;
    if (queue) w.addon[i] = Addon.None;
    w.markPathDirty(x, z);
    if (!had) this.counters.pathsBuilt++;
    this.refreshQueues();
    return true;
  }

  removePath(x: number, z: number) {
    const w = this.world;
    if (!w.inBounds(x, z) || !w.isOwned(x, z)) return;
    const i = w.idx(x, z);
    if (!w.pathType[i] || i === this.gateTile) return;
    w.pathType[i] = 0;
    w.pathQueue[i] = 0;
    w.addon[i] = 0;
    w.litter[i] = 0;
    w.vomit[i] = 0;
    w.markPathDirty(x, z);
    this.finance.earn('refund', 4);
    this.refreshQueues();
  }

  setAddon(x: number, z: number, addon: Addon): boolean {
    const w = this.world;
    if (!w.inBounds(x, z)) return false;
    const i = w.idx(x, z);
    if (!w.pathType[i] || w.pathQueue[i]) {
      this.toast('Path furniture must go on a footpath', 'bad');
      return false;
    }
    if (!w.isOwned(x, z)) return false;
    const cost = addon === Addon.Bench ? 50 : addon === Addon.Bin ? 30 : addon === Addon.Lamp ? 40 : 20;
    if (!this.finance.canAfford(cost)) {
      this.toast('Not enough money', 'bad');
      return false;
    }
    this.finance.spend('construction', cost);
    w.addon[i] = addon;
    w.addonBroken[i] = 0;
    w.binFill[i] = 0;
    w.dirtyPaths.add(w.chunkOf(x, z));
    this.events.emit('sound', { id: 'place_small' });
    return true;
  }

  refreshQueues() {
    const w = this.world;
    this.nav.clearQueues();
    for (const r of this.rides) {
      if (!r.entrance) continue;
      const ax = r.entrance.x + DX[r.entrance.dir];
      const az = r.entrance.z + DZ[r.entrance.dir];
      const ai = w.inBounds(ax, az) ? w.idx(ax, az) : -1;
      this.nav.traceQueue(r.id, ai);
    }
  }

  // ------------------------------------------------------------------ terrain
  canEditTerrain(x0: number, z0: number, x1: number, z1: number): string | null {
    const w = this.world;
    for (let z = z0 - 1; z <= z1 + 1; z++)
      for (let x = x0 - 1; x <= x1 + 1; x++) {
        if (!w.inBounds(x, z)) continue;
        const inner = x >= x0 && x <= x1 && z >= z0 && z <= z1;
        const i = w.idx(x, z);
        if (inner && !w.isOwned(x, z)) return 'You don\'t own this land';
        if (inner && (w.occ[i] !== 0 || w.pathType[i])) return 'Clear objects and paths first';
        if (!inner && (w.occ[i] !== 0 || (w.pathType[i] && !w.isElevated(x, z)))) {
          // neighbours share corners: only block if they have something
          const sharesCorner = (x === x0 - 1 || x === x1 + 1 || z === z0 - 1 || z === z1 + 1);
          if (sharesCorner) return 'Something next to this area would be disturbed';
        }
      }
    return null;
  }

  /** mode: raise / lower / level / smooth over tile rect */
  editTerrain(mode: 'raise' | 'lower' | 'level' | 'smooth', x0: number, z0: number, x1: number, z1: number): boolean {
    const w = this.world;
    const r = this.canEditTerrain(x0, z0, x1, z1);
    if (r) {
      this.toast(r, 'bad');
      return false;
    }
    const corners: [number, number][] = [];
    for (let cz = z0; cz <= z1 + 1; cz++) for (let cx = x0; cx <= x1 + 1; cx++) corners.push([cx, cz]);
    let lo = Infinity, hi = -Infinity, sum = 0;
    for (const [cx, cz] of corners) {
      const h = w.ch(cx, cz);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      sum += h;
    }
    const avg = Math.round(sum / corners.length);
    const changes: [number, number, number][] = [];
    for (const [cx, cz] of corners) {
      const h = w.ch(cx, cz);
      let nh = h;
      if (mode === 'raise') nh = h === lo ? h + 1 : h;
      else if (mode === 'lower') nh = h === hi ? h - 1 : h;
      else if (mode === 'level') nh = avg;
      else {
        let s = 0, n = 0;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          const ax = cx + dx, az = cz + dz;
          if (ax < 0 || az < 0 || ax > w.size || az > w.size) continue;
          s += w.ch(ax, az);
          n++;
        }
        nh = Math.round(s / n);
      }
      if (nh !== h) changes.push([cx, cz, nh]);
    }
    let cost = 0;
    for (const [cx, cz, nh] of changes) cost += Math.abs(nh - w.ch(cx, cz)) * 5;
    if (!this.finance.canAfford(cost)) {
      this.toast('Not enough money', 'bad');
      return false;
    }
    this.finance.spend('construction', cost);
    for (const [cx, cz, nh] of changes) w.setCh(cx, cz, nh);
    if (changes.length) {
      this.events.emit('sound', { id: 'dig' });
      this.terrainChanged(x0 - 1, z0 - 1, x1 + 1, z1 + 1);
    }
    return true;
  }

  /** hook: entities sitting on changed terrain (trees) need re-seating */
  terrainChanged(_x0: number, _z0: number, _x1: number, _z1: number) {
    for (const e of this.entities.values()) {
      if (e.kind === 'tree' || e.kind === 'scenery') {
        if (e.x >= _x0 && e.x <= _x1 && e.z >= _z0 && e.z <= _z1) {
          e.baseH = this.world.tileMinH(e.x, e.z);
          this.events.emit('entityChanged', e);
        }
      }
    }
  }

  // ------------------------------------------------------------------ land
  landCost(x: number, z: number) {
    return this.landPrice + Math.round(Math.abs(x - this.world.size / 2) + Math.abs(z - this.world.size / 2)) * 0;
  }

  buyLand(x: number, z: number): boolean {
    const w = this.world;
    if (!w.inBounds(x, z)) return false;
    const i = w.idx(x, z);
    if (w.own[i] !== Own.ForSale) return false;
    const cost = this.landCost(x, z);
    if (!this.finance.canAfford(cost)) {
      this.toast('Not enough money', 'bad');
      return false;
    }
    this.finance.spend('land', cost);
    w.own[i] = Own.Owned;
    this.counters.landBought++;
    return true;
  }

  // ------------------------------------------------------------------ fences
  placeFence(x: number, z: number, d: number, type: number): boolean {
    const w = this.world;
    if (!w.isOwned(x, z)) return false;
    const f = FENCES.find((f) => f.id === type);
    const cost = f?.cost ?? 0;
    if (type && !this.finance.canAfford(cost)) {
      this.toast('Not enough money', 'bad');
      return false;
    }
    if (type) this.finance.spend('construction', cost);
    w.setFence(x, z, d, type);
    const nx = x + DX[d];
    const nz = z + DZ[d];
    if (w.inBounds(nx, nz)) w.setFence(nx, nz, (d + 2) & 3, 0);
    return true;
  }

  // ------------------------------------------------------------------ park value
  parkValue(): number {
    let v = 0;
    for (const e of this.entities.values()) {
      if (e.kind === 'ride') v += e.value * 1.4 * Math.max(0.6, 1 - (this.clock.t - e.builtAt) / (480 * 36 * 4));
      else v += e.value;
    }
    return Math.round(v);
  }

  // ------------------------------------------------------------------ update
  update(dt: number) {
    this.clock.t += dt;
    const day = this.clock.dayIndex;
    if (day !== this.lastDay) {
      if (this.lastDay >= 0) for (const s of this.systems) s.daily?.();
      this.lastDay = day;
    }
    const month = this.clock.monthIndex;
    if (month !== this.lastMonth) {
      if (this.lastMonth >= 0) for (const s of this.systems) s.monthly?.();
      this.lastMonth = month;
    }
    for (const s of this.systems) s.update(dt);
  }

  coasterStyle(id: string) {
    return COASTER.get(id)!;
  }
}

export { TILE };
