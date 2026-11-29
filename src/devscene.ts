/**
 * Builds a sample park programmatically (used for screenshots/tests and the main menu backdrop).
 */
import { GameSim } from './sim/game';
import { RideEntity } from './sim/entities';
import { Addon } from './sim/world';

export function buildSamplePark(seed = 7, style: 'meadow' | 'flat' | 'lake' = 'meadow'): GameSim {
  const g = new GameSim(seed);
  g.newGame({ mode: 'sandbox', style, seed, allUnlocked: true, unlimitedMoney: true });
  const p = g.park;
  p.finance.unlimited = true;
  const w = p.world;
  const { x: ex, z: ez } = w.parkEntrance;
  const path = (x: number, z: number, t = 2, q = false) => p.buildPath(x, z, t, q, undefined, true);
  // main avenue north and cross street
  for (let z = ez - 4; z >= ez - 26; z--) path(ex, z);
  for (let x = ex - 14; x <= ex + 14; x++) if (x !== ex) path(x, ez - 12);
  for (let x = ex - 14; x <= ex + 14; x++) if (x !== ex) path(x, ez - 26, 3);
  for (let z = ez - 25; z <= ez - 13; z++) {
    path(ex - 14, z, 3);
    path(ex + 14, z, 3);
  }
  // furniture
  for (let z = ez - 24; z <= ez - 5; z += 3) {
    w.addon[w.idx(ex, z)] = z % 2 ? Addon.Lamp : Addon.Bench;
  }
  for (let x = ex - 12; x <= ex + 12; x += 4) w.addon[w.idx(x, ez - 12)] = Addon.Lamp;
  // carousel east of avenue (front facing the cross street at z = ez-12)
  const car = p.placeObject('carousel', ex + 2, ez - 16, 0) as RideEntity;
  const cups = p.placeObject('cups', ex - 5, ez - 16, 0) as RideEntity;
  const ferris = p.placeObject('ferris', ex + 8, ez - 18, 0) as RideEntity;
  const swings = p.placeObject('swings', ex - 12, ez - 17, 0) as RideEntity;
  // south side of the cross street (facing north = rot 2)
  const ship = p.placeObject('ship', ex + 3, ez - 10, 2) as RideEntity;
  const bumper = p.placeObject('bumper', ex - 7, ez - 10, 2) as RideEntity;
  // shops along the avenue facing it
  p.placeObject('burger', ex + 1, ez - 6, 3);
  p.placeObject('drinks', ex + 1, ez - 8, 3);
  p.placeObject('icecream', ex - 1, ez - 6, 1);
  p.placeObject('balloons', ex - 1, ez - 8, 1);
  p.placeObject('restroom', ex - 1, ez - 10, 1);
  p.placeObject('popcorn', ex + 1, ez - 10, 3);
  // north row
  const drop = p.placeObject('droptower', ex - 3, ez - 29, 0) as RideEntity;
  const haunted = p.placeObject('haunted', ex + 2, ez - 30, 0) as RideEntity;
  const obs = p.placeObject('obstower', ex + 7, ez - 29, 0) as RideEntity;
  const scr = p.placeObject('scrambler', ex - 9, ez - 30, 0) as RideEntity;
  // scenery
  p.placeObject('fountain', ex - 3, ez - 5, 0);
  p.placeObject('flowerbed_red', ex + 2, ez - 5, 0);
  p.placeObject('flowerbed_yellow', ex + 3, ez - 5, 0);
  p.placeObject('flowerbed_mixed', ex - 4, ez - 3, 0);
  p.placeObject('clocktower', ex + 2, ez - 3, 0);
  p.placeObject('statue_spiral', ex - 3, ez - 3, 0);
  for (let i = 0; i < 12; i++) p.placeObject(['tree_oak', 'tree_maple', 'tree_birch', 'tree_cherry'][i % 4], ex - 8 + (i % 6) * 3, ez - 7 - Math.floor(i / 6) * 2, 0);
  for (const r of [car, cups, ferris, swings, ship, bumper, drop, haunted, obs, scr]) if (r) g.rides.open(r);
  // queue lines in front of the carousel entrance? (direct access)
  g.staff.hire('handyman');
  g.staff.hire('mechanic');
  g.staff.hire('entertainer');
  return g;
}
