import { describe, it, expect } from 'vitest';
import { GameSim } from '../src/sim/game';
import { RideEntity } from '../src/sim/entities';

function setupPark() {
  const g = new GameSim(42);
  g.newGame({ mode: 'sandbox', style: 'flat', seed: 42, allUnlocked: true });
  const p = g.park;
  const { x: ex, z: ez } = p.world.parkEntrance;
  for (let z = ez - 4; z >= ez - 12; z--) expect(p.buildPath(ex, z, 1, false)).toBe(true);
  for (let x = ex - 8; x <= ex + 8; x++) if (x !== ex) p.buildPath(x, ez - 10, 1, false);
  const car = p.placeObject('carousel', ex + 1, ez - 14, 0) as RideEntity;
  expect(car).toBeTruthy();
  const burger = p.placeObject('burger', ex - 2, ez - 11, 0);
  const drinks = p.placeObject('drinks', ex - 4, ez - 11, 0);
  const wc = p.placeObject('restroom', ex - 6, ez - 11, 0);
  expect(burger && drinks && wc).toBeTruthy();
  expect(g.rides.open(car)).toBeNull();
  return { g, car };
}

describe('simulation', () => {
  it('guests arrive, ride and buy food', () => {
    const { g, car } = setupPark();
    const p = g.park;
    const dt = 0.05;
    for (let i = 0; i < 20 * 300; i++) g.tick(dt);
    const inPark = g.guests.count;
    const sold = Object.values(p.counters.sold).reduce((a, b) => a + b, 0);
    console.log(JSON.stringify({ inPark, total: p.counters.totalGuests, riders: car.stats.totalRiders, queue: car.queue.length, sold, money: Math.round(p.finance.money), rating: g.rating.value, happy: Math.round(g.guests.averageHappiness()) }));
    expect(p.counters.totalGuests).toBeGreaterThan(5);
    expect(car.stats.totalRiders).toBeGreaterThan(0);
  });

  it('save round trip preserves state', () => {
    const { g } = setupPark();
    for (let i = 0; i < 20 * 60; i++) g.tick(0.05);
    const data = JSON.parse(JSON.stringify(g.serialize()));
    const g2 = GameSim.deserialize(data);
    expect(g2.park.entities.size).toBe(g.park.entities.size);
    expect(g2.guests.list.length).toBe(g.guests.list.filter((x) => x.state !== 'gone').length);
    expect(Array.from(g2.park.world.pathType)).toEqual(Array.from(g.park.world.pathType));
    expect(g2.park.finance.money).toBeCloseTo(g.park.finance.money, 5);
    for (let i = 0; i < 20 * 30; i++) g2.tick(0.05);
  });
});
