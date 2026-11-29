/**
 * Player progression: XP & levels, Golden Tickets, story quests, side quests, daily tasks,
 * achievements and boosts.
 */
import type { Park } from './park';
import type { GuestSystem } from './guests';
import type { StaffSystem } from './staff';
import type { RatingSystem, Marketing } from './management';
import type { RideSystem } from './rides';
import type { Weather } from './weather';
import {
  STORY, QuestDef, Objective, Rewards, DialogLine, PROLOGUE, SIDE_TEMPLATES, DAILY_TEMPLATES, ACHIEVEMENTS,
  xpForLevel, MAX_LEVEL, CHAPTERS, BOOSTS, CharId,
} from '../data/story';
import { ALL_DEFS, unlockLevel, ITEMS, COASTERS, UNLOCK_LEVEL } from '../data/defs';
import { Addon } from './world';
import { Finance } from './finance';

export interface ActiveQuest {
  def: QuestDef;
  kind: 'story' | 'side' | 'daily';
  progress: number[];
  baseline: Record<string, number>;
  done: boolean;
  claimed: boolean;
  startedAt: number;
}

export interface LevelUpInfo {
  level: number;
  unlocks: { id: string; name: string }[];
  rewards: Rewards;
}

export class Progression {
  level = 1;
  xp = 0;
  tickets = 5;
  story: ActiveQuest | null = null;
  storyIndex = 0;
  storyDone = false;
  side: ActiveQuest[] = [];
  dailies: ActiveQuest[] = [];
  dailyBonusClaimed = false;
  completed = new Set<string>();
  achievements = new Set<string>();
  dialogQueue: { lines: DialogLine[]; title?: string; onClose?: () => void }[] = [];
  levelUps: LevelUpInfo[] = [];
  /** notifications for UI */
  onChange?: () => void;
  onAchievement?: (id: string) => void;
  onQuestComplete?: (q: ActiveQuest) => void;
  boostTimers: Record<string, number> = {};
  enabled = true;
  private evalT = 0;
  private sideSerial = 1;

  constructor(
    private park: Park,
    private guests: GuestSystem,
    private staff: StaffSystem,
    private rating: RatingSystem,
    private rides: RideSystem,
    private weather: Weather,
    private marketing: Marketing,
  ) {
    park.ticketsAvailable = (n) => this.tickets >= n;
    park.spendTickets = (n) => {
      this.tickets -= n;
      this.onChange?.();
    };
    park.events.on('entityAdded', (e) => {
      if (e.kind === 'ride') this.addXp(e.rideType === 'tracked' ? 40 : 60, 'Built ' + e.name);
      else if (e.kind === 'shop') this.addXp(25, 'Built ' + e.name);
      else this.addXp(e.kind === 'tree' ? 2 : 4);
    });
  }

  get xpToNext() {
    return xpForLevel(this.level);
  }

  get chapter(): number {
    return this.story?.def.chapter ?? (this.storyDone ? CHAPTERS.length : 1);
  }

  addXp(n: number, _reason?: string) {
    if (!this.enabled || n <= 0) return;
    if (this.level >= MAX_LEVEL) return;
    this.xp += Math.round(n);
    while (this.level < MAX_LEVEL && this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level++;
      this.park.playerLevel = this.level;
      const unlocks = ALL_DEFS.filter((d) => unlockLevel(d.id) === this.level).map((d) => ({ id: d.id, name: d.name }));
      for (const c of COASTERS) if ((UNLOCK_LEVEL['coaster_' + c.id] ?? 1) === this.level) unlocks.push({ id: 'coaster_' + c.id, name: c.name });
      const feat: Record<string, string> = { feature_loop: 'Vertical loops', feature_booster: 'Launch boosters', feature_helix: 'Helix track', feature_banked: 'Banked turns', feature_steep: 'Steep drops' };
      for (const [k, v] of Object.entries(feat)) if (UNLOCK_LEVEL[k] === this.level) unlocks.push({ id: k, name: v });
      const rewards: Rewards = { cash: 250 * this.level, tickets: this.level % 5 === 0 ? 5 : 2 };
      this.park.finance.grant(rewards.cash!);
      this.tickets += rewards.tickets!;
      this.levelUps.push({ level: this.level, unlocks, rewards });
      this.park.addNews(`Level up! You reached level ${this.level}.`, 'level');
      this.park.events.emit('sound', { id: 'levelup' });
    }
    if (this.level >= MAX_LEVEL) this.xp = 0;
    this.onChange?.();
  }

  addTickets(n: number) {
    this.tickets += n;
    this.onChange?.();
  }

  hasFeature(f: string) {
    return this.park.allUnlocked || this.level >= unlockLevel(f);
  }

  // ------------------------------------------------------------------ quests
  startStory() {
    this.dialogQueue.push({ lines: PROLOGUE, title: 'Prologue' });
    this.storyIndex = 0;
    this.beginStoryQuest();
  }

  private beginStoryQuest() {
    const d = STORY[this.storyIndex];
    if (!d) {
      this.story = null;
      this.storyDone = true;
      this.unlockAchievement('story');
      return;
    }
    const prevChapter = this.storyIndex > 0 ? STORY[this.storyIndex - 1].chapter : 0;
    const title = d.chapter !== prevChapter ? `Chapter ${d.chapter}: ${CHAPTERS[d.chapter! - 1].title}` : d.title;
    this.story = this.makeActive(d, 'story');
    this.dialogQueue.push({ lines: d.intro, title });
    this.onChange?.();
  }

  private makeActive(d: QuestDef, kind: ActiveQuest['kind']): ActiveQuest {
    const p = this.park;
    const c = p.counters;
    const baseline: Record<string, number> = {
      swept: c.litterSwept,
      land: c.landBought,
      total_guests: c.totalGuests,
      scenery: this.sceneryCount(),
      trees: c.treesPlanted,
    };
    for (const o of d.objectives) {
      if (o.type === 'sell') baseline['sell:' + o.param] = this.soldCount(o.param!);
      if (o.type === 'riders') baseline['riders:' + o.param] = this.riderCount(o.param!);
    }
    if (kind === 'story') {
      // story quests measure from zero for counts that are cumulative states
      baseline.land = c.landBought - 0;
    }
    return { def: d, kind, progress: d.objectives.map(() => 0), baseline, done: false, claimed: false, startedAt: p.clock.t };
  }

  private soldCount(param: string): number {
    const s = this.park.counters.sold;
    if (param === 'drinks') return Object.entries(s).filter(([k]) => ITEMS[k]?.kind === 'drink').reduce((a, [, v]) => a + v, 0);
    if (param === 'food') return Object.entries(s).filter(([k]) => ITEMS[k]?.kind === 'food').reduce((a, [, v]) => a + v, 0);
    return s[param] ?? 0;
  }

  private riderCount(param: string): number {
    const r = this.park.counters.riders;
    if (param === 'any') return Object.values(r).reduce((a, v) => a + v, 0);
    if (param === 'coaster') return Object.entries(r).filter(([k]) => k.startsWith('coaster_')).reduce((a, [, v]) => a + v, 0);
    return r[param] ?? 0;
  }

  private sceneryCount(): number {
    let n = 0;
    for (const e of this.park.entities.values()) if (e.kind === 'scenery' || e.kind === 'tree') n++;
    return n;
  }

  private lampCount(): number {
    const w = this.park.world;
    let n = 0;
    for (let i = 0; i < w.addon.length; i++) if (w.addon[i] === Addon.Lamp && w.pathType[i]) n++;
    for (const e of this.park.entities.values()) if (e.defId === 'lamppost' || e.defId === 'tiki') n++;
    return n;
  }

  evalObjective(o: Objective, q: ActiveQuest): number {
    const p = this.park;
    const c = p.counters;
    const delta = q.kind !== 'story';
    switch (o.type) {
      case 'path': return c.pathsBuilt;
      case 'build': {
        let n = 0;
        for (const e of p.entities.values()) if (e.defId === o.param) n++;
        return n;
      }
      case 'build_kind': {
        let n = 0;
        for (const e of p.entities.values()) if (e.kind === o.param) n++;
        return n;
      }
      case 'rides_total': return p.rides.length;
      case 'open_rides': return p.rides.filter((r) => r.status === 'open').length;
      case 'guests': return this.guests.count;
      case 'total_guests': return o.param === 'delta' || delta ? c.totalGuests - q.baseline.total_guests : c.totalGuests;
      case 'rating': return this.rating.value;
      case 'stars': return this.rating.stars;
      case 'cash': return p.finance.money;
      case 'month_income': {
        const cur = Finance.totalIncome(p.finance.current);
        const last = p.finance.history.length ? Finance.totalIncome(p.finance.history[p.finance.history.length - 1].values) : 0;
        return Math.max(cur, q.startedAt < p.clock.t - 1 ? last : 0);
      }
      case 'staff': return this.staff.list.filter((s) => s.type === o.param).length;
      case 'coaster_built': return p.rides.filter((r) => r.rideType === 'tracked' && r.ratings.measured).length;
      case 'coaster_excitement': return Math.max(0, ...p.rides.filter((r) => r.rideType === 'tracked' && r.ratings.measured).map((r) => r.ratings.excitement));
      case 'coaster_inversion': return p.rides.filter((r) => r.rideType === 'tracked' && r.ratings.measured && (r.stats.inversions ?? 0) > 0).length;
      case 'happiness': return this.guests.count >= 30 ? this.guests.averageHappiness() : 0;
      case 'sell': return this.soldCount(o.param!) - (q.baseline['sell:' + o.param] ?? 0);
      case 'riders': return this.riderCount(o.param!) - (q.baseline['riders:' + o.param] ?? 0);
      case 'land': return c.landBought - (delta ? q.baseline.land : 0);
      case 'lamps': return this.lampCount();
      case 'night_guests': {
        const h = p.clock.hour;
        return h >= 20 || h < 4 ? this.guests.count : 0;
      }
      case 'loan': return p.finance.loan <= o.target ? 1 : 0;
      case 'park_value': return p.parkValue();
      case 'clean': return this.guests.count >= 150 && this.rating.litterTiles + this.rating.vomitTiles <= o.target ? 1 : 0;
      case 'scenery': return o.param === 'delta' || delta ? this.sceneryCount() - q.baseline.scenery : this.sceneryCount();
      case 'trees': return c.treesPlanted - q.baseline.trees;
      case 'marketing': return this.marketing.active.length;
      case 'level': return this.level;
      case 'swept': return c.litterSwept - q.baseline.swept;
    }
    return 0;
  }

  objectiveTarget(o: Objective): number {
    if (o.type === 'loan' || o.type === 'clean') return 1;
    return o.target;
  }

  private evalQuest(q: ActiveQuest) {
    if (q.done) return;
    let all = true;
    q.def.objectives.forEach((o, i) => {
      const v = this.evalObjective(o, q);
      q.progress[i] = Math.max(q.kind === 'story' ? 0 : q.progress[i], v);
      if (q.progress[i] < this.objectiveTarget(o)) all = false;
    });
    if (all) {
      q.done = true;
      this.park.events.emit('sound', { id: 'quest' });
      this.onQuestComplete?.(q);
      if (q.kind === 'story') this.claim(q);
    }
  }

  claim(q: ActiveQuest) {
    if (q.claimed || !q.done) return;
    q.claimed = true;
    const r = q.def.rewards;
    if (r.cash) this.park.finance.grant(r.cash);
    if (r.tickets) this.tickets += r.tickets;
    this.completed.add(q.def.id);
    this.park.addNews(`Quest complete: ${q.def.title}`, 'quest');
    if (r.xp) this.addXp(r.xp, 'Quest: ' + q.def.title);
    if (q.kind === 'story') {
      if (q.def.outro) this.dialogQueue.push({ lines: q.def.outro, title: q.def.title });
      this.storyIndex++;
      this.beginStoryQuest();
    } else if (q.kind === 'side') {
      this.side = this.side.filter((s) => s !== q);
      this.refillSide();
    } else {
      // daily stays listed as claimed
      if (this.dailies.length && this.dailies.every((d) => d.claimed) && !this.dailyBonusClaimed) {
        this.dailyBonusClaimed = true;
        this.tickets += 2;
        this.park.toast('All daily tasks complete! +2 Golden Tickets', 'good');
      }
    }
    this.onChange?.();
  }

  private ctx() {
    const foods = new Set<string>();
    for (const s of this.park.shops) for (const it of Object.keys(s.prices)) if (ITEMS[it].kind === 'food') foods.add(it);
    const rides = new Set<string>();
    for (const r of this.park.rides) rides.add(r.rideType === 'tracked' ? 'coaster' : r.defId);
    return { foods: [...foods], rides: [...rides] };
  }

  refillSide() {
    if (this.level < 3) return;
    const ctx = this.ctx();
    let guard = 0;
    while (this.side.length < 3 && guard++ < 20) {
      const t = SIDE_TEMPLATES[Math.floor(Math.random() * SIDE_TEMPLATES.length)];
      if (this.side.some((s) => s.def.id.startsWith(t.id))) continue;
      const m = t.make(this.level, ctx);
      if (!m) continue;
      const d: QuestDef = { id: `${t.id}#${this.sideSerial++}`, title: t.title, giver: t.giver, intro: [], objectives: m.objectives, rewards: m.rewards };
      this.side.push(this.makeActive(d, 'side'));
    }
  }

  newDailies() {
    const ctx = this.ctx();
    this.dailies = [];
    this.dailyBonusClaimed = false;
    const pool = [...DAILY_TEMPLATES].sort(() => Math.random() - 0.5);
    for (const t of pool) {
      if (this.dailies.length >= 3) break;
      const m = t.make(this.level, ctx);
      if (!m) continue;
      const d: QuestDef = { id: `${t.id}@${this.park.clock.dayIndex}`, title: t.title, giver: t.giver as CharId, intro: [], objectives: m.objectives, rewards: m.rewards };
      this.dailies.push(this.makeActive(d, 'daily'));
    }
    this.onChange?.();
  }

  // ------------------------------------------------------------------ achievements
  unlockAchievement(id: string) {
    if (this.achievements.has(id)) return;
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (!a) return;
    this.achievements.add(id);
    this.tickets += a.tickets;
    this.addXp(100, 'Achievement');
    this.park.addNews(`Achievement unlocked: ${a.name}`, 'award');
    this.park.events.emit('sound', { id: 'achievement' });
    this.onAchievement?.(id);
    this.onChange?.();
  }

  private checkAchievements() {
    const p = this.park;
    const n = this.guests.count;
    const chk = (id: string, cond: boolean) => cond && this.unlockAchievement(id);
    chk('first_ride', p.rides.some((r) => r.status === 'open'));
    const coasters = p.rides.filter((r) => r.rideType === 'tracked' && r.ratings.measured);
    chk('first_coaster', coasters.length > 0);
    chk('looper', coasters.some((r) => (r.stats.inversions ?? 0) > 0));
    chk('speed', coasters.some((r) => (r.stats.maxSpeed ?? 0) * 3.6 >= 90));
    chk('airtime', coasters.some((r) => (r.stats.airtime ?? 0) >= 3));
    chk('guests_100', n >= 100);
    chk('guests_500', n >= 500);
    chk('guests_1000', n >= 1000);
    chk('total_10k', p.counters.totalGuests >= 10000);
    chk('cash_50k', p.finance.money >= 50000 && !p.finance.unlimited);
    chk('cash_250k', p.finance.money >= 250000 && !p.finance.unlimited);
    chk('stars_3', this.rating.stars >= 3);
    chk('stars_5', this.rating.stars >= 5);
    chk('rides_10', p.rides.length >= 10);
    chk('rides_20', p.rides.length >= 20);
    chk('trees_100', p.counters.treesPlanted >= 100);
    chk('scenery_300', this.sceneryCount() >= 300);
    chk('staff_10', this.staff.list.length >= 10);
    chk('clean', n >= 300 && this.rating.litterTiles === 0 && this.rating.vomitTiles === 0);
    const h = p.clock.hour;
    chk('night', (h >= 21 || h < 4) && n >= 200);
    chk('happy', n >= 300 && this.guests.averageHappiness() >= 85);
    chk('land', p.counters.landBought >= 200);
    chk('level_10', this.level >= 10);
    chk('level_20', this.level >= 20);
    chk('level_30', this.level >= 30);
    chk('award', ((p as any).awards?.won ?? []).some((a: { bad?: boolean }) => !a.bad));
  }

  // ------------------------------------------------------------------ boosts
  useBoost(id: string): boolean {
    const b = BOOSTS.find((x) => x.id === id);
    if (!b) return false;
    if (this.tickets < b.tickets) {
      this.park.toast(`You need ${b.tickets} Golden Tickets`, 'bad');
      return false;
    }
    this.tickets -= b.tickets;
    const p = this.park;
    switch (id) {
      case 'repair':
        for (const r of p.rides) if (r.status === 'broken') this.rides.repaired(r);
        break;
      case 'sun':
        this.weather.forcedSun = 3;
        this.weather.kind = 'sunny';
        break;
      case 'blitz':
        this.boostTimers.blitz = 2;
        break;
      case 'cash':
        p.finance.grant(5000);
        break;
      case 'celebrity':
        this.boostTimers.celebrity = 1;
        for (const g of this.guests.list) if (g.inPark) g.happiness = Math.min(100, g.happiness + 15);
        break;
    }
    this.applyBoosts();
    p.addNews(`Boost activated: ${b.name}`, 'good');
    p.events.emit('sound', { id: 'boost' });
    this.onChange?.();
    return true;
  }

  applyBoosts() {
    let mult = 1;
    if (this.boostTimers.blitz > 0) mult *= 2;
    if (this.boostTimers.celebrity > 0) mult *= 1.5;
    (this.park as any).boostMult = mult;
    this.marketing.apply();
    for (const g of this.guests.list) g.happyBoost = this.boostTimers.celebrity > 0 ? 8 : 0;
  }

  // ------------------------------------------------------------------ updates
  update(dt: number) {
    if (!this.enabled) return;
    this.evalT -= dt;
    if (this.evalT > 0) return;
    this.evalT = 1;
    if (this.story) this.evalQuest(this.story);
    for (const q of this.side) this.evalQuest(q);
    for (const q of this.dailies) this.evalQuest(q);
    this.checkAchievements();
  }

  daily() {
    if (!this.enabled) return;
    for (const k of Object.keys(this.boostTimers)) this.boostTimers[k] = Math.max(0, this.boostTimers[k] - 1);
    this.applyBoosts();
    this.newDailies();
    this.refillSide();
  }

  monthly() {
    if (!this.enabled) return;
    const h = this.park.finance.history[this.park.finance.history.length - 1];
    if (h) {
      const profit = Finance.totalIncome(h.values) - Finance.totalExpense(h.values);
      this.addXp(Math.max(0, profit / 25) + this.rating.value / 8, 'Monthly report');
    }
  }
}
