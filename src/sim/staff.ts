/**
 * Staff: handymen, mechanics, security guards and entertainers.
 */
import type { Park } from './park';
import type { GuestSystem } from './guests';
import type { RideSystem } from './rides';
import { STAFF, StaffType } from '../data/defs';
import { TILE, Addon } from './world';
import { DX, DZ } from '../util/math';
import { RideEntity } from './entities';

const STAFF_NAMES = ['Gus', 'Mabel', 'Rita', 'Otto', 'Pia', 'Bruno', 'Lena', 'Hank', 'June', 'Vic', 'Marta', 'Ned', 'Opal', 'Raj', 'Suki', 'Walt', 'Dina', 'Erik', 'Fay', 'Gil'];

export interface Staff {
  id: number;
  type: StaffType;
  name: string;
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  pz: number;
  heading: number;
  moving: boolean;
  tile: number;
  prevTile: number;
  next: number;
  dx: number;
  dz: number;
  route: number[];
  task: 'patrol' | 'sweep' | 'empty' | 'water' | 'repair' | 'inspect' | 'perform';
  taskTarget: number;
  workT: number;
  speed: number;
  patrol: number[] | null; // allowed tiles (null = whole park)
  hiredAt: number;
  stats: { swept: number; emptied: number; watered: number; repairs: number; inspections: number; cheered: number };
  costume: number;
}

export class StaffSystem {
  list: Staff[] = [];
  nextId = 1;
  constructor(private park: Park, private guests: GuestSystem, private rides: RideSystem) {
    guests.securityCover = (tile) => this.covered(tile);
    guests.entertainerNear = (x, z) => this.entertainerNear(x, z);
  }

  hire(type: StaffType): Staff | null {
    const p = this.park;
    const d = STAFF[type];
    if (!p.finance.canAfford(d.hireCost)) {
      p.toast('Not enough money to hire', 'bad');
      return null;
    }
    p.finance.spend('wages', d.hireCost);
    const t = p.gateTile;
    const S = p.world.size;
    const x = (t % S + 0.5) * TILE;
    const z = (Math.floor(t / S) + 0.5) * TILE - 2;
    const s: Staff = {
      id: this.nextId++,
      type,
      name: `${STAFF_NAMES[(this.nextId * 7) % STAFF_NAMES.length]} (${d.name})`,
      x,
      y: p.world.pathCenterH(t % S, Math.floor(t / S)),
      z,
      px: x,
      py: 0,
      pz: z,
      heading: Math.PI,
      moving: false,
      tile: t,
      prevTile: -1,
      next: -1,
      dx: x,
      dz: z,
      route: [],
      task: 'patrol',
      taskTarget: -1,
      workT: 0,
      speed: type === 'entertainer' ? 1.0 : 1.35,
      patrol: null,
      hiredAt: p.clock.t,
      stats: { swept: 0, emptied: 0, watered: 0, repairs: 0, inspections: 0, cheered: 0 },
      costume: Math.floor(Math.random() * 3),
    };
    s.py = s.y;
    this.list.push(s);
    p.counters.staffHired[type] = (p.counters.staffHired[type] ?? 0) + 1;
    p.events.emit('sound', { id: 'hire' });
    return s;
  }

  fire(id: number) {
    const i = this.list.findIndex((s) => s.id === id);
    if (i < 0) return;
    const s = this.list[i];
    for (const r of this.park.rides) if (r.mechanicAssigned === s.id) r.mechanicAssigned = 0;
    this.list.splice(i, 1);
  }

  covered(tile: number): boolean {
    const S = this.park.world.size;
    const x = tile % S;
    const z = Math.floor(tile / S);
    for (const s of this.list) {
      if (s.type !== 'security') continue;
      const sx = s.tile % S;
      const sz = Math.floor(s.tile / S);
      if (Math.abs(sx - x) + Math.abs(sz - z) < 9) return true;
    }
    return false;
  }

  entertainerNear(x: number, z: number): boolean {
    for (const s of this.list) {
      if (s.type !== 'entertainer') continue;
      const dx = s.x - x;
      const dz = s.z - z;
      if (dx * dx + dz * dz < 144) return true;
    }
    return false;
  }

  /** BFS on walkable paths from tile, until pred(tile) true. Returns route (excluding start). */
  private search(from: number, pred: (t: number) => boolean, maxDepth = 60, allowQueue = false): number[] | null {
    const p = this.park;
    const w = p.world;
    const S = w.size;
    const parent = new Map<number, number>();
    parent.set(from, -1);
    let frontier = [from];
    for (let depth = 0; depth < maxDepth && frontier.length; depth++) {
      const nf: number[] = [];
      for (const t of frontier) {
        if (t !== from && pred(t)) {
          const route: number[] = [];
          let c = t;
          while (c !== from && c >= 0) {
            route.unshift(c);
            c = parent.get(c)!;
          }
          return route;
        }
        const x = t % S;
        const z = Math.floor(t / S);
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d];
          const nz = z + DZ[d];
          if (!w.inBounds(nx, nz)) continue;
          const j = nz * S + nx;
          if (parent.has(j)) continue;
          if (!w.pathType[j] || (!allowQueue && w.pathQueue[j])) continue;
          if (!w.pathConnects(x, z, d)) continue;
          parent.set(j, t);
          nf.push(j);
        }
      }
      frontier = nf;
    }
    if (pred(from)) return [];
    return null;
  }

  private inPatrol(s: Staff, t: number) {
    return !s.patrol || s.patrol.includes(t);
  }

  private findTask(s: Staff) {
    const p = this.park;
    const w = p.world;
    if (s.type === 'handyman') {
      const r = this.search(
        s.tile,
        (t) => this.inPatrol(s, t) && (w.litter[t] > 0 || w.vomit[t] > 0 || (w.addon[t] === Addon.Bin && w.binFill[t] > 150)),
        40,
      );
      if (r) {
        s.route = r;
        const t = r.length ? r[r.length - 1] : s.tile;
        s.task = w.addon[t] === Addon.Bin && w.binFill[t] > 150 && !w.litter[t] && !w.vomit[t] ? 'empty' : 'sweep';
        s.taskTarget = t;
        return;
      }
      const water = (p as any).gardenNeedingWater?.(s.tile, (t: number) => this.inPatrol(s, t)) as number | undefined;
      if (water !== undefined && water >= 0) {
        const r2 = this.search(s.tile, (t) => t === water, 40);
        if (r2) {
          s.route = r2;
          s.task = 'water';
          s.taskTarget = water;
          return;
        }
      }
    }
    if (s.type === 'mechanic') {
      // broken rides first
      let best: RideEntity | null = null;
      for (const r of p.rides) {
        if (r.status === 'broken' && (r.mechanicAssigned === 0 || r.mechanicAssigned === s.id)) {
          best = r;
          break;
        }
      }
      let job: 'repair' | 'inspect' = 'repair';
      if (!best) {
        for (const r of p.rides) {
          if (r.inspectEvery > 0 && r.status !== 'closed' && p.clock.t - r.lastInspect > r.inspectEvery * 6 && r.mechanicAssigned === 0) {
            best = r;
            job = 'inspect';
            break;
          }
        }
      }
      if (best) {
        const ex = best.exit ?? best.entrance;
        if (ex) {
          const ax = ex.x + DX[ex.dir];
          const az = ex.z + DZ[ex.dir];
          if (w.inBounds(ax, az)) {
            const goal = w.idx(ax, az);
            const r = this.search(s.tile, (t) => t === goal, 90);
            if (r) {
              best.mechanicAssigned = s.id;
              s.route = r;
              s.task = job;
              s.taskTarget = best.id;
              return;
            }
          }
        }
      }
    }
    s.task = s.type === 'entertainer' ? 'perform' : 'patrol';
    s.taskTarget = -1;
    // patrol: a short random route
    const nb = p.nav.neighbours(s.tile).filter((t) => this.inPatrol(s, t) && w.own[t] === 2);
    let choices = nb.filter((t) => t !== s.prevTile);
    if (!choices.length) choices = nb;
    if (choices.length) s.route = [choices[Math.floor(Math.random() * choices.length)]];
  }

  private doWork(s: Staff, dt: number): boolean {
    const p = this.park;
    const w = p.world;
    const t = s.taskTarget;
    s.workT += dt;
    s.moving = false;
    switch (s.task) {
      case 'sweep':
        if (s.workT > 2.5) {
          if (w.litter[t] || w.vomit[t]) {
            s.stats.swept += w.litter[t] + w.vomit[t];
            p.counters.litterSwept += w.litter[t] + w.vomit[t];
            w.litter[t] = 0;
            w.vomit[t] = 0;
            w.dirtyPaths.add(w.chunkOf(t % w.size, Math.floor(t / w.size)));
          }
          if (w.addon[t] === Addon.Bin && w.binFill[t] > 100) w.binFill[t] = 0;
          return true;
        }
        return false;
      case 'empty':
        if (s.workT > 3) {
          w.binFill[t] = 0;
          s.stats.emptied++;
          return true;
        }
        return false;
      case 'water':
        if (s.workT > 3) {
          (p as any).waterGardensNear?.(t);
          s.stats.watered++;
          return true;
        }
        return false;
      case 'repair':
      case 'inspect': {
        const r = p.entities.get(t) as RideEntity | undefined;
        if (!r) return true;
        if (s.workT > (s.task === 'repair' ? 12 : 6)) {
          if (s.task === 'repair' && r.status === 'broken') {
            this.rides.repaired(r);
            s.stats.repairs++;
          } else this.rides.inspected(r);
          s.stats.inspections++;
          r.mechanicAssigned = 0;
          return true;
        }
        return false;
      }
    }
    return true;
  }

  update(dt: number) {
    const p = this.park;
    const w = p.world;
    const S = w.size;
    for (const s of this.list) {
      s.px = s.x;
      s.py = s.y;
      s.pz = s.z;
      // moving toward next
      if (s.next >= 0) {
        const dx = s.dx - s.x;
        const dz = s.dz - s.z;
        const d = Math.hypot(dx, dz);
        const step = s.speed * dt;
        if (d > step) {
          s.x += (dx / d) * step;
          s.z += (dz / d) * step;
          s.heading = Math.atan2(dx, dz);
          s.moving = true;
          const tx = Math.floor(s.x / TILE);
          const tz = Math.floor(s.z / TILE);
          if (tz * S + tx === s.next) {
            if (s.tile !== s.next) s.prevTile = s.tile;
            s.tile = s.next;
          }
          s.y = this.guests.surfaceY(s.x, s.z, s.tile);
          continue;
        }
        s.x = s.dx;
        s.z = s.dz;
        if (s.tile !== s.next) s.prevTile = s.tile;
        s.tile = s.next;
        s.next = -1;
        s.y = this.guests.surfaceY(s.x, s.z, s.tile);
      }
      if (s.route.length) {
        const n = s.route.shift()!;
        if (!w.pathType[n]) {
          s.route = [];
          continue;
        }
        s.next = n;
        const cx = (n % S + 0.5) * TILE + (Math.random() - 0.5) * 1.2;
        const cz = (Math.floor(n / S) + 0.5) * TILE + (Math.random() - 0.5) * 1.2;
        s.dx = cx;
        s.dz = cz;
        s.workT = 0;
        continue;
      }
      // at destination: work or pick new task
      if (s.task !== 'patrol' && s.task !== 'perform' && s.taskTarget >= 0) {
        if (this.doWork(s, dt)) {
          s.task = 'patrol';
          s.taskTarget = -1;
          s.workT = 0;
        }
        continue;
      }
      if (s.type === 'entertainer') {
        s.workT += dt;
        if (s.workT < 6) {
          s.moving = false;
          continue;
        }
        s.stats.cheered++;
      }
      s.workT = 0;
      // stuck off-path (e.g. path removed): teleport to gate plaza
      if (!w.pathType[s.tile]) {
        const t = p.gateTile;
        s.tile = t;
        s.x = (t % S + 0.5) * TILE;
        s.z = (Math.floor(t / S) + 0.5) * TILE;
      }
      this.findTask(s);
    }
  }

  monthly() {
    const p = this.park;
    for (const s of this.list) p.finance.spend('wages', STAFF[s.type].wage);
  }
}
