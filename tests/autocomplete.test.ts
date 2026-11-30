import { describe, it, expect } from 'vitest';
import { GameSim } from '../src/sim/game';

function partialCoaster(pieces: string[]) {
  const g = new GameSim(7);
  g.newGame({ mode: 'sandbox', style: 'flat', seed: 7, allUnlocked: true, unlimitedMoney: true });
  const p = g.park;
  const { x: ex, z: ez } = p.world.parkEntrance;
  const r = g.builder.createCoaster('steel', ex - 6, ez - 30, 0, 4)!;
  expect(r).toBeTruthy();
  for (const id of pieces) expect(g.builder.addPiece(r, id, id.startsWith('up') || id === 'flat_up25')).toBe(true);
  return { g, r };
}

describe('coaster auto-complete', () => {
  it('closes a circuit after a lift hill and a turn', () => {
    const { g, r } = partialCoaster(['straight', 'flat_up25', 'up25', 'up25', 'up25', 'up25_flat', 'turnM_R', 'turnM_R', 'flat_down25', 'down25', 'down25']);
    const t0 = performance.now();
    const plan = g.builder.planCompletion(r);
    const ms = performance.now() - t0;
    console.log(JSON.stringify({ plan: 'error' in plan ? plan.error : plan.pieces, ms: Math.round(ms) }));
    expect('pieces' in plan).toBe(true);
    expect(g.builder.autoComplete(r)).toBeNull();
    expect(r.track!.complete).toBe(true);
    // the finished ride runs
    expect(g.rides.test(r) ?? '').not.toMatch(/stalled|too short/i);
    expect(r.ratings.measured).toBe(true);
    // the route home is rideable: braked before tight turns, no dangerous lateral forces
    expect(r.stats.maxLatG!).toBeLessThan(2.4);
    expect(r.ratings.excitement).toBeGreaterThan(1);
  });

  it('finds its way back from a track heading away from the station', () => {
    const { g, r } = partialCoaster(['straight', 'straight', 'turnM_L', 'straight', 'straight']);
    expect(g.builder.autoComplete(r)).toBeNull();
    expect(r.track!.complete).toBe(true);
  });
});
