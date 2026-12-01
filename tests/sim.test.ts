import { describe, it, expect } from 'vitest';
import { GameSim } from '../src/sim/game';
import { RideEntity, ShopEntity } from '../src/sim/entities';
import { RIDE_UPGRADES, SHOP_UPGRADES } from '../src/data/defs';
import { SHOW_LENGTH } from '../src/sim/fireworks';
import { DAY_SECONDS } from '../src/sim/clock';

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

  it('thunderstorms pause tall rides and release them afterwards', () => {
    const { g, car } = setupPark();
    const p = g.park;
    const { x: ex, z: ez } = p.world.parkEntrance;
    const ferris = p.placeObject('ferris', ex - 4, ez - 18, 0) as RideEntity;
    expect(ferris).toBeTruthy();
    ferris.status = 'open';
    for (let i = 0; i < 40; i++) g.tick(0.05);
    g.weather.kind = 'storm';
    g.tick(0.05);
    expect(ferris.weatherHold).toBe(true);
    expect(car.weatherHold).toBeFalsy(); // the carousel is low enough to keep running
    g.weather.kind = 'sunny';
    g.tick(0.05);
    expect(ferris.weatherHold).toBe(false);
  });

  it('upgrades cost money and change the ride and shop', () => {
    const { g, car } = setupPark();
    const p = g.park;
    p.playerLevel = 30;
    const before = p.finance.money;
    const lights = RIDE_UPGRADES.find((u) => u.id === 'lights')!;
    const exc = car.ratings.excitement;
    expect(p.buyUpgrade(car, lights)).toBeNull();
    expect(p.finance.money).toBeLessThan(before);
    expect(car.ratings.excitement).toBeCloseTo(exc + 0.35, 2);
    expect(p.buyUpgrade(car, lights)).toBe('Already installed.');
    const shop = p.shops[0] as ShopEntity;
    expect(p.buyUpgrade(shop, SHOP_UPGRADES[0])).toBeNull();
    expect(shop.upgrades).toContain(SHOP_UPGRADES[0].id);
    // locked below the unlock level
    p.playerLevel = 1;
    p.allUnlocked = false;
    expect(p.buyUpgrade(car, RIDE_UPGRADES.find((u) => u.id === 'maint')!)).toMatch(/Unlocks at level/);
  });

  it('a fireworks show runs at night, cheers guests up and survives a save', () => {
    const { g } = setupPark();
    const p = g.park;
    p.playerLevel = 30;
    for (let i = 0; i < 20 * 120; i++) g.tick(0.05);
    g.weather.kind = 'sunny';
    g.weather.rain = 0;
    g.weather.forcedSun = 5; // keep rain from postponing the show
    expect(g.fireworks.book()).toBeNull();
    expect(g.fireworks.book()).toMatch(/already booked/);
    // run to 21:00 and into the show
    const until = g.fireworks.bookedFor + 1;
    while (p.clock.t < until) g.tick(0.05);
    expect(g.fireworks.show).not.toBeNull();
    const data = JSON.parse(JSON.stringify(g.serialize()));
    const g2 = GameSim.deserialize(data);
    expect(g2.fireworks.show?.start).toBe(g.fireworks.show!.start);
    for (let i = 0; i < 20 * (SHOW_LENGTH + 2); i++) g.tick(0.05);
    expect(g.fireworks.show).toBeNull();
    expect(p.counters.fireworks).toBe(1);
    expect(g.guests.buzz).toBeGreaterThan(0);
    expect(g.fireworks.book()).toMatch(/One show per night/);
    // next evening it can be booked again
    while (p.clock.hour < 12 || p.clock.t < until + DAY_SECONDS / 2) g.tick(0.5);
    expect(g.fireworks.blocker()).toBeNull();
  });

  it('a flume soaks its riders: welcome in a heatwave, miserable in the cold', () => {
    const { g } = setupPark();
    const p = g.park;
    const { x: ex, z: ez } = p.world.parkEntrance;
    const r = g.builder.createCoaster('flume', ex + 6, ez - 20, 0, 1)!;
    expect(r).toBeTruthy();
    r.stats.splashes = 1;
    const guest = () => {
      const gst = g.guests.list.find((x) => x.state !== 'gone') ?? (g.guests as any).spawn();
      return gst;
    };
    for (let i = 0; i < 20 * 30; i++) g.tick(0.05);
    const a = guest();
    a.state = 'riding';
    g.weather.temperature = 29;
    a.happiness = 50;
    g.guests.rideFinished(a, r);
    const hot = a.happiness;
    expect(a.thoughts.some((t: any) => t.k === 'ride_splash')).toBe(true);
    a.state = 'riding';
    g.weather.temperature = 6;
    a.happiness = 50;
    a.lastRide = 0;
    g.guests.rideFinished(a, r);
    expect(a.happiness).toBeLessThan(hot);
    expect(a.thoughts.some((t: any) => t.k === 'ride_cold')).toBe(true);
  });
});
