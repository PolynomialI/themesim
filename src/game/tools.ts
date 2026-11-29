/**
 * Interactive build tools with ghost previews.
 */
import * as THREE from 'three';
import type { Session } from './session';
import { TILE, Addon, PATH_SURFACES, QUEUE_COST } from '../sim/world';
import { def, DEF, FENCES, SceneryDef, COASTER } from '../data/defs';
import { footprintSize, RideEntity, entityTiles, localToWorld, rotDir } from '../sim/entities';
import { RideDef } from '../data/defs';
import { buildProp } from '../render/models/props';
import { buildShop } from '../render/models/shops';
import { buildRide } from '../render/models/rides';
import { dirAngle, DX, DZ, formatMoney } from '../util/math';
import { STAFF } from '../data/defs';

export interface Hit {
  wx: number;
  wy: number;
  wz: number;
  tx: number;
  tz: number;
  /** nearest tile edge direction from the hit point */
  edge: number;
  inMap: boolean;
}

export abstract class Tool {
  name = 'tool';
  tip = '';
  tipBad = false;
  constructor(protected s: Session) {}
  activate() {}
  deactivate() {}
  hover(_h: Hit | null) {}
  down(_h: Hit | null, _e: PointerEvent) {}
  drag(_h: Hit | null, _e: PointerEvent) {}
  up(_h: Hit | null, _e: PointerEvent) {}
  key(_e: KeyboardEvent): boolean {
    return false;
  }
  update(_dt: number) {}
}

const ghostMatOk = new THREE.MeshStandardMaterial({ color: 0x7fe08a, transparent: true, opacity: 0.55, depthWrite: false, emissive: 0x2a7a3a, emissiveIntensity: 0.4 });
const ghostMatBad = new THREE.MeshStandardMaterial({ color: 0xff6a6a, transparent: true, opacity: 0.55, depthWrite: false, emissive: 0x7a2a2a, emissiveIntensity: 0.4 });

function ghostify(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh) {
      m.material = ghostMatOk;
      m.castShadow = false;
      m.receiveShadow = false;
    }
  });
}
function setGhostOk(o: THREE.Object3D, ok: boolean) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh) m.material = ok ? ghostMatOk : ghostMatBad;
  });
}
function disposeGhost(o: THREE.Object3D | null) {
  o?.traverse((c) => (c as THREE.Mesh).geometry?.dispose());
  o?.removeFromParent();
}

function sel(s: Session, x0: number, z0: number, x1: number, z1: number, color: number) {
  const U = s.view.terrain.U;
  U.uSelOn.value = 1;
  U.uSel.value.set(Math.min(x0, x1) * TILE, Math.min(z0, z1) * TILE, (Math.max(x0, x1) + 1) * TILE, (Math.max(z0, z1) + 1) * TILE);
  U.uSelColor.value.setHex(color);
}
function clearSel(s: Session) {
  s.view.terrain.U.uSelOn.value = 0;
}

// ------------------------------------------------------------------ inspect

export class InspectTool extends Tool {
  name = 'inspect';
  hover(h: Hit | null) {
    this.tip = '';
    if (!h) return;
    const e = this.s.sim.park.entityAt(h.tx, h.tz);
    if (e && e.kind !== 'tree') this.tip = (e as any).name ?? def(e.defId).name;
  }
  down(h: Hit | null, e: PointerEvent) {
    if (e.button !== 0) return;
    // guests/staff first (screen-space pick)
    const person = this.s.pickPerson(e.clientX, e.clientY);
    if (person) {
      if (person.kind === 'guest') this.s.ui.openGuest(person.id);
      else this.s.ui.openStaff(person.id);
      return;
    }
    const id = this.s.pickEntity(e.clientX, e.clientY) ?? (h ? this.s.sim.park.entityAt(h.tx, h.tz)?.id : undefined);
    if (id !== undefined) {
      const ent = this.s.sim.park.entities.get(id);
      if (ent) this.s.ui.openEntity(ent);
    }
  }
}

// ------------------------------------------------------------------ terrain

export class TerrainTool extends Tool {
  name = 'terrain';
  size = 1;
  private start: Hit | null = null;
  private last = 0;
  constructor(s: Session, public mode: 'raise' | 'lower' | 'level' | 'smooth') {
    super(s);
  }
  private rect(h: Hit): [number, number, number, number] {
    const r = Math.floor((this.size - 1) / 2);
    return [h.tx - r, h.tz - r, h.tx - r + this.size - 1, h.tz - r + this.size - 1];
  }
  hover(h: Hit | null) {
    if (!h) return clearSel(this.s);
    const [x0, z0, x1, z1] = this.rect(h);
    const why = this.s.sim.park.canEditTerrain(x0, z0, x1, z1);
    sel(this.s, x0, z0, x1, z1, why ? 0xff5a5a : 0x7fd8ff);
    this.tip = why ?? `${this.mode[0].toUpperCase() + this.mode.slice(1)} land`;
    this.tipBad = !!why;
  }
  down(h: Hit | null, e: PointerEvent) {
    if (!h || e.button !== 0) return;
    this.start = h;
    this.apply(h);
  }
  drag(h: Hit | null) {
    if (!h || !this.start) return;
    if (performance.now() - this.last < 140) return;
    this.apply(h);
  }
  up() {
    this.start = null;
  }
  private apply(h: Hit) {
    this.last = performance.now();
    const [x0, z0, x1, z1] = this.rect(h);
    this.s.sim.park.editTerrain(this.mode, x0, z0, x1, z1);
    this.hover(h);
  }
  key(e: KeyboardEvent) {
    if (e.code === 'BracketRight' || e.code === 'Equal') {
      this.size = Math.min(7, this.size + 1);
      return true;
    }
    if (e.code === 'BracketLeft' || e.code === 'Minus') {
      this.size = Math.max(1, this.size - 1);
      return true;
    }
    return false;
  }
  deactivate() {
    clearSel(this.s);
  }
}

// ------------------------------------------------------------------ paths

export class PathTool extends Tool {
  name = 'path';
  height = 0; // extra height above ground for bridges
  private start: Hit | null = null;
  private ghost = new THREE.Group();
  private tiles: [number, number][] = [];
  constructor(s: Session, public surface: number, public queue: boolean) {
    super(s);
  }
  activate() {
    this.s.view.root.add(this.ghost);
    this.s.view.terrain.U.uGrid.value = 1;
  }
  deactivate() {
    disposeGhost(this.ghost);
    this.ghost = new THREE.Group();
    this.s.view.terrain.U.uGrid.value = 0;
  }
  private line(a: Hit, b: Hit): [number, number][] {
    const out: [number, number][] = [];
    // L-shaped: horizontal first along the longer axis
    const dx = b.tx - a.tx;
    const dz = b.tz - a.tz;
    if (Math.abs(dx) >= Math.abs(dz)) {
      for (let i = 0; i <= Math.abs(dx); i++) out.push([a.tx + Math.sign(dx) * i, a.tz]);
      for (let j = 1; j <= Math.abs(dz); j++) out.push([b.tx, a.tz + Math.sign(dz) * j]);
    } else {
      for (let j = 0; j <= Math.abs(dz); j++) out.push([a.tx, a.tz + Math.sign(dz) * j]);
      for (let i = 1; i <= Math.abs(dx); i++) out.push([a.tx + Math.sign(dx) * i, b.tz]);
    }
    return out;
  }
  private elevFor(x: number, z: number): number | undefined {
    if (!this.height) return undefined;
    const w = this.s.sim.park.world;
    return Math.max(w.tileMaxH(x, z), Math.ceil(w.waterLevel)) + this.height;
  }
  private showGhost() {
    disposeGhost(this.ghost);
    this.ghost = new THREE.Group();
    this.s.view.root.add(this.ghost);
    const p = this.s.sim.park;
    const w = p.world;
    let total = 0;
    let bad = '';
    for (const [x, z] of this.tiles) {
      if (!w.inBounds(x, z)) continue;
      const c = p.canBuildPath(x, z, this.surface, this.queue, this.elevFor(x, z));
      if (!c.ok) bad = c.reason ?? '';
      else total += c.cost;
      const y = (c.h ?? w.tileMaxH(x, z)) + 0.25;
      const m = new THREE.Mesh(new THREE.BoxGeometry(TILE * 0.92, 0.12, TILE * 0.92), c.ok ? ghostMatOk : ghostMatBad);
      m.position.set((x + 0.5) * TILE, y + (c.slope !== undefined && c.slope >= 0 ? 0.5 : 0), (z + 0.5) * TILE);
      this.ghost.add(m);
    }
    this.tip = bad && !total ? bad : `${this.tiles.length} tile${this.tiles.length > 1 ? 's' : ''} · ${formatMoney(total)}${bad ? ' (some blocked)' : ''}`;
    this.tipBad = !!bad && !total;
  }
  hover(h: Hit | null) {
    if (!h) return;
    this.tiles = this.start ? this.line(this.start, h) : [[h.tx, h.tz]];
    this.showGhost();
  }
  down(h: Hit | null, e: PointerEvent) {
    if (!h || e.button !== 0) return;
    this.start = h;
    this.tiles = [[h.tx, h.tz]];
    this.showGhost();
  }
  drag(h: Hit | null) {
    this.hover(h);
  }
  up(h: Hit | null) {
    if (!this.start) return;
    const p = this.s.sim.park;
    let n = 0;
    for (const [x, z] of this.tiles) if (p.buildPath(x, z, this.surface, this.queue, this.elevFor(x, z), this.tiles.length > 1)) n++;
    if (n) this.s.audio.play('path');
    this.start = null;
    this.hover(h);
  }
  key(e: KeyboardEvent) {
    if (e.code === 'PageUp' || e.code === 'KeyU') {
      this.height = Math.min(12, this.height + 1);
      this.s.ui.refreshDrawer();
      return true;
    }
    if (e.code === 'PageDown' || e.code === 'KeyJ') {
      this.height = Math.max(0, this.height - 1);
      this.s.ui.refreshDrawer();
      return true;
    }
    return false;
  }
}

export class AddonTool extends Tool {
  name = 'addon';
  constructor(s: Session, public addon: Addon) {
    super(s);
  }
  hover(h: Hit | null) {
    if (!h) return clearSel(this.s);
    const w = this.s.sim.park.world;
    const ok = w.hasPath(h.tx, h.tz) && !w.pathQueue[w.idx(h.tx, h.tz)];
    sel(this.s, h.tx, h.tz, h.tx, h.tz, ok ? 0x7fe08a : 0xff5a5a);
    const names = ['', 'Bench $50', 'Litter bin $30', 'Lamp $40', 'Sign $20'];
    this.tip = ok ? names[this.addon] : 'Place on a footpath';
    this.tipBad = !ok;
  }
  down(h: Hit | null, e: PointerEvent) {
    if (!h || e.button !== 0) return;
    this.s.sim.park.setAddon(h.tx, h.tz, this.addon);
  }
  drag(h: Hit | null) {
    if (!h) return;
    const w = this.s.sim.park.world;
    if (w.hasPath(h.tx, h.tz) && w.addon[w.idx(h.tx, h.tz)] !== this.addon) this.s.sim.park.setAddon(h.tx, h.tz, this.addon);
  }
  deactivate() {
    clearSel(this.s);
  }
}

// ------------------------------------------------------------------ place objects

export class PlaceTool extends Tool {
  name = 'place';
  rot = 0;
  private ghost: THREE.Object3D | null = null;
  private lastTile = '';
  private painting = false;
  constructor(s: Session, public defId: string) {
    super(s);
    this.rot = s.lastRot;
  }
  activate() {
    const d = def(this.defId);
    let o: THREE.Object3D;
    if (d.kind === 'shop') o = buildShop(this.defId).root;
    else if (d.kind === 'ride') o = buildRide(this.defId).root;
    else if (d.kind === 'tree') {
      const g = new THREE.Group();
      const c = new THREE.Mesh(new THREE.ConeGeometry(2, 6, 10), ghostMatOk);
      c.position.y = 5;
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 3, 8), ghostMatOk);
      t.position.y = 1.5;
      g.add(c, t);
      o = g;
    } else o = buildProp(this.defId, 1).root;
    ghostify(o);
    const holder = new THREE.Group();
    holder.add(o);
    this.ghost = holder;
    this.s.view.root.add(holder);
    this.s.view.terrain.U.uGrid.value = 1;
  }
  deactivate() {
    disposeGhost(this.ghost);
    this.ghost = null;
    clearSel(this.s);
    this.s.view.terrain.U.uGrid.value = 0;
  }
  private portalGhosts: THREE.Mesh[] = [];
  private anchor(h: Hit): [number, number] {
    const d = def(this.defId);
    const [W, D] = footprintSize(d, this.rot);
    let ax = h.tx - Math.floor((W - 1) / 2);
    let az = h.tz - Math.floor((D - 1) / 2);
    const p = this.s.sim.park;
    if (d.kind === 'ride' || d.kind === 'shop') {
      // snap: if the gates/counter would sit on a path, pull the object back so they face it
      const fdir = rotDir(1, this.rot);
      for (let k = 0; k < 2; k++) {
        const chk = p.canPlace(this.defId, ax, az, this.rot);
        if (chk.ok) break;
        if (chk.reason && /path/i.test(chk.reason)) {
          ax -= DX[fdir];
          az -= DZ[fdir];
        } else break;
      }
    }
    return [ax, az];
  }
  private updatePortalGhosts(ax: number, az: number, ok: boolean) {
    const d = def(this.defId);
    if (d.kind !== 'ride') return;
    const rd = d as RideDef;
    const w = this.s.sim.park.world;
    if (!this.portalGhosts.length) {
      for (let i = 0; i < 2; i++) {
        const g = new THREE.Mesh(new THREE.BoxGeometry(TILE * 0.8, 3.2, 0.3), ghostMatOk);
        this.s.view.root.add(g);
        this.portalGhosts.push(g);
      }
    }
    const pts = [rd.entrance, rd.exit];
    for (let i = 0; i < 2; i++) {
      const [px, pz] = localToWorld(rd, ax, az, this.rot, pts[i][0], pts[i][1]);
      const g = this.portalGhosts[i];
      g.position.set((px + 0.5) * TILE, (w.inBounds(px, pz) ? w.tileMaxH(px, pz) : 0) + 1.6, (pz + 0.5) * TILE);
      g.rotation.y = dirAngle(rotDir(1, this.rot)) + Math.PI / 2;
      g.material = ok ? ghostMatOk : ghostMatBad;
    }
  }
  hover(h: Hit | null) {
    if (!h || !this.ghost) return;
    const p = this.s.sim.park;
    const d = def(this.defId);
    const [ax, az] = this.anchor(h);
    const chk = p.canPlace(this.defId, ax, az, this.rot);
    const [W, D] = footprintSize(d, this.rot);
    const y = Math.max(...entityTiles({ x: ax, z: az, rot: this.rot, defId: this.defId }).map(([x, z]) => p.world.inBounds(x, z) ? p.world.tileMaxH(x, z) : 0));
    this.ghost.position.set((ax + W / 2) * TILE, chk.level ?? y, (az + D / 2) * TILE);
    this.ghost.rotation.y = dirAngle((1 + this.rot) & 3);
    setGhostOk(this.ghost, chk.ok);
    this.updatePortalGhosts(ax, az, chk.ok);
    sel(this.s, ax, az, ax + W - 1, az + D - 1, chk.ok ? 0x7fe08a : 0xff5a5a);
    const tk = (d as SceneryDef).tickets;
    this.tip = chk.ok ? `${d.name} · ${formatMoney(chk.cost)}${tk ? ` + ${tk} tickets` : ''}${chk.cost > d.cost ? ' (incl. leveling)' : ''}` : chk.reason ?? '';
    this.tipBad = !chk.ok;
  }
  down(h: Hit | null, e: PointerEvent) {
    if (!h || e.button !== 0) return;
    const [ax, az] = this.anchor(h);
    const ent = this.s.sim.park.placeObject(this.defId, ax, az, this.rot);
    this.lastTile = `${ax},${az}`;
    const d = def(this.defId);
    this.painting = d.kind === 'tree' || (d.kind === 'scenery' && d.w === 1);
    if (ent && (ent.kind === 'ride' || ent.kind === 'shop')) {
      this.s.ui.openEntity(ent);
      if (!e.shiftKey) this.s.setTool(null);
    }
    this.hover(h);
  }
  drag(h: Hit | null) {
    if (!h) return;
    this.hover(h);
    if (!this.painting) return;
    const [ax, az] = this.anchor(h);
    const k = `${ax},${az}`;
    if (k === this.lastTile) return;
    this.lastTile = k;
    if (this.s.sim.park.canPlace(this.defId, ax, az, this.rot).ok) this.s.sim.park.placeObject(this.defId, ax, az, this.rot);
  }
  up() {
    this.painting = false;
  }
  key(e: KeyboardEvent) {
    if (e.code === 'KeyR') {
      this.rot = (this.rot + 1) & 3;
      this.s.lastRot = this.rot;
      if (this.s.lastHit) this.hover(this.s.lastHit);
      return true;
    }
    return false;
  }
}

// ------------------------------------------------------------------ land

export class LandTool extends Tool {
  name = 'land';
  private start: Hit | null = null;
  activate() {
    this.s.view.terrain.U.uOwnOverlay.value = 1;
  }
  deactivate() {
    this.s.view.terrain.U.uOwnOverlay.value = 0;
    clearSel(this.s);
  }
  private rect(h: Hit): [number, number, number, number] {
    const a = this.start ?? h;
    return [Math.min(a.tx, h.tx), Math.min(a.tz, h.tz), Math.max(a.tx, h.tx), Math.max(a.tz, h.tz)];
  }
  hover(h: Hit | null) {
    if (!h) return;
    const [x0, z0, x1, z1] = this.rect(h);
    const p = this.s.sim.park;
    let n = 0;
    let cost = 0;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (p.world.inBounds(x, z) && p.world.own[p.world.idx(x, z)] === 1) {
      n++;
      cost += p.landCost(x, z);
    }
    sel(this.s, x0, z0, x1, z1, n ? 0xffd84a : 0xff5a5a);
    this.tip = n ? `Buy ${n} tile${n > 1 ? 's' : ''} · ${formatMoney(cost)}` : 'Not for sale';
    this.tipBad = !n;
  }
  down(h: Hit | null, e: PointerEvent) {
    if (!h || e.button !== 0) return;
    this.start = h;
    this.hover(h);
  }
  drag(h: Hit | null) {
    this.hover(h);
  }
  up(h: Hit | null) {
    if (!h || !this.start) return;
    const [x0, z0, x1, z1] = this.rect(h);
    const p = this.s.sim.park;
    let n = 0;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (p.world.inBounds(x, z) && p.world.own[p.world.idx(x, z)] === 1 && p.buyLand(x, z)) n++;
    if (n) {
      p.updateBoundaryFence();
      this.s.view.terrain.updateOwnTex();
      this.s.audio.play('cash');
      p.toast(`Bought ${n} tile${n > 1 ? 's' : ''} of land`, 'good');
    }
    this.start = null;
    this.hover(h);
  }
}

// ------------------------------------------------------------------ bulldoze

export class BulldozeTool extends Tool {
  name = 'bulldoze';
  private start: Hit | null = null;
  hover(h: Hit | null) {
    if (!h) return clearSel(this.s);
    const a = this.start ?? h;
    sel(this.s, Math.min(a.tx, h.tx), Math.min(a.tz, h.tz), Math.max(a.tx, h.tx), Math.max(a.tz, h.tz), 0xff8a3a);
    const p = this.s.sim.park;
    const e = p.entityAt(h.tx, h.tz);
    this.tip = e ? `Demolish ${(e as any).name ?? def(e.defId).name}` : p.world.hasPath(h.tx, h.tz) ? 'Remove path' : 'Drag to clear an area';
    this.tipBad = false;
  }
  down(h: Hit | null, e: PointerEvent) {
    if (!h || e.button !== 0) return;
    const p = this.s.sim.park;
    const ent = p.entityAt(h.tx, h.tz);
    if (ent && (ent.kind === 'ride' || ent.kind === 'shop')) {
      this.s.ui.confirm(`Demolish ${(ent as any).name}?`, `You'll get back ${formatMoney(Math.round(ent.value * 0.6))}.`, () => p.removeEntity(ent.id));
      return;
    }
    this.start = h;
  }
  drag(h: Hit | null) {
    this.hover(h);
  }
  up(h: Hit | null) {
    if (!h || !this.start) return;
    const p = this.s.sim.park;
    const w = p.world;
    const x0 = Math.min(this.start.tx, h.tx), x1 = Math.max(this.start.tx, h.tx);
    const z0 = Math.min(this.start.tz, h.tz), z1 = Math.max(this.start.tz, h.tz);
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        if (!w.isOwned(x, z)) continue;
        const e = p.entityAt(x, z);
        if (e && (e.kind === 'tree' || e.kind === 'scenery')) p.removeEntity(e.id);
        const i = w.idx(x, z);
        if (w.addon[i]) {
          w.addon[i] = 0;
          w.dirtyPaths.add(w.chunkOf(x, z));
        } else if (w.pathType[i]) p.removePath(x, z);
        for (let d = 0; d < 4; d++) if (w.fence[i * 4 + d] && w.fence[i * 4 + d] !== 6) w.setFence(x, z, d, 0);
      }
    this.s.audio.play('demolish');
    this.start = null;
    this.hover(h);
  }
  deactivate() {
    clearSel(this.s);
  }
}

// ------------------------------------------------------------------ fences

export class FenceTool extends Tool {
  name = 'fence';
  private ghost: THREE.Mesh;
  constructor(s: Session, public type: number) {
    super(s);
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(TILE, 1.1, 0.25), ghostMatOk);
  }
  activate() {
    this.s.view.root.add(this.ghost);
  }
  deactivate() {
    disposeGhost(this.ghost);
  }
  hover(h: Hit | null) {
    if (!h) return;
    const w = this.s.sim.park.world;
    const d = h.edge;
    const cx = (h.tx + 0.5) * TILE + DX[d] * (TILE / 2 - 0.15);
    const cz = (h.tz + 0.5) * TILE + DZ[d] * (TILE / 2 - 0.15);
    this.ghost.position.set(cx, w.heightAt(cx, cz) + 0.55, cz);
    this.ghost.rotation.y = d % 2 === 0 ? Math.PI / 2 : 0;
    const ok = w.isOwned(h.tx, h.tz);
    this.ghost.material = ok ? ghostMatOk : ghostMatBad;
    const f = FENCES.find((f) => f.id === this.type);
    this.tip = ok ? `${f?.name} · ${formatMoney(f?.cost ?? 0)}` : 'You don\'t own this land';
    this.tipBad = !ok;
  }
  down(h: Hit | null, e: PointerEvent) {
    if (!h || e.button !== 0) return;
    if (this.s.sim.park.placeFence(h.tx, h.tz, h.edge, this.type)) this.s.audio.play('place_small');
  }
  drag(h: Hit | null) {
    if (!h) return;
    this.hover(h);
    const w = this.s.sim.park.world;
    if (w.isOwned(h.tx, h.tz) && w.fence[w.idx(h.tx, h.tz) * 4 + h.edge] !== this.type) this.s.sim.park.placeFence(h.tx, h.tz, h.edge, this.type);
  }
}

// ------------------------------------------------------------------ coaster station

export class StationTool extends Tool {
  name = 'station';
  dir = 0;
  private ghost = new THREE.Group();
  constructor(s: Session, public styleId: string, public cars = 4) {
    super(s);
    this.dir = s.lastRot;
  }
  activate() {
    this.s.view.root.add(this.ghost);
    this.s.view.terrain.U.uGrid.value = 1;
  }
  deactivate() {
    disposeGhost(this.ghost);
    this.s.view.terrain.U.uGrid.value = 0;
    clearSel(this.s);
  }
  hover(h: Hit | null) {
    if (!h) return;
    const b = this.s.sim.builder;
    const chk = b.checkStation(this.styleId, h.tx, h.tz, this.dir, this.cars);
    const n = b.stationPieces(this.cars);
    const x1 = h.tx + DX[this.dir] * (n - 1);
    const z1 = h.tz + DZ[this.dir] * (n - 1);
    sel(this.s, h.tx, h.tz, x1, z1, chk.ok ? 0x7fd8ff : 0xff5a5a);
    disposeGhost(this.ghost);
    this.ghost = new THREE.Group();
    this.s.view.root.add(this.ghost);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(1.2, 3, 3), chk.ok ? ghostMatOk : ghostMatBad);
    arrow.rotation.x = Math.PI / 2;
    const yaw = dirAngle(this.dir);
    arrow.rotation.z = 0;
    const holder = new THREE.Group();
    holder.add(arrow);
    holder.rotation.y = yaw;
    holder.position.set((x1 + 0.5 + DX[this.dir] * 0.8) * TILE, (chk.h ?? 2) + 1, (z1 + 0.5 + DZ[this.dir] * 0.8) * TILE);
    this.ghost.add(holder);
    const style = COASTER.get(this.styleId)!;
    this.tip = chk.ok ? `${style.name} station · ${formatMoney(chk.cost)} · R to rotate` : chk.reason ?? '';
    this.tipBad = !chk.ok;
  }
  down(h: Hit | null, e: PointerEvent) {
    if (!h || e.button !== 0) return;
    const r = this.s.sim.builder.createCoaster(this.styleId, h.tx, h.tz, this.dir, this.cars);
    if (r) {
      this.s.setTool(null);
      this.s.ui.openCoasterBuilder(r);
    }
  }
  key(e: KeyboardEvent) {
    if (e.code === 'KeyR') {
      this.dir = (this.dir + 1) & 3;
      this.s.lastRot = this.dir;
      if (this.s.lastHit) this.hover(this.s.lastHit);
      return true;
    }
    return false;
  }
}

// ------------------------------------------------------------------ move entrance / exit

export class PortalTool extends Tool {
  name = 'portal';
  constructor(s: Session, public ride: RideEntity, public which: 'entrance' | 'exit') {
    super(s);
  }
  hover(h: Hit | null) {
    if (!h) return;
    const p = this.s.sim.park;
    const free = !p.tileFree(h.tx, h.tz);
    sel(this.s, h.tx, h.tz, h.tx, h.tz, free ? 0x7fd8ff : 0xff5a5a);
    this.tip = `Place ${this.which} next to ${this.ride.name}`;
    this.tipBad = !free;
  }
  down(h: Hit | null, e: PointerEvent) {
    if (!h || e.button !== 0) return;
    if (this.s.sim.park.movePortal(this.ride, this.which, h.tx, h.tz)) {
      this.s.audio.play('place_small');
      this.s.setTool(null);
      this.s.ui.openEntity(this.ride);
    }
  }
  deactivate() {
    clearSel(this.s);
  }
}

// ------------------------------------------------------------------ staff patrol

export class PatrolTool extends Tool {
  name = 'patrol';
  private start: Hit | null = null;
  constructor(s: Session, public staffId: number) {
    super(s);
  }
  hover(h: Hit | null) {
    if (!h) return;
    const a = this.start ?? h;
    sel(this.s, Math.min(a.tx, h.tx), Math.min(a.tz, h.tz), Math.max(a.tx, h.tx), Math.max(a.tz, h.tz), 0xb08aff);
    this.tip = 'Drag to set a patrol area';
  }
  down(h: Hit | null, e: PointerEvent) {
    if (!h || e.button !== 0) return;
    this.start = h;
  }
  drag(h: Hit | null) {
    this.hover(h);
  }
  up(h: Hit | null) {
    if (!h || !this.start) return;
    const st = this.s.sim.staff.list.find((s) => s.id === this.staffId);
    if (st) {
      const w = this.s.sim.park.world;
      const tiles: number[] = [];
      for (let z = Math.min(this.start.tz, h.tz); z <= Math.max(this.start.tz, h.tz); z++)
        for (let x = Math.min(this.start.tx, h.tx); x <= Math.max(this.start.tx, h.tx); x++) if (w.inBounds(x, z)) tiles.push(w.idx(x, z));
      st.patrol = tiles;
      this.s.sim.park.toast(`Patrol area set for ${st.name.split(' (')[0]}`, 'good');
    }
    this.start = null;
    this.s.setTool(null);
  }
  deactivate() {
    clearSel(this.s);
  }
}

export { PATH_SURFACES, QUEUE_COST, DEF, STAFF };
