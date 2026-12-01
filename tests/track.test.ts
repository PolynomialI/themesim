import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { nextState, PIECE, statesEqual, trackStates, sampleTrack } from '../src/sim/track';
import { testRun, buildPath } from '../src/sim/coaster';
import { COASTER } from '../src/data/defs';
import { sampleCircuit, flumeCircuit } from './helpers';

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
  it('banked turns lean into the turn', () => {
    const t = { start: { x: 10, z: 10, h: 5, dir: 0, slope: 0, bank: 2 } as const, pieces: [{ type: 'bankM_R' }], complete: false };
    const s = sampleTrack({ ...t, start: { ...t.start } } as any, 0.5);
    const m = s[Math.floor(s.length / 2)];
    // right turn from (40, 42) heading +x curves toward +z: the turn centre is at (40, 48)
    const inward = new THREE.Vector3(40 - m.p.x, 0, 48 - m.p.z).normalize();
    expect(m.up.x * inward.x + m.up.z * inward.z).toBeGreaterThan(0.3);
  });
  it('zero-g roll closes, flips riders and runs smoothly', () => {
    const s0 = nextState({ x: 5, z: 5, h: 6, dir: 0, slope: 0, bank: 0 }, PIECE.get('roll_R')!);
    expect([s0.x, s0.z, s0.h, s0.dir, s0.slope, s0.bank]).toEqual([9, 5, 6, 0, 0, 0]);
    const t = sampleCircuit();
    // swap the three straights on the return leg for the 4-tile roll, and lengthen the
    // outbound leg by a tile to match
    const i = t.pieces.findIndex((p) => p.type === 'straight');
    t.pieces.splice(i, 3, { type: 'roll_R' });
    t.pieces.splice(3, 0, { type: 'straight' });
    expect(statesEqual(trackStates(t).at(-1)!, t.start)).toBe(true);
    const smp = sampleTrack(t, 0.5).filter((x) => x.piece === i + 1);
    expect(Math.min(...smp.map((x) => x.up.y))).toBeLessThan(-0.9);
    const r = testRun(t, COASTER.get('steel')!, 4, () => 0);
    expect(r.ok).toBe(true);
    expect(r.inversions).toBe(1);
    // the roll itself adds no sideways force: the circuit's flat turns stay the worst part
    const base = testRun(sampleCircuit(), COASTER.get('steel')!, 4, () => 0);
    expect(r.maxLatG).toBeLessThanOrEqual(base.maxLatG + 0.25);
    expect(r.excitement).toBeGreaterThan(base.excitement);
    console.log(JSON.stringify({ roll: true, maxSpeed: r.maxSpeed, posG: r.maxPosG, negG: r.maxNegG, latG: r.maxLatG, exc: r.excitement, int: r.intensity }));
  });
  it('log flume floats, splashes down and rates as a family thrill ride', () => {
    const t = flumeCircuit();
    const r = testRun(t, COASTER.get('flume')!, 1, () => 0);
    console.log(JSON.stringify({ flume: true, ok: r.ok, reason: r.reason, v: +r.maxSpeed.toFixed(1), splashes: r.splashes, time: +r.rideTime.toFixed(0), exc: r.excitement, int: r.intensity, nau: r.nausea, lat: +r.maxLatG.toFixed(2) }));
    expect(r.ok).toBe(true);
    expect(r.splashes).toBe(1);
    expect(r.excitement).toBeGreaterThan(2.5);
    expect(r.intensity).toBeLessThan(7);
  });
});
