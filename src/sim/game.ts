/**
 * GameSim: wires all simulation systems together; new game setup; save/load.
 */
import { Fireworks } from './fireworks';
import { Park } from './park';
import { GuestSystem, Guest } from './guests';
import { RideSystem } from './rides';
import { ShopSystem } from './shops';
import { StaffSystem, Staff } from './staff';
import { Weather } from './weather';
import { RatingSystem, SceneryGrid, Marketing, Awards } from './management';
import { Progression, ActiveQuest } from './progression';
import { CoasterBuilder } from './coasterBuild';
import { generateMap, MapStyle, MapGenResult } from './mapgen';

import { SCENARIOS, ScenarioDef } from '../data/scenarios';
import { MONTHS_SHORT } from './clock';
import { Finance } from './finance';
import { STORY, QuestDef } from '../data/story';
import { Entity } from './entities';

export interface NewGameOptions {
  mode: 'story' | 'sandbox' | 'scenario';
  style?: MapStyle;
  seed?: number;
  scenarioId?: string;
  unlimitedMoney?: boolean;
  allUnlocked?: boolean;
  name?: string;
}

export interface ScenarioState {
  def: ScenarioDef;
  progress: number[];
  result: 'playing' | 'won' | 'lost';
}

export const SAVE_VERSION = 1;

export class GameSim {
  park: Park;
  guests: GuestSystem;
  rides: RideSystem;
  shops: ShopSystem;
  staff: StaffSystem;
  weather: Weather;
  rating: RatingSystem;
  scenery: SceneryGrid;
  marketing: Marketing;
  awards: Awards;
  prog: Progression;
  builder: CoasterBuilder;
  fireworks: Fireworks;
  gen: MapGenResult | null = null;
  scenario: ScenarioState | null = null;
  onScenarioEnd?: (s: ScenarioState) => void;
  private themeT = 0;

  constructor(seed: number) {
    const p = (this.park = new Park(seed));
    this.guests = new GuestSystem(p);
    this.rides = new RideSystem(p, this.guests);
    this.shops = new ShopSystem(p, this.guests);
    this.staff = new StaffSystem(p, this.guests, this.rides);
    this.weather = new Weather(p);
    this.rating = new RatingSystem(p, this.guests);
    this.scenery = new SceneryGrid(p);
    this.marketing = new Marketing(p, this.guests);
    this.awards = new Awards(p, this.rating, this.guests);
    this.prog = new Progression(p, this.guests, this.staff, this.rating, this.rides, this.weather, this.marketing);
    this.builder = new CoasterBuilder(p, this.rides);
    this.fireworks = new Fireworks(p, this.guests, this.weather);
    // cross references used via (park as any)
    Object.assign(p as any, {
      weather: this.weather,
      rating: this.rating,
      prog: this.prog,
      awards: this.awards,
      sceneryAt: (t: number) => this.scenery.at(t),
      gardenNeedingWater: (from: number, ok: (t: number) => boolean) => this.scenery.gardenNeedingWater(from, ok),
      waterGardensNear: (t: number) => this.scenery.waterNear(t),
    });
    p.events.on('entityRemoved', (e) => {
      if (e.kind === 'ride') {
        this.guests.rideRemoved(e);
        if (e.rideType === 'tracked') this.builder.removeCoaster(e);
        this.rides.rt.delete(e.id);
        p.refreshQueues();
      }
      if (e.kind === 'shop') {
        for (const id of e.serving) {
          const g = this.guests.map.get(id);
          if (g) g.state = 'walking';
        }
      }
    });
    p.events.on('entityAdded', (e) => {
      if (e.kind === 'ride') p.refreshQueues();
    });
    p.events.on('entityChanged', (e) => {
      if (e.kind === 'ride') p.refreshQueues();
    });
    const self = this;
    p.systems = [
      this.weather,
      { update: () => (self.rides.storm = self.weather.kind === 'storm') },
      this.fireworks,
      this.guests,
      this.rides,
      this.shops,
      this.staff,
      this.rating,
      this.marketing,
      this.awards,
      {
        update(dt: number) {
          self.themeT -= dt;
          if (self.themeT <= 0) {
            self.themeT = 10;
            self.rides.updateThemeBonus((t) => self.scenery.at(t));
          }
          p.counters.peakGuests = Math.max(p.counters.peakGuests, self.guests.count);
          self.updateScenario();
        },
        daily() {
          self.scenery.daily(self.weather.raining);
        },
        monthly() {
          const c = p.clock;
          const prevMonth = (c.monthIndex - 1 + 1200) % 12;
          const yr = Math.floor((c.monthIndex - 1) / 12) + 1;
          p.finance.closeMonth(`${MONTHS_SHORT[prevMonth]} Y${yr}`, self.guests.count, self.rating.value, p.parkValue());
          const h = p.finance.history[p.finance.history.length - 1];
          const profit = Finance.totalIncome(h.values) - Finance.totalExpense(h.values);
          p.addNews(`Monthly report: ${profit >= 0 ? 'profit' : 'loss'} of $${Math.abs(Math.round(profit)).toLocaleString()}.`, profit >= 0 ? 'good' : 'bad');
        },
      },
      this.prog,
    ];
    // daily hooks on systems that implement daily()
  }

  /** daily hooks: systems with daily() get called by Park.update automatically */

  newGame(opt: NewGameOptions) {
    const p = this.park;
    const sc = opt.scenarioId ? SCENARIOS.find((s) => s.id === opt.scenarioId) : undefined;
    const style: MapStyle = sc?.style ?? opt.style ?? 'meadow';
    const seed = sc?.seed ?? opt.seed ?? Math.floor(Math.random() * 1e6);
    p.seed = seed;
    p.mapStyle = style;
    p.mode = opt.mode;
    p.scenarioId = sc?.id ?? '';
    p.name = opt.name ?? (sc ? sc.name : opt.mode === 'story' ? 'Bramblewood Park' : 'My Park');
    this.gen = generateMap(p.world, { style, seed, ownedFraction: sc?.ownedFraction ?? (opt.mode === 'story' ? 0.32 : 0.45), ownedTreeFactor: opt.mode === 'story' ? 0.12 : 0.2 });
    p.setupEntrance();
    // trees from generation become entities (only on map tiles)
    for (const t of this.gen.trees) {
      const x = Math.floor(t.x);
      const z = Math.floor(t.z);
      if (!p.world.inBounds(x, z) || p.world.occ[p.world.idx(x, z)] || p.world.pathType[p.world.idx(x, z)]) continue;
      const defId = 'tree_' + t.species;
      const id = p.nextId++;
      p.entities.set(id, {
        id, kind: 'tree', defId, x, z, rot: 0, baseH: p.world.tileMinH(x, z), builtAt: 0, value: 20,
        species: t.species, variant: p.rng.int(0, 4), ox: (t.x - x - 0.5) * 4, oz: (t.z - z - 0.5) * 4,
        yaw: p.rng.range(0, 6.28), scale: p.rng.range(0.85, 1.15), tint: p.rng.next(),
      });
      p.world.occ[p.world.idx(x, z)] = id;
    }
    this.scenery.rebuild();
    if (sc) {
      p.finance.money = sc.money;
      p.finance.loan = sc.loan;
      p.finance.maxLoan = sc.maxLoan;
      this.weather.rainBias = sc.rainBias ?? 0;
      if (sc.landPrice) p.landPrice = sc.landPrice;
      this.prog.level = sc.startLevel;
      p.playerLevel = sc.startLevel;
      this.scenario = { def: sc, progress: sc.objectives.map(() => 0), result: 'playing' };
    } else if (opt.mode === 'sandbox') {
      p.finance.money = 50000;
      p.finance.loan = 0;
      p.finance.maxLoan = 100000;
      p.finance.unlimited = !!opt.unlimitedMoney;
      p.allUnlocked = !!opt.allUnlocked;
      if (p.allUnlocked) {
        this.prog.level = 30;
        p.playerLevel = 30;
      }
    } else {
      p.finance.money = 12000;
      p.finance.loan = 10000;
      p.finance.maxLoan = 40000;
      this.prog.startStory();
    }
    p.clock.t = 0;
    p.clock.startHour = 10;
    this.rating.compute();
    this.rating.value = Math.round(this.rating.breakdown.reduce((a, b) => a + b.value, 0));
    this.prog.newDailies();
    p.addNews(`Welcome to ${p.name}!`, 'info');
  }

  private updateScenario() {
    const s = this.scenario;
    if (!s || s.result !== 'playing') return;
    const fake: ActiveQuest = {
      def: { id: 'scenario', title: s.def.name, giver: 'mabel', intro: [], objectives: s.def.objectives, rewards: {} },
      kind: 'story',
      progress: s.progress,
      baseline: { swept: 0, land: 0, total_guests: 0, scenery: 0, trees: 0 },
      done: false,
      claimed: false,
      startedAt: 0,
    };
    let all = true;
    s.def.objectives.forEach((o, i) => {
      s.progress[i] = this.prog.evalObjective(o, fake);
      if (s.progress[i] < this.prog.objectiveTarget(o)) all = false;
    });
    if (all) {
      s.result = 'won';
      this.prog.addTickets(15);
      this.prog.addXp(3000, 'Scenario complete');
      this.park.addNews(`Scenario complete! You conquered ${s.def.name}!`, 'award');
      this.onScenarioEnd?.(s);
    } else if (this.park.clock.monthsElapsed >= s.def.months) {
      s.result = 'lost';
      this.park.addNews(`Time is up. The objectives for ${s.def.name} were not met.`, 'bad');
      this.onScenarioEnd?.(s);
    }
  }

  tick(dt: number) {
    this.park.update(dt);
  }

  // ------------------------------------------------------------------ save / load
  serialize(): object {
    const p = this.park;
    const w = p.world;
    const b64 = (a: ArrayBufferView) => {
      const u8 = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
      let s = '';
      for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      return btoa(s);
    };
    const ents: Entity[] = [...p.entities.values()];
    const qs = (q: ActiveQuest | null) => q && { def: q.def, kind: q.kind, progress: q.progress, baseline: q.baseline, done: q.done, claimed: q.claimed, startedAt: q.startedAt };
    return {
      v: SAVE_VERSION,
      meta: { name: p.name, mode: p.mode, scenarioId: p.scenarioId, date: p.clock.dateString(), guests: this.guests.count, money: p.finance.money, level: this.prog.level, savedAt: Date.now() },
      park: {
        seed: p.seed, mapStyle: p.mapStyle, name: p.name, mode: p.mode, scenarioId: p.scenarioId,
        entranceFee: p.entranceFee, payPerRide: p.payPerRide, open: p.open, nextId: p.nextId,
        counters: p.counters, news: p.news.slice(0, 40), allUnlocked: p.allUnlocked, landPrice: p.landPrice,
        roadEnd: p.roadEnd, gateTile: p.gateTile,
      },
      world: {
        size: w.size, waterLevel: w.waterLevel, parkEntrance: w.parkEntrance,
        hv: b64(w.hv), own: b64(w.own), surface: b64(w.surface), pathType: b64(w.pathType), pathQueue: b64(w.pathQueue),
        pathH: b64(w.pathH), pathSlope: b64(w.pathSlope), addon: b64(w.addon), addonBroken: b64(w.addonBroken),
        litter: b64(w.litter), vomit: b64(w.vomit), binFill: b64(w.binFill), occ: b64(w.occ), fence: b64(w.fence),
      },
      clock: { t: p.clock.t, startMonth: p.clock.startMonth, startHour: p.clock.startHour },
      finance: { money: p.finance.money, loan: p.finance.loan, maxLoan: p.finance.maxLoan, interestRate: p.finance.interestRate, unlimited: p.finance.unlimited, current: p.finance.current, history: p.finance.history, lifetimeIncome: p.finance.lifetimeIncome },
      entities: ents,
      trackTiles: [...p.trackTiles.entries()],
      guests: { list: this.guests.list.filter((g) => g.state !== 'gone'), nextId: this.guests.nextId },
      staff: { list: this.staff.list, nextId: this.staff.nextId },
      weather: { kind: this.weather.kind, temperature: this.weather.temperature, cloud: this.weather.cloud, overcast: this.weather.overcast, rain: this.weather.rain, forcedSun: this.weather.forcedSun, rainBias: this.weather.rainBias },
      rating: { value: this.rating.value, history: this.rating.history },
      scenery: { water: [...this.scenery.water.entries()] },
      marketing: { active: this.marketing.active },
      fireworks: this.fireworks.serialize(),
      awards: { won: this.awards.won },
      prog: {
        level: this.prog.level, xp: this.prog.xp, tickets: this.prog.tickets, storyIndex: this.prog.storyIndex, storyDone: this.prog.storyDone,
        story: qs(this.prog.story), side: this.prog.side.map(qs), dailies: this.prog.dailies.map(qs), dailyBonusClaimed: this.prog.dailyBonusClaimed,
        completed: [...this.prog.completed], achievements: [...this.prog.achievements], boostTimers: this.prog.boostTimers,
      },
      scenario: this.scenario && { id: this.scenario.def.id, progress: this.scenario.progress, result: this.scenario.result },
    };
  }

  static deserialize(data: any): GameSim {
    const g = new GameSim(data.park.seed);
    const p = g.park;
    const w = p.world;
    const unb64 = <T extends ArrayBufferView>(s: string, C: { new (b: ArrayBuffer): T }) => {
      const bin = atob(s);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return new C(u8.buffer);
    };
    const W = data.world;
    w.waterLevel = W.waterLevel;
    w.parkEntrance = W.parkEntrance;
    w.hv.set(unb64(W.hv, Int16Array));
    w.own.set(unb64(W.own, Uint8Array));
    w.surface.set(unb64(W.surface, Uint8Array));
    w.pathType.set(unb64(W.pathType, Uint8Array));
    w.pathQueue.set(unb64(W.pathQueue, Uint8Array));
    w.pathH.set(unb64(W.pathH, Int16Array));
    w.pathSlope.set(unb64(W.pathSlope, Int8Array));
    w.addon.set(unb64(W.addon, Uint8Array));
    w.addonBroken.set(unb64(W.addonBroken, Uint8Array));
    w.litter.set(unb64(W.litter, Uint8Array));
    w.vomit.set(unb64(W.vomit, Uint8Array));
    w.binFill.set(unb64(W.binFill, Uint8Array));
    w.occ.set(unb64(W.occ, Int32Array));
    w.fence.set(unb64(W.fence, Uint8Array));
    w.pathVersion++;
    const P = data.park;
    Object.assign(p, {
      mapStyle: P.mapStyle, name: P.name, mode: P.mode, scenarioId: P.scenarioId, entranceFee: P.entranceFee,
      payPerRide: P.payPerRide, open: P.open, nextId: P.nextId, counters: P.counters, news: P.news, allUnlocked: P.allUnlocked,
      landPrice: P.landPrice, roadEnd: P.roadEnd, gateTile: P.gateTile,
    });
    Object.assign(p.clock, data.clock);
    Object.assign(p.finance, data.finance);
    for (const e of data.entities as Entity[]) p.entities.set(e.id, e);
    p.trackTiles = new Map(data.trackTiles);
    g.guests.nextId = data.guests.nextId;
    for (const gu of data.guests.list as Guest[]) {
      if (gu.state === 'riding') gu.state = 'walking';
      if (gu.state === 'shopping') gu.state = 'walking';
      g.guests.list.push(gu);
      g.guests.map.set(gu.id, gu);
    }
    // ride riders/serving lists reference guests that are now walking
    for (const e of p.entities.values()) {
      if (e.kind === 'ride') {
        e.riders = [];
        e.phase = 'idle';
        e.queue = e.queue.filter((id) => g.guests.map.get(id)?.state === 'queuing');
        if (e.rideType === 'tracked') g.rides.resetCoaster(e);
      }
      if (e.kind === 'shop') e.serving = [];
    }
    g.staff.nextId = data.staff.nextId;
    for (const s of data.staff.list as Staff[]) g.staff.list.push(s);
    Object.assign(g.weather, data.weather);
    g.rating.value = data.rating.value;
    g.rating.history = data.rating.history;
    g.scenery.water = new Map(data.scenery.water);
    g.scenery.rebuild();
    g.marketing.active = data.marketing.active;
    g.fireworks.load(data.fireworks);
    g.awards.won = data.awards.won;
    const pr = data.prog;
    const aq = (x: any): ActiveQuest | null => {
      if (!x) return null;
      // story quests: re-link to current definition text (in case of updates)
      const def: QuestDef = x.kind === 'story' ? STORY.find((s) => s.id === x.def.id) ?? x.def : x.def;
      return { ...x, def };
    };
    Object.assign(g.prog, {
      level: pr.level, xp: pr.xp, tickets: pr.tickets, storyIndex: pr.storyIndex, storyDone: pr.storyDone,
      story: aq(pr.story), side: pr.side.map(aq), dailies: pr.dailies.map(aq), dailyBonusClaimed: pr.dailyBonusClaimed,
      completed: new Set(pr.completed), achievements: new Set(pr.achievements), boostTimers: pr.boostTimers,
    });
    p.playerLevel = pr.level;
    if (data.scenario) {
      const def = SCENARIOS.find((s) => s.id === data.scenario.id)!;
      g.scenario = { def, progress: data.scenario.progress, result: data.scenario.result };
    }
    g.marketing.apply();
    g.prog.applyBoosts();
    p.refreshQueues();

    return g;
  }
}
