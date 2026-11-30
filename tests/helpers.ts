import { TrackData, TrackState } from '../src/sim/track';

/** A small closed junior-coaster circuit: station, lift, drop and two turns */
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
