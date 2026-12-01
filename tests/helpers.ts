import { TrackData, TrackState, TrackPiece, trackStates, statesEqual } from '../src/sim/track';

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

/** A log flume circuit: station, 12 m lift, steep splashdown drop, return channel */
export function flumeCircuit(): TrackData {
  const start: TrackState = { x: 10, z: 10, h: 3, dir: 0, slope: 0, bank: 0 };
  const lift = ['flat_up25', 'up25', 'up25', 'up25', 'up25', 'up25', 'up25_flat'];
  const head: TrackPiece[] = [{ type: 'station' }, { type: 'station' }, ...lift.map((type) => ({ type, chain: true })), { type: 'turnM_R' }, { type: 'turnM_R' }];
  const drop = ['straight', 'flat_down25', 'down25_down60', 'down60_down25', 'down25_flat'].map((type) => ({ type }));
  // add level channel until the closing U-turn lands back on the station
  for (let n = 0; n < 30; n++) {
    const t: TrackData = { start, pieces: [...head, ...drop, ...Array.from({ length: n }, () => ({ type: 'straight' })), { type: 'turnM_R' }, { type: 'turnM_R' }], complete: true };
    const st = trackStates(t);
    if (statesEqual(st[st.length - 1], start)) return t;
  }
  throw new Error('flume circuit does not close');
}
