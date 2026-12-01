/**
 * Ride operation: flat ride cycles, coaster trains, testing, breakdowns and running costs.
 */
import type { Park } from './park';
import type { GuestSystem } from './guests';
import { RideEntity, hasUpgrade, upgradeRatingBonus } from './entities';
import { def, RideDef, COASTER } from '../data/defs';
import { buildPath, CoasterPath, stepTrain, TrainState, testRun, CAR_SPACING, SAFE_GAP } from './coaster';
import { TILE } from './world';
import { clamp } from '../util/math';

export interface RideRuntime {
  path?: CoasterPath | null;
  trains?: (TrainState & { riders: number[]; loadT: number; dispatched: boolean; lapDone: boolean })[];
  testing?: boolean;
}

export class RideSystem {
  rt = new Map<number, RideRuntime>();
  /** set each tick by the game: a thunderstorm with lightning is overhead */
  storm = false;
  constructor(private park: Park, private guests: GuestSystem) {}

  runtime(r: RideEntity): RideRuntime {
    let x = this.rt.get(r.id);
    if (!x) this.rt.set(r.id, (x = {}));
    return x;
  }

  /** (Re)build coaster runtime after track edits */
  resetCoaster(r: RideEntity) {
    const rt = this.runtime(r);
    rt.path = r.track && r.track.complete ? buildPath(r.track) : null;
    rt.trains = [];
    if (rt.path && r.trains) {
      for (let i = 0; i < r.trains; i++) {
        rt.trains.push({
          s: rt.path.stationEnd - 0.5 - i * ((r.carsPerTrain ?? 4) * CAR_SPACING + 6),
          v: 0,
          cars: r.carsPerTrain ?? 4,
          mode: 'station',
          wait: 0,
          riders: [],
          loadT: 0,
          dispatched: false,
          lapDone: false,
        });
      }
    }
  }

  open(r: RideEntity): string | null {
    if (r.rideType === 'tracked') {
      if (!r.track?.complete) return 'The track circuit is not complete.';
      if (!r.ratings.measured) return 'Test the ride first.';
    }
    if (!r.entrance || !r.exit) return 'Place an entrance and an exit first.';
    if (r.status === 'broken') return 'The ride is broken down.';
    r.status = 'open';
    this.park.events.emit('entityChanged', r);
    return null;
  }

  close(r: RideEntity) {
    r.status = 'closed';
    // queue guests leave
    for (const id of [...r.queue]) {
      const g = this.guests.map.get(id);
      if (g) this.guests.leaveQueue(g, r);
    }
    r.queue.length = 0;
    this.park.events.emit('entityChanged', r);
  }

  /** Run a test lap for a coaster (instant measurement + visual empty train) */
  test(r: RideEntity): string | null {
    if (!r.track?.complete) return 'The track circuit is not complete.';
    const style = COASTER.get(r.styleId!)!;
    const res = testRun(r.track, style, r.carsPerTrain ?? 4, (x, z) => this.park.world.heightAt(x, z), Math.min(1.2, r.themeBonus));
    if (!res.ok) return res.reason ?? 'Test failed.';
    const ub = upgradeRatingBonus(r);
    r.ratings = { excitement: Math.round((res.excitement + ub.excitement) * 100) / 100, intensity: res.intensity, nausea: Math.round(res.nausea * ub.nausea * 100) / 100, measured: true };
    Object.assign(r.stats, {
      maxSpeed: res.maxSpeed,
      avgSpeed: res.avgSpeed,
      length: res.length,
      rideTime: res.rideTime,
      maxPosG: res.maxPosG,
      maxNegG: res.maxNegG,
      maxLatG: res.maxLatG,
      airtime: res.airtime,
      drops: res.drops,
      highestDrop: res.highestDrop,
      inversions: res.inversions,
      splashes: res.splashes,
      maxHeight: res.maxHeight,
      graph: res.graph,
    });
    if (r.status === 'closed') r.status = 'testing';
    this.resetCoaster(r);
    this.runtime(r).testing = true;
    const p = this.park;
    p.counters.bestCoasterExcitement = Math.max(p.counters.bestCoasterExcitement, res.excitement);
    p.events.emit('entityChanged', r);
    return res.reason && res.reason.startsWith('Warning') ? res.reason : null;
  }

  private chargeAndBoard(r: RideEntity, gid: number): boolean {
    const g = this.guests.map.get(gid);
    if (!g || g.state !== 'queuing') return false;
    const p = this.park;
    const price = r.price;
    if (price > 0) {
      if (g.money < price) {
        this.guests.leaveQueue(g, r);
        return false;
      }
      g.money -= price;
      g.spent += price;
      p.finance.earn('rides', price);
      r.stats.income += price;
      r.stats.monthIncome += price;
    }
    g.state = 'riding';
    g.queueRide = 0;
    g.moving = false;
    r.riders.push(g.id);
    r.stats.totalRiders++;
    r.stats.monthRiders++;
    return true;
  }

  private finishRiders(r: RideEntity, ids: number[]) {
    for (const id of ids) {
      const g = this.guests.map.get(id);
      if (g && g.state === 'riding') this.guests.rideFinished(g, r);
      const i = r.riders.indexOf(id);
      if (i >= 0) r.riders.splice(i, 1);
    }
  }

  /** Tall rides and coasters pause during thunderstorms and reopen when they pass */
  static stormSensitive(r: RideEntity): boolean {
    return r.rideType === 'tracked' || (def(r.defId) as RideDef).height >= 13;
  }

  private updateWeatherHolds() {
    const paused: RideEntity[] = [];
    const resumed: RideEntity[] = [];
    for (const r of this.park.rides) {
      const hold = this.storm && r.status === 'open' && RideSystem.stormSensitive(r);
      if (hold === !!r.weatherHold) continue;
      if (hold) {
        r.weatherHold = true;
        // the queue goes home; trains waiting at the platform are unloaded
        for (const id of [...r.queue]) {
          const g = this.guests.map.get(id);
          if (g) this.guests.leaveQueue(g, r);
        }
        r.queue.length = 0;
        const rt = this.rt.get(r.id);
        if (rt?.trains) for (const t of rt.trains) if (t.mode === 'station' && t.riders.length) {
          this.finishRiders(r, t.riders);
          t.riders = [];
        }
        paused.push(r);
      } else {
        r.weatherHold = false;
        if (r.status === 'open') resumed.push(r);
      }
      this.park.events.emit('entityChanged', r);
    }
    if (paused.length) this.park.addNews(paused.length === 1 ? `Lightning nearby: ${paused[0].name} is paused until the storm passes.` : `Lightning nearby: ${paused.length} tall rides and coasters are paused until the storm passes.`, 'bad');
    if (resumed.length) this.park.addNews(resumed.length === 1 ? `The storm has passed. ${resumed[0].name} is running again.` : `The storm has passed. ${resumed.length} rides are running again.`, 'good');
  }

  update(dt: number) {
    const p = this.park;
    this.updateWeatherHolds();
    for (const r of p.rides) {
      if (r.status === 'broken') {
        r.stats.downtime += dt;
        continue;
      }
      if (r.rideType === 'flat') this.updateFlat(r, dt);
      else this.updateTracked(r, dt);
      r.hype = Math.max(0, r.hype - dt / 1200);
    }
  }

  private updateFlat(r: RideEntity, dt: number) {
    const d = def(r.defId) as RideDef;
    r.phaseT += dt;
    switch (r.phase) {
      case 'idle':
        r.cycleT = 0;
        if (r.status === 'open' && !r.weatherHold && r.queue.length) {
          r.phase = 'loading';
          r.phaseT = 0;
        } else if (r.status === 'testing') {
          r.phase = 'running';
          r.phaseT = 0;
        }
        break;
      case 'loading':
        // board one guest every 0.35s (twice as fast with the fast-loading upgrade)
        if (r.riders.length < d.capacity && r.queue.length && r.phaseT > r.riders.length * (hasUpgrade(r, 'fastload') ? 0.17 : 0.35)) {
          const gid = r.queue.shift()!;
          this.chargeAndBoard(r, gid);
        }
        if (r.riders.length >= d.capacity || (r.phaseT > r.minWait && r.riders.length > 0) || r.status !== 'open' || r.weatherHold) {
          if (r.riders.length === 0) {
            r.phase = 'idle';
            break;
          }
          r.phase = 'running';
          r.phaseT = 0;
          r.cycleT = 0;
        }
        break;
      case 'running':
        r.cycleT += dt;
        if (r.cycleT >= d.cycle) {
          r.phase = 'unloading';
          r.phaseT = 0;
          this.maybeBreak(r);
        }
        break;
      case 'unloading':
        if (r.phaseT > (hasUpgrade(r, 'fastload') ? 1.5 : 3)) {
          this.finishRiders(r, [...r.riders]);
          r.phase = 'idle';
          r.phaseT = 0;
          if (r.status === 'testing') {
            r.status = 'closed';
            this.park.events.emit('entityChanged', r);
          }
        }
        break;
    }
  }

  private updateTracked(r: RideEntity, dt: number) {
    const rt = this.runtime(r);
    if (!rt.path || !rt.trains) {
      if (r.track?.complete) this.resetCoaster(r);
      return;
    }
    if (r.status === 'closed' && rt.trains.every((t) => t.mode === 'station' && !t.riders.length)) return;
    const path = rt.path;
    const style = COASTER.get(r.styleId!)!;
    const seats = (r.carsPerTrain ?? 4) * style.seatsPerCar;
    const n = rt.trains.length;
    const stationEnd = path.stationEnd - 0.5;
    for (let i = 0; i < n; i++) {
      const t = rt.trains[i];
      const ahead = rt.trains[(i + n - 1) % n];
      let gap = Infinity;
      if (n > 1) {
        gap = ((ahead.s - t.s) % path.length + path.length) % path.length - t.cars * CAR_SPACING;
        if (ahead === t) gap = Infinity;
      }
      if (t.mode === 'station') {
        t.v = 0;
        // only the train at the platform loads; others wait behind
        const atPlatform = Math.abs(((t.s - stationEnd) % path.length + path.length) % path.length) < 1 || Math.abs(t.s - stationEnd) < 1;
        if (!atPlatform) {
          // creep forward to the platform when the train ahead has left it
          if (gap > SAFE_GAP + 1) {
            const toPlatform = (((stationEnd - t.s) % path.length) + path.length) % path.length;
            t.s += Math.min(3 * dt, toPlatform, gap - SAFE_GAP);
          }
          continue;
        }
        t.loadT += dt;
        if (r.status === 'open' && !r.weatherHold) {
          if (t.riders.length < seats && r.queue.length && t.loadT > t.riders.length * (hasUpgrade(r, 'fastload') ? 0.15 : 0.3)) {
            const gid = r.queue.shift()!;
            if (this.chargeAndBoard(r, gid)) t.riders.push(gid);
          }
        }
        const ready = t.riders.length >= seats || (t.loadT > r.minWait && t.riders.length > 0) || r.status === 'testing';
        const clear = gap > 25 || n === 1;
        if (ready && clear && r.status !== 'closed' && !r.weatherHold) {
          t.mode = 'running';
          t.v = 1;
          t.dispatched = true;
          t.loadT = 0;
          t.wait = 0;
        }
        continue;
      }
      const prev = t.s;
      stepTrain(path, style, t, dt, gap);
      // completed a lap? lead car passed station end again
      const lapStart = stationEnd;
      if (prev < lapStart + path.length && t.s >= lapStart + path.length) {
        t.s -= path.length;
        t.mode = 'station';
        t.v = 0;
        this.finishRiders(r, t.riders);
        t.riders = [];
        if (r.status === 'testing' && rt.testing) {
          rt.testing = false;
          r.status = 'closed';
          this.park.addNews(`${r.name} passed its test run. Excitement ${r.ratings.excitement.toFixed(2)}.`, 'good', undefined, r.id);
          this.park.events.emit('entityChanged', r);
        }
        if (Math.random() < 0.5) this.maybeBreak(r);
      }
      // stalled forever (rollback loop): reset to station. A train held behind
      // another one by the block system is not stalled.
      if (Math.abs(t.v) < 0.02 && gap > SAFE_GAP + 2) {
        t.wait += dt;
        if (t.wait > 30) {
          this.finishRiders(r, t.riders);
          t.riders = [];
          // park it behind the last train in the station instead of on top of another train
          const behind = rt.trains[(i + 1) % n];
          t.s = n > 1 && behind !== t && behind.mode === 'station' ? behind.s - t.cars * CAR_SPACING - SAFE_GAP - 1 : stationEnd;
          t.mode = 'station';
          t.wait = 0;
        }
      } else t.wait = 0;
    }
  }

  private maybeBreak(r: RideEntity) {
    const d = def(r.defId) as RideDef;
    const premium = hasUpgrade(r, 'maint');
    r.reliability = clamp(r.reliability - (premium ? 0.0015 : 0.0025), 0.35, 1);
    const p = (1 - r.reliability) * (premium ? 0.042 : 0.06);
    if (Math.random() < p && r.status === 'open') {
      r.status = 'broken';
      r.brokenSince = this.park.clock.t;
      r.stats.breakdowns++;
      // evacuate riders and send queue home slowly
      this.finishRiders(r, [...r.riders]);
      const rt = this.runtime(r);
      if (rt.trains) for (const t of rt.trains) {
        t.riders = [];
        t.mode = 'station';
        t.v = 0;
      }
      r.phase = 'idle';
      const [cx, cz] = [(r.x + 0.5) * TILE, (r.z + 0.5) * TILE];
      this.park.addNews(`${r.name} has broken down!`, 'bad', { x: cx, z: cz }, r.id);
      this.park.events.emit('entityChanged', r);
      this.park.events.emit('sound', { id: 'breakdown', x: cx, z: cz });
    }
    void d;
  }

  repaired(r: RideEntity) {
    r.status = 'open';
    r.reliability = clamp(r.reliability + 0.15, 0, (def(r.defId) as RideDef).reliability);
    r.lastInspect = this.park.clock.t;
    this.park.counters.repairs++;
    this.park.addNews(`${r.name} has been repaired.`, 'good', undefined, r.id);
    this.park.events.emit('entityChanged', r);
  }

  inspected(r: RideEntity) {
    r.lastInspect = this.park.clock.t;
    r.reliability = clamp(r.reliability + 0.06, 0, (def(r.defId) as RideDef).reliability);
  }

  /** Daily running costs */
  daily() {
    const p = this.park;
    for (const r of p.rides) {
      const d = def(r.defId) as RideDef;
      if (r.status === 'closed') continue;
      const cost = d.runningCost / 3; // 3 days per month
      p.finance.spend('rideRunning', cost);
      r.stats.runningCostTotal += cost;
    }
    for (const s of p.shops) {
      const d = def(s.defId) as { upkeep: number };
      p.finance.spend('rideRunning', d.upkeep / 3);
    }
  }

  monthly() {
    for (const r of this.park.rides) {
      r.stats.monthIncome = 0;
      r.stats.monthRiders = 0;
    }
    for (const s of this.park.shops) {
      s.stats.monthIncome = 0;
      s.stats.monthProfit = 0;
    }
  }

  /** Scenery bonus around rides; recompute periodically */
  updateThemeBonus(sceneryAt: (tile: number) => number) {
    const p = this.park;
    const w = p.world;
    for (const r of p.rides) {
      if (r.rideType !== 'flat') continue;
      const d = def(r.defId) as RideDef;
      let s = 0;
      for (let dz = -2; dz < d.d + 2; dz++) for (let dx = -2; dx < d.w + 2; dx++) {
        const x = r.x + dx;
        const z = r.z + dz;
        if (!w.inBounds(x, z)) continue;
        s += sceneryAt(w.idx(x, z));
      }
      r.themeBonus = Math.min(1.2, s / 250);
      const ub = upgradeRatingBonus(r);
      r.ratings.excitement = Math.round((d.excitement + r.themeBonus + ub.excitement) * 100) / 100;
      r.ratings.nausea = Math.round(d.nausea * ub.nausea * 100) / 100;
    }
  }
}
