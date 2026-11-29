import { describe, it, expect } from 'vitest';
import { TrackData, TrackState, nextState, PIECE, statesEqual, trackStates } from '../src/sim/track';
import { testRun, buildPath } from '../src/sim/coaster';
import { COASTER } from '../src/data/defs';

export function sampleCircuit(): TrackData {
  const start: TrackState = { x: 10, z: 10, h: 7, dir: 0, slope: 0, bank: 0 };
  const seq: [string, boolean?][] = [
    ['station'], ['station'], ['station'],
    ['flat_up25', true], ['up25', true], ['up25', true], ['up25', true], ['up25', true], ['up25_flat', true],
    ['turnM_R'], ['turnM_R'],
    ['flat_down25'], ['down25'], ['down25'], ['down25'], ['down25'], ['down25_flat'],
    ['straight'], ['straight'], ['straight'],
    ['turnM_R'], ['turnM_R'],
  ];
  return { start, pieces: seq.map(([type, chain]) => ({ type, chain })), complete: true };
}

describe('track', () => {
  it('straight advances one tile', () => {
    const s = nextState({ x: 5, z: 5, h: 3, dir: 0, slope: 0, bank: 0 }, PIECE.get('straight')!);
    expect([s.x, s.z, s.h, s.dir]).toEqual([6, 5, 3, 0]);
  });
  it('medium right turn exits two tiles over', () => {
    const s = nextState({ x: 5, z: 5, h: 3, dir: 0, slope: 0, bank: 0 }, PIECE.get('turnM_R')!);
    expect([s.x, s.z, s.dir]).toEqual([6, 7, 1]);
  });
  it('loop shifts laterally and returns flat', () => {
    const s = nextState({ x: 5, z: 5, h: 3, dir: 0, slope: 0, bank: 0 }, PIECE.get('loop_R')!);
    expect([s.x, s.z, s.h, s.dir, s.slope]).toEqual([8, 6, 3, 0, 0]);
  });
  it('sample circuit closes', () => {
    const t = sampleCircuit();
    const states = trackStates(t);
    expect(statesEqual(states[states.length - 1], t.start)).toBe(true);
  });
  it('test run completes with sensible stats', () => {
    const t = sampleCircuit();
    const r = testRun(t, COASTER.get('junior')!, 4, () => 5);
    expect(r.reason ?? '').not.toContain('stalled');
    expect(r.ok).toBe(true);
    expect(r.maxSpeed).toBeGreaterThan(8);
    expect(r.maxSpeed).toBeLessThan(25);
    expect(r.drops).toBeGreaterThanOrEqual(1);
    expect(r.excitement).toBeGreaterThan(1);
    console.log(JSON.stringify({ ...r, graph: r.graph.length }, null, 0));
    const p = buildPath(t)!;
    expect(p.length).toBeGreaterThan(80);
  });
});
