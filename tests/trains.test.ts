import { describe, it, expect } from 'vitest';
import { RideSystem } from '../src/sim/rides';
import { CAR_SPACING, SAFE_GAP } from '../src/sim/coaster';
import { newRideStats, RideEntity } from '../src/sim/entities';
import { sampleCircuit } from './helpers';

/** Minimal park/guest stand-ins: enough for RideSystem to load, dispatch and unload trains */
function rig(trains: number, cars: number) {
  const guests = new Map<number, any>();
  let nextId = 1;
  const r = {
    id: 1, kind: 'ride', defId: 'coaster_junior', rideType: 'tracked', name: 'Test', status: 'open', price: 0,
    x: 10, z: 10, rot: 0, baseH: 5, builtAt: 0, value: 0,
    entrance: { x: 0, z: 0, dir: 0 }, exit: { x: 0, z: 0, dir: 0 }, queue: [] as number[], riders: [] as number[],
    ratings: { excitement: 3, intensity: 3, nausea: 2, measured: true }, stats: newRideStats(),
    reliability: 1, inspectEvery: 0, lastInspect: 0, brokenSince: 0, mechanicAssigned: 0, colors: { a: 0, b: 0, c: 0 },
    minWait: 8, phase: 'idle', phaseT: 0, cycleT: 0, track: sampleCircuit(), styleId: 'junior', trains, carsPerTrain: cars, themeBonus: 0, hype: 0,
    upgrades: [],
  } as unknown as RideEntity;
  const park: any = {
    rides: [r], shops: [], clock: { t: 0 }, counters: { repairs: 0, bestCoasterExcitement: 0 },
    events: { emit() {} }, addNews() {}, finance: { earn() {}, spend() {} },
    world: { heightAt: () => 5 },
  };
  const gs: any = {
    map: guests,
    rideFinished(g: any) { g.state = 'walking'; },
    leaveQueue(g: any) { g.state = 'walking'; },
  };
  const sys = new RideSystem(park, gs);
  const refill = () => {
    while (r.queue.length < 40) {
      const id = nextId++;
      guests.set(id, { id, state: 'queuing', money: 100, spent: 0 });
      r.queue.push(id);
    }
  };
  return { sys, r, refill };
}

describe('multi-train operation', () => {
  for (const n of [2, 3]) {
    it(`${n} trains share the circuit without overlapping`, () => {
      const { sys, r, refill } = rig(n, 3);
      sys.resetCoaster(r);
      (sys as any).maybeBreak = () => {};
      const rt = sys.runtime(r);
      const L = rt.path!.length;
      let minGap = Infinity;
      for (let i = 0; i < 20 * 900; i++) {
        refill();
        sys.update(0.05);
        const ts = rt.trains!;
        for (let a = 0; a < ts.length; a++) {
          const ahead = ts[(a + ts.length - 1) % ts.length];
          const gap = (((ahead.s - ts[a].s) % L) + L) % L - ts[a].cars * CAR_SPACING;
          minGap = Math.min(minGap, gap);
        }
      }
      console.log(JSON.stringify({ trains: n, riders: r.stats.totalRiders, minGap: +minGap.toFixed(2) }));
      expect(minGap).toBeGreaterThan(SAFE_GAP - 1);
      // more trains should carry at least as many riders as a single-train lap rate implies
      expect(r.stats.totalRiders).toBeGreaterThan(150);
    });
  }
});
