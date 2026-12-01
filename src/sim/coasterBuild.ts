/**
 * Coaster construction: creating a station, validating and adding track pieces, closing the
 * circuit, and maintaining track tile occupancy.
 */
import type { Park } from './park';
import type { RideSystem } from './rides';
import { COASTER, COASTER_RIDE_DEFS, UNLOCK_LEVEL, CoasterStyle } from '../data/defs';
import { PIECE, PieceDef, TrackState, nextState, statesEqual, compatible, pieceEnvelope, trackStates, PIECES } from './track';
import { RideEntity } from './entities';
import { DX, DZ } from '../util/math';
import { CAR_SPACING, BRAKE_SPEED } from './coaster';

export interface PieceCheck {
  ok: boolean;
  reason?: string;
  cost: number;
  end?: TrackState;
}

/** Style-specific piece rules beyond inversions and steep slopes */
export function styleAllows(style: CoasterStyle, pd: PieceDef): boolean {
  if (style.banking === false && (pd.bankIn || pd.bankOut)) return false;
  if (style.boosters === false && pd.flag === 'booster') return false;
  return true;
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
    if (!styleAllows(style, pd)) return { ok: false, reason: `${style.name} can't use that piece`, cost: 0 };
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
      if (pd.inversion && lo < ground - 0.5) return { ok: false, reason: `${pd.heartline ? 'The roll' : 'The loop'} would hit the ground. Raise the track.`, cost };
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

  /**
   * Find pieces that lead from the end of an unfinished track back into the station.
   * Weighted A* over track states using plain track (straights, turns, gentle slopes and the
   * transitions needed to level out), with the same clearance rules as manual building and
   * self-collision against both the built track and the planned route.
   */
  planCompletion(r: RideEntity, maxNodes = 40000): { pieces: string[]; cost: number } | { error: string } {
    const t = r.track!;
    if (t.complete) return { error: 'The circuit is already complete.' };
    const p = this.park;
    const w = p.world;
    const style = COASTER.get(r.styleId!)!;
    const goal = t.start;
    const start = this.endState(r);
    // trains enter the station level, from the tile behind it: that tile must be usable
    const bx = goal.x - DX[goal.dir];
    const bz = goal.z - DZ[goal.dir];
    if (!w.inBounds(bx, bz) || !w.isOwned(bx, bz)) return { error: 'Trains can\'t reach the station: the land behind it isn\'t yours. Buy it or move the station.' };
    const bi = w.idx(bx, bz);
    if (w.pathType[bi] && goal.h - 0.6 < w.pathH[bi] + (w.pathSlope[bi] >= 0 ? 1 : 0) + 2.6) return { error: 'Trains can\'t reach the station: a path runs right behind it. Move the path back a tile.' };
    if (w.occ[bi] && w.occ[bi] !== r.id) return { error: 'Trains can\'t reach the station: something is built right behind it.' };
    const basic = new Set(['straight', 'turnS_L', 'turnS_R', 'turnM_L', 'turnM_R', 'turnL_L', 'turnL_R', 'flat_up25', 'up25', 'up25_flat', 'flat_down25', 'down25', 'down25_flat']);
    const candidates = PIECES.filter((pd) => pd.id !== 'station' && !pd.flag && !pd.inversion && !pd.id.startsWith('helix') && !(pd.steep && !style.steep) && styleAllows(style, pd) && this.featureUnlocked(pd.feature));
    const brakes = PIECE.get('brakes')!;
    const piecesFor = (s: TrackState) => {
      const out = candidates.filter((pd) => compatible(s, pd) && (basic.has(pd.id) || s.slope !== 0 || s.bank !== 0) && !(s.bank === 0 && pd.bankOut !== 0));
      // a brake run on level track at station height slows trains before the turns home
      if (s.slope === 0 && s.bank === 0 && Math.abs(s.h - goal.h) < 0.01) out.push(brakes);
      return out;
    };
    const costOf = (pd: PieceDef) => style.costPerPiece * (pd.length > 8 ? Math.ceil(pd.length / 6) : 1);
    // envelopes of the built track, tagged with piece index. The same exclusions as manual
    // building apply: the two pieces just before a new piece may touch it, and the closing
    // piece may touch the first two (station) pieces.
    const states = trackStates(t);
    const built = new Map<number, [number, number, number][]>();
    const n = t.pieces.length;
    for (let k = 0; k < n; k++) {
      for (const [key, [lo, hi]] of pieceEnvelope(states[k], PIECE.get(t.pieces[k].type)!)) {
        const a = built.get(key) ?? [];
        a.push([lo, hi, k]);
        built.set(key, a);
      }
    }
    // why candidate pieces were rejected (the commonest reason explains a failed search)
    const blocked: Record<string, number> = {};
    const no = (why: string) => {
      blocked[why] = (blocked[why] ?? 0) + 1;
      return false;
    };
    /** @param depth planned pieces before this one; @param closing this piece closes the circuit */
    const worldOk = (env: Map<number, [number, number, number, number]>, depth: number, closing: boolean): boolean => {
      const lastBuilt = n + depth - 2; // built pieces at or after this index are "just before"
      for (const [key, [lo, hi, tx, tz]] of env) {
        if (!w.inBounds(tx, tz) || !w.isOwned(tx, tz)) return no('land');
        const i = w.idx(tx, tz);
        if (lo + 0.5 < w.tileMaxH(tx, tz) - 0.2) return no('ground');
        const occ = w.occ[i];
        if (occ !== 0 && occ !== r.id) return no('things');
        if (w.pathType[i] && lo < w.pathH[i] + (w.pathSlope[i] >= 0 ? 1 : 0) + 2.6) return no('paths');
        const others = p.trackTiles.get(i);
        if (others) for (const o of others) if (o.rideId !== r.id && lo < o.hi && hi > o.lo) return no('tracks');
        const own = built.get(key);
        if (own)
          for (const [olo, ohi, k] of own) {
            if (k >= lastBuilt || (closing && k < 2)) continue;
            if (lo < ohi - 0.4 && hi > olo + 0.4) return no('self');
          }
      }
      return true;
    };
    interface Node {
      s: TrackState;
      pd: PieceDef | null;
      parent: Node | null;
      g: number;
      f: number;
      depth: number;
      env: Map<number, [number, number, number, number]> | null;
      money: number;
      /** energy height: the train's speed here is about sqrt(2g(eh - h)) */
      eh: number;
    }
    const keyOf = (s: TrackState, eh: number) => `${s.x},${s.z},${Math.round(s.h * 2)},${s.dir},${s.slope},${s.bank},${Math.min(4, Math.round((eh - s.h) / 3))}`;
    const heur = (s: TrackState) => {
      const dist = Math.abs(s.x - goal.x) + Math.abs(s.z - goal.z);
      const climb = Math.abs(s.h - goal.h) / 2;
      const turns = s.dir === goal.dir ? 0 : ((s.dir - goal.dir) & 3) === 2 ? 2 : 1;
      return Math.max(dist, climb) + turns * 1.5 + Math.abs(s.slope) + (s.bank ? 1 : 0);
    };
    // binary min-heap on f
    const heap: Node[] = [];
    const push = (nd: Node) => {
      heap.push(nd);
      let i = heap.length - 1;
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (heap[up].f <= heap[i].f) break;
        [heap[up], heap[i]] = [heap[i], heap[up]];
        i = up;
      }
    };
    const pop = (): Node => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          const rt = l + 1;
          let m = i;
          if (l < heap.length && heap[l].f < heap[m].f) m = l;
          if (rt < heap.length && heap[rt].f < heap[m].f) m = rt;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    const WEIGHT = 1.6;
    // trains reach the gap with the energy of the highest point they rolled down from
    const eh0 = Math.max(start.h, ...states.map((st) => st.h));
    push({ s: start, pd: null, parent: null, g: 0, f: heur(start) * WEIGHT, depth: 0, env: null, money: 0, eh: eh0 });
    const seen = new Map<string, number>();
    let expanded = 0;
    while (heap.length && expanded < maxNodes) {
      const cur = pop();
      if (cur.pd && statesEqual(cur.s, goal)) {
        const out: string[] = [];
        for (let nd: Node | null = cur; nd && nd.pd; nd = nd.parent) out.push(nd.pd.id);
        out.reverse();
        if (!p.finance.canAfford(cur.money)) return { error: `Completing the circuit needs ${out.length} pieces costing $${Math.round(cur.money).toLocaleString()}.` };
        // brake the train on the first level straight after the last descent, so it takes
        // the turns into the station gently
        let lastDrop = -1;
        out.forEach((id, i) => { if (PIECE.get(id)!.slopeIn < 0) lastDrop = i; });
        const brakeAt = lastDrop >= 0 && !out.includes('brakes') ? out.findIndex((id, i) => i > lastDrop && id === 'straight') : -1;
        if (brakeAt >= 0) out[brakeAt] = 'brakes';
        return { pieces: out, cost: cur.money };
      }
      expanded++;
      if (cur.depth >= 48) continue;
      for (const pd of piecesFor(cur.s)) {
        const end = nextState(cur.s, pd);
        if (end.h < 0.5 || end.h > 80) continue;
        // tight turns are rough at speed: prefer wider ones when there is room
        const g = cur.g + pd.length / 4 + (pd.radius === 2 ? 2.5 : pd.radius === 6 ? 0.6 : 0) - (pd === brakes ? 0.3 : 0);
        const eh = pd === brakes ? end.h + (BRAKE_SPEED * BRAKE_SPEED) / (2 * 9.8) : Math.max(cur.eh, end.h);
        const k = keyOf(end, eh);
        if ((seen.get(k) ?? Infinity) <= g) continue;
        // speed check: unbanked turns taken faster than ~2 g sideways are not allowed
        const v2 = 2 * 9.8 * Math.max(0, cur.eh - Math.min(cur.s.h, end.h)) * 0.85;
        if (pd.radius && !pd.bankIn && v2 / pd.radius / 9.8 > 2) {
          no('speed');
          continue;
        }
        const env = pieceEnvelope(cur.s, pd);
        if (!worldOk(env, cur.depth, statesEqual(end, goal))) continue;
        // the planned route must not cross itself (the two pieces it follows may touch it,
        // as in manual building)
        let clash = false;
        for (let a: Node | null = cur.parent?.parent ?? null; a && a.env && !clash; a = a.parent) {
          for (const [ek, [lo, hi]] of env) {
            const o = a.env.get(ek);
            if (o && lo < o[1] - 0.4 && hi > o[0] + 0.4) {
              clash = true;
              break;
            }
          }
        }
        if (clash) {
          no('self');
          continue;
        }
        seen.set(k, g);
        push({ s: end, pd, parent: cur, g, f: g + heur(end) * WEIGHT, depth: cur.depth + 1, env, money: cur.money + costOf(pd), eh });
      }
    }
    const worst = Object.entries(blocked).sort((a, b) => b[1] - a[1])[0]?.[0];
    const hint: Record<string, string> = {
      land: ' The route needs land you don\'t own yet.',
      ground: ' The ground is in the way; raise the track.',
      things: ' Scenery or buildings are in the way.',
      paths: ' Paths underneath need more headroom.',
      tracks: ' Another ride\'s track is in the way.',
      self: ' The track keeps running into itself.',
      speed: ' Trains would be going too fast for the turns; add brakes or more room.',
    };
    return { error: 'No route back to the station was found.' + (worst ? hint[worst] : '') + ' Head roughly toward the station and try again.', blocked } as { error: string };
  }

  /** Plan and build the rest of the circuit. Returns an error message or null. */
  autoComplete(r: RideEntity): string | null {
    const plan = this.planCompletion(r);
    if ('error' in plan) return plan.error;
    for (const id of plan.pieces) if (!this.addPiece(r, id, false)) return 'Building stopped part way. Try again from here.';
    return null;
  }

  /** Pieces that fit at the end of the track (for the builder UI) */
  available(r: RideEntity): PieceDef[] {
    const s = this.endState(r);
    const style = COASTER.get(r.styleId!)!;
    return PIECES.filter((pd) => compatible(s, pd) && pd.id !== 'station' && !(pd.inversion && !style.inversions) && !(pd.steep && !style.steep) && styleAllows(style, pd));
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
