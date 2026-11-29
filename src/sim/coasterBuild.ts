/**
 * Coaster construction: creating a station, validating and adding track pieces, closing the
 * circuit, and maintaining track tile occupancy.
 */
import type { Park } from './park';
import type { RideSystem } from './rides';
import { COASTER, COASTER_RIDE_DEFS, UNLOCK_LEVEL } from '../data/defs';
import { PIECE, PieceDef, TrackState, nextState, statesEqual, compatible, pieceEnvelope, trackStates, PIECES } from './track';
import { RideEntity } from './entities';
import { DX, DZ } from '../util/math';
import { CAR_SPACING } from './coaster';

export interface PieceCheck {
  ok: boolean;
  reason?: string;
  cost: number;
  end?: TrackState;
}

export class CoasterBuilder {
  constructor(private park: Park, private rides: RideSystem) {
    park.stationAdjacentDir = (r, x, z) => this.stationAdjacentDir(r, x, z);
  }

  styleUnlocked(styleId: string) {
    return this.park.allUnlocked || this.park.playerLevel >= (UNLOCK_LEVEL['coaster_' + styleId] ?? 1);
  }

  featureUnlocked(f?: string) {
    if (!f) return true;
    return this.park.allUnlocked || this.park.playerLevel >= (UNLOCK_LEVEL[f] ?? 1);
  }

  stationPieces(cars: number) {
    return Math.max(2, Math.ceil((cars * CAR_SPACING + 2) / 4));
  }

  /** Validate placing a new station starting at tile x,z heading dir */
  checkStation(styleId: string, x: number, z: number, dir: number, cars: number): PieceCheck & { h?: number } {
    const p = this.park;
    const w = p.world;
    const style = COASTER.get(styleId)!;
    if (!this.styleUnlocked(styleId)) return { ok: false, reason: `Unlocks at level ${UNLOCK_LEVEL['coaster_' + styleId]}`, cost: 0 };
    const n = this.stationPieces(cars);
    let h = 0;
    for (let i = 0; i < n; i++) {
      const tx = x + DX[dir] * i;
      const tz = z + DZ[dir] * i;
      const r = p.tileFree(tx, tz);
      if (r) return { ok: false, reason: r, cost: 0 };
      h = Math.max(h, w.tileMaxH(tx, tz));
    }
    h = Math.max(h + 1, Math.ceil(w.waterLevel) + 1);
    const cost = style.stationCost + n * style.costPerPiece;
    if (!p.finance.canAfford(cost)) return { ok: false, reason: 'Not enough money', cost };
    return { ok: true, cost, h };
  }

  createCoaster(styleId: string, x: number, z: number, dir: number, cars = 4): RideEntity | null {
    const p = this.park;
    const chk = this.checkStation(styleId, x, z, dir, cars);
    if (!chk.ok) {
      p.toast(chk.reason ?? 'Can\'t build here', 'bad');
      return null;
    }
    const style = COASTER.get(styleId)!;
    const rd = COASTER_RIDE_DEFS.find((d) => d.id === 'coaster_' + styleId)!;
    p.finance.spend('construction', chk.cost);
    const id = p.nextId++;
    const r = p.newRide({ id, defId: rd.id, x, z, rot: dir, baseH: chk.h!, builtAt: p.clock.t, value: chk.cost }, rd, null, null);
    r.track = { start: { x, z, h: chk.h!, dir, slope: 0, bank: 0 }, pieces: [], complete: false };
    r.styleId = styleId;
    r.trains = 1;
    r.carsPerTrain = Math.min(cars, style.maxCars);
    r.ratings.measured = false;
    r.colors = { a: style.railColor, b: style.supportColor, c: style.carColor };
    r.minWait = 10;
    r.name = p.uniqueName(style.name);
    p.entities.set(id, r);
    const n = this.stationPieces(r.carsPerTrain);
    for (let i = 0; i < n; i++) r.track.pieces.push({ type: 'station' });
    this.rebuildOccupancy(r);
    p.counters.built[rd.id] = (p.counters.built[rd.id] ?? 0) + 1;
    p.events.emit('entityAdded', r);
    p.events.emit('sound', { id: 'place_big' });
    return r;
  }

  endState(r: RideEntity): TrackState {
    const st = trackStates(r.track!);
    return st[st.length - 1];
  }

  /** Validate adding a piece at the end of the track */
  checkPiece(r: RideEntity, type: string): PieceCheck {
    const p = this.park;
    const w = p.world;
    const t = r.track!;
    if (t.complete) return { ok: false, reason: 'The circuit is already complete', cost: 0 };
    const pd = PIECE.get(type);
    if (!pd) return { ok: false, reason: 'Unknown piece', cost: 0 };
    const style = COASTER.get(r.styleId!)!;
    if (pd.inversion && !style.inversions) return { ok: false, reason: `${style.name} can't go upside down`, cost: 0 };
    if (pd.steep && !style.steep) return { ok: false, reason: `${style.name} can't take steep slopes`, cost: 0 };
    if (!this.featureUnlocked(pd.feature)) return { ok: false, reason: `Unlocks at level ${UNLOCK_LEVEL[pd.feature!]}`, cost: 0 };
    const s = this.endState(r);
    if (!compatible(s, pd)) return { ok: false, reason: 'Doesn\'t fit here', cost: 0 };
    const end = nextState(s, pd);
    if (end.h < 0.5 || end.h > 80) return { ok: false, reason: 'Too high or too low', cost: 0 };
    const cost = style.costPerPiece * (pd.length > 8 ? Math.ceil(pd.length / 6) : 1) + (pd.flag === 'booster' ? 400 : 0);
    // clearance checks
    const env = pieceEnvelope(s, pd);
    const closing = statesEqual(end, t.start);
    for (const [key, [lo, hi, tx, tz]] of env) {
      if (!w.inBounds(tx, tz)) return { ok: false, reason: 'Track would leave the map', cost };
      const i = w.idx(tx, tz);
      if (!w.isOwned(tx, tz)) return { ok: false, reason: 'You don\'t own this land', cost };
      const ground = w.tileMaxH(tx, tz);
      if (lo + 0.5 < ground - 0.2 && !pd.inversion) return { ok: false, reason: 'Track would go underground', cost };
      if (pd.inversion && lo < ground - 0.5) return { ok: false, reason: 'Loop would hit the ground. Raise the track.', cost };
      const occ = w.occ[i];
      if (occ !== 0 && occ !== r.id) return { ok: false, reason: 'Something is in the way', cost };
      if (w.pathType[i]) {
        const top = w.pathH[i] + (w.pathSlope[i] >= 0 ? 1 : 0) + 2.6;
        if (lo < top) return { ok: false, reason: 'Not enough headroom above a path', cost };
      }
      const others = p.trackTiles.get(i);
      if (others) {
        for (const o of others) {
          if (o.rideId === r.id) {
            // allow touching own neighbouring pieces; forbid overlapping envelopes from far pieces
            continue;
          }
          if (lo < o.hi && hi > o.lo) return { ok: false, reason: 'Collides with another track', cost };
        }
      }
      void key;
    }
    // self-collision against non-adjacent own pieces
    const states = trackStates(t);
    const n = t.pieces.length;
    for (let k = 0; k < n - 2; k++) {
      if (closing && k < 2) continue;
      const opd = PIECE.get(t.pieces[k].type)!;
      const oenv = pieceEnvelope(states[k], opd);
      for (const [key, [lo, hi]] of env) {
        const o = oenv.get(key);
        if (o && lo < o[1] - 0.4 && hi > o[0] + 0.4) return { ok: false, reason: 'Track would hit itself', cost };
      }
    }
    if (!p.finance.canAfford(cost)) return { ok: false, reason: 'Not enough money', cost };
    return { ok: true, cost, end };
  }

  addPiece(r: RideEntity, type: string, chain = false): boolean {
    const p = this.park;
    const c = this.checkPiece(r, type);
    if (!c.ok) {
      p.toast(c.reason ?? 'Can\'t build that', 'bad');
      p.events.emit('sound', { id: 'error' });
      return false;
    }
    const pd = PIECE.get(type)!;
    p.finance.spend('construction', c.cost);
    r.value += c.cost;
    r.track!.pieces.push({ type, chain: chain && !!pd.liftable });
    if (statesEqual(c.end!, r.track!.start)) {
      r.track!.complete = true;
      this.onComplete(r);
    }
    this.rebuildOccupancy(r);
    r.ratings.measured = false;
    p.events.emit('entityChanged', r);
    p.events.emit('sound', { id: 'track' });
    return true;
  }

  removeLast(r: RideEntity): boolean {
    const t = r.track!;
    const p = this.park;
    if (t.pieces.length <= this.stationPieces(r.carsPerTrain ?? 4)) return false;
    const last = t.pieces.pop()!;
    const style = COASTER.get(r.styleId!)!;
    const pd = PIECE.get(last.type)!;
    const refund = Math.round(style.costPerPiece * (pd.length > 8 ? Math.ceil(pd.length / 6) : 1) * 0.75);
    p.finance.earn('refund', refund);
    r.value -= refund;
    if (t.complete) {
      t.complete = false;
      if (r.status !== 'closed') this.rides.close(r);
    }
    r.ratings.measured = false;
    this.rebuildOccupancy(r);
    this.rides.resetCoaster(r);
    p.events.emit('entityChanged', r);
    return true;
  }

  setChain(r: RideEntity, index: number, chain: boolean) {
    const pc = r.track!.pieces[index];
    if (!pc) return;
    const pd = PIECE.get(pc.type)!;
    pc.chain = chain && !!pd.liftable;
    r.ratings.measured = false;
    this.park.events.emit('entityChanged', r);
  }

  /** Pieces that fit at the end of the track (for the builder UI) */
  available(r: RideEntity): PieceDef[] {
    const s = this.endState(r);
    const style = COASTER.get(r.styleId!)!;
    return PIECES.filter((pd) => compatible(s, pd) && pd.id !== 'station' && !(pd.inversion && !style.inversions) && !(pd.steep && !style.steep));
  }

  rebuildOccupancy(r: RideEntity) {
    const p = this.park;
    const w = p.world;
    // clear previous
    for (const [k, list] of p.trackTiles) {
      const nl = list.filter((o) => o.rideId !== r.id);
      if (nl.length) p.trackTiles.set(k, nl);
      else p.trackTiles.delete(k);
    }
    for (let i = 0; i < w.occ.length; i++) if (w.occ[i] === r.id) w.occ[i] = 0;
    const t = r.track!;
    const states = trackStates(t);
    for (let k = 0; k < t.pieces.length; k++) {
      const pd = PIECE.get(t.pieces[k].type)!;
      const env = pieceEnvelope(states[k], pd);
      for (const [, [lo, hi, tx, tz]] of env) {
        if (!w.inBounds(tx, tz)) continue;
        const i = w.idx(tx, tz);
        let l = p.trackTiles.get(i);
        if (!l) p.trackTiles.set(i, (l = []));
        const ex = l.find((o) => o.rideId === r.id);
        if (ex) {
          ex.lo = Math.min(ex.lo, lo);
          ex.hi = Math.max(ex.hi, hi);
        } else l.push({ rideId: r.id, lo, hi });
        // ground-level track blocks the tile
        if (lo < w.tileMaxH(tx, tz) + 2.5 && !w.pathType[i]) w.occ[i] = r.id;
      }
    }
    p.claimPortals(r);
  }

  removeCoaster(r: RideEntity) {
    const p = this.park;
    for (const [k, list] of p.trackTiles) {
      const nl = list.filter((o) => o.rideId !== r.id);
      if (nl.length) p.trackTiles.set(k, nl);
      else p.trackTiles.delete(k);
    }
  }

  /** station tiles of a coaster */
  stationTiles(r: RideEntity): [number, number][] {
    const t = r.track!;
    const out: [number, number][] = [];
    let s = t.start;
    for (const pc of t.pieces) {
      if (pc.type !== 'station') break;
      out.push([s.x, s.z]);
      s = nextState(s, PIECE.get('station')!);
    }
    return out;
  }

  stationAdjacentDir(r: RideEntity, x: number, z: number): number {
    if (!r.track) return -1;
    const st = this.stationTiles(r);
    const dir = r.track.start.dir;
    for (const [sx, sz] of st) {
      for (const side of [(dir + 1) & 3, (dir + 3) & 3]) {
        if (sx + DX[side] === x && sz + DZ[side] === z) return side;
      }
    }
    return -1;
  }

  private onComplete(r: RideEntity) {
    const p = this.park;
    p.counters.coastersBuilt++;
    p.addNews(`${r.name}: circuit complete! Test it, then place an entrance and exit beside the station.`, 'good', undefined, r.id);
    // try auto-placing entrance & exit on either side of the station
    const st = this.stationTiles(r);
    const dir = r.track!.start.dir;
    const mid = st[Math.floor(st.length / 2)];
    const tryPlace = (which: 'entrance' | 'exit', tiles: [number, number][], side: number) => {
      for (const [sx, sz] of tiles) {
        const x = sx + DX[side];
        const z = sz + DZ[side];
        if (!p.tileFree(x, z)) {
          r[which] = { x, z, dir: side };
          p.claimPortals(r);
          return true;
        }
      }
      return false;
    };
    const order = [mid, ...st];
    const left = (dir + 3) & 3;
    const right = (dir + 1) & 3;
    if (!r.entrance) tryPlace('entrance', order, right) || tryPlace('entrance', order, left);
    if (!r.exit) {
      const side = r.entrance && r.entrance.dir === right ? left : right;
      tryPlace('exit', order, side) || tryPlace('exit', order.reverse(), side === left ? right : left);
    }
    p.claimPortals(r);
    this.rides.resetCoaster(r);
  }
}
