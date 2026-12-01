/**
 * ParkView: keeps all visual systems in sync with the simulation.
 */
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import { GameSim } from '../sim/game';
import { TILE, World } from '../sim/world';
import { Graphics } from './graphics';
import { TerrainView } from './terrain';
import { WaterView } from './water';
import { TreeSystem, Species } from './trees';
import { PathView } from './pathview';
import { PeopleView, SeatAssignment } from './people';
import { CoasterView } from './coasterview';
import { buildProp, buildParkGate, buildRidePortal, fenceSegment, ModelInstance } from './models/props';
import { buildShop } from './models/shops';
import { buildRide, rideMainColor, RideAnimCtx } from './models/rides';
import { FireworksView } from './fireworks';
import { OverlayView } from './overlay';
import { CloudShadows } from './clouds';
import { ThoughtBubbles } from './thoughts';
import { ModelBuilder } from './models/kit';
import { Entity, RideEntity, footprintSize } from '../sim/entities';
import { def, RideDef } from '../data/defs';
import { dirAngle, DX, DZ } from '../util/math';
import { setNightFactor } from './assets';
import { Rng } from '../util/rng';
import { QualitySettings } from './quality';
import { MapGenResult } from '../sim/mapgen';
import { GrassSystem } from './grass';

interface EntityVisual {
  e: Entity;
  root: THREE.Object3D;
  inst?: ModelInstance;
  /** group holding inst.root, placed at the footprint */
  holder?: THREE.Group;
  /** colors the flat ride model was built with */
  paintKey?: string;
  /** static scenery drawn through its chunk's merged batch (the original stays for picking) */
  batch?: string;
  portals?: THREE.Object3D[];
  coaster?: CoasterView;
}

/** a prop can join a merged batch if it is made only of ordinary meshes */
function batchable(o: THREE.Object3D): boolean {
  let ok = true;
  o.traverse((c) => {
    const any = c as any;
    if (any.isInstancedMesh || any.isPoints || any.isLine || any.isSprite || any.isSkinnedMesh || any.isLight) ok = false;
    if (any.isMesh && Array.isArray(any.material)) ok = false;
  });
  return ok;
}

const PORTAL_FLOOR = {
  entrance: new THREE.MeshStandardMaterial({ color: 0x5a7a9a, roughness: 0.8 }),
  exit: new THREE.MeshStandardMaterial({ color: 0x8a6a6a, roughness: 0.8 }),
};

const paintKey = (r: RideEntity) => `${r.colors.a}:${r.colors.b}:${r.colors.c}`;

/** Free geometries (unless shared) and per-instance materials of a model */
function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.geometry && !(m.geometry as any).__shared) m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mt of mats) if (mt?.userData?.disposable) mt.dispose();
  });
}

export class ParkView {
  readonly root = new THREE.Group();
  terrain: TerrainView;
  water: WaterView;
  trees = new TreeSystem();
  paths: PathView;
  people = new PeopleView();
  fences = new THREE.Group();
  private fenceChunks = new Map<number, THREE.Group>();
  private visuals = new Map<number, EntityVisual>();
  readonly fireworks: FireworksView;
  /** merged static scenery per 16x16-tile chunk */
  private batches = new Map<string, { group: THREE.Group; members: Set<number> }>();
  private dirtyBatches = new Set<string>();
  readonly overlay: OverlayView;
  readonly clouds: CloudShadows;
  readonly thoughts: ThoughtBubbles;
  /** thought bubbles over guests' heads (off in photo mode) */
  showThoughts = true;
  private tmpV2 = new THREE.Vector2();
  private gate: THREE.Group | null = null;
  private rain: THREE.InstancedMesh;
  private rainData: Float32Array;
  private snow: THREE.InstancedMesh;
  private unsub: (() => void)[] = [];
  time = 0;
  private hAt: ((cx: number, cz: number) => number) | null = null;
  grass: GrassSystem;

  constructor(public sim: GameSim, public gfx: Graphics) {
    const p = sim.park;
    const w = p.world;
    this.terrain = new TerrainView(w);
    this.terrain.buildAll();
    const ocean = !!sim.gen?.ocean || p.mapStyle === 'island';
    this.hAt = this.terrain.buildCountryside(p.seed, 96);
    this.water = new WaterView(w.size, this.terrain.heightTex, ocean);
    this.water.setLevel(w.waterLevel);
    this.terrain.U.uWater.value = w.waterLevel;
    gfx.water = this.water;
    this.grass = new GrassSystem(w, this.terrain.heightTex);
    this.paths = new PathView(w);
    this.paths.extraConnect = (x, z, d) => this.portalConnect(x, z, d);
    this.paths.buildAll();
    this.root.add(this.terrain.group, this.water.mesh, this.trees.group, this.paths.group, this.fences, this.people.group);
    gfx.scene.add(this.root);
    this.fireworks = new FireworksView(this.root);
    this.overlay = new OverlayView(sim, this.root);
    this.clouds = new CloudShadows(this.root, gfx.sun);
    this.thoughts = new ThoughtBubbles(this.root);
    this.fireworks.onSound = (id, vol) => p.events.emit('sound', { id, vol });
    CoasterView.onSplash = (x, y, z, k) => {
      const d = gfx.camera.position.distanceTo(new THREE.Vector3(x, y, z));
      if (d < 220) p.events.emit('sound', { id: 'splash', vol: Math.min(1, (1.2 - d / 200) * (0.5 + k * 0.5)) });
    };
    gfx.reflectionHidden = [this.people.group, this.paths.group, this.fences];
    this.grass.setLevel(gfx.q.grass, this.root);
    if (this.grass.mesh) gfx.reflectionHidden.push(this.grass.mesh);
    // gate
    this.gate = buildParkGate(p.name);
    const ent = w.parkEntrance;
    this.gate.position.set((ent.x + 0.5) * TILE, w.pathCenterH(ent.x, ent.z) + 0.1, (ent.z + 0.5) * TILE);
    this.root.add(this.gate);
    this.rebuildFences(true);
    for (const e of p.entities.values()) this.addEntity(e);
    this.addDecorTrees(sim.gen);
    // events
    this.unsub.push(p.events.on('entityAdded', (e) => this.addEntity(e)));
    this.unsub.push(p.events.on('entityRemoved', (e) => this.removeEntity(e)));
    this.unsub.push(p.events.on('entityChanged', (e) => this.changeEntity(e)));
    // weather particles
    const rainGeo = new THREE.PlaneGeometry(0.02, 0.7);
    const rainMat = new THREE.MeshBasicMaterial({ color: 0xaec4d8, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
    this.rain = new THREE.InstancedMesh(rainGeo, rainMat, 5000);
    this.rain.frustumCulled = false;
    this.rain.count = 0;
    this.rainData = new Float32Array(5000 * 3);
    for (let i = 0; i < 5000; i++) {
      this.rainData[i * 3] = (Math.random() - 0.5) * 120;
      this.rainData[i * 3 + 1] = Math.random() * 60;
      this.rainData[i * 3 + 2] = (Math.random() - 0.5) * 120;
    }
    const snowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false });
    this.snow = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 4, 3), snowMat, 3000);
    this.snow.frustumCulled = false;
    this.snow.count = 0;
    this.root.add(this.rain, this.snow);
    // water bounding box for reflection culling
    let wx0 = Infinity, wz0 = Infinity, wx1 = -Infinity, wz1 = -Infinity;
    for (let z = 0; z < w.size; z++) for (let x = 0; x < w.size; x++) if (w.isWater(x, z)) {
      wx0 = Math.min(wx0, x); wz0 = Math.min(wz0, z); wx1 = Math.max(wx1, x); wz1 = Math.max(wz1, z);
    }
    const waterBox = ocean ? new THREE.Box3(new THREE.Vector3(-3000, w.waterLevel - 1, -3000), new THREE.Vector3(3000, w.waterLevel + 1, 3000))
      : isFinite(wx0) ? new THREE.Box3(new THREE.Vector3(wx0 * TILE, w.waterLevel - 1, wz0 * TILE), new THREE.Vector3((wx1 + 1) * TILE, w.waterLevel + 1, (wz1 + 1) * TILE)) : null;
    const frustum = new THREE.Frustum();
    const pm = new THREE.Matrix4();
    gfx.reflectionNeeded = () => {
      if (!waterBox) return false;
      const cam = gfx.camera;
      pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pm);
      return frustum.intersectsBox(waterBox);
    };
    sim.weather.onLightning = () => {
      gfx.lightning = 1;
      p.events.emit('sound', { id: 'thunder' });
    };
  }

  dispose() {
    for (const u of this.unsub) u();
    this.gfx.scene.remove(this.root);
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
    });
  }

  applyQuality(q: QualitySettings) {
    this.trees.setDetail(q.trees, q.foliage);
    this.people.setDetail(q.guestDetail);
    this.grass.setLevel(q.grass, this.root);
    this.gfx.reflectionHidden = [this.people.group, this.paths.group, this.fences];
    if (this.grass.mesh) this.gfx.reflectionHidden.push(this.grass.mesh);
  }

  private portalConnect(x: number, z: number, d: number): boolean {
    const w = this.sim.park.world;
    const nx = x + DX[d];
    const nz = z + DZ[d];
    if (!w.inBounds(nx, nz)) return false;
    const ni = w.idx(nx, nz);
    if (ni === this.sim.park.gateTile) return true;
    const occ = w.occ[ni];
    if (occ <= 0) {
      // shop fronts: no curb in front of a shop counter
      return false;
    }
    const e = this.sim.park.entities.get(occ);
    if (!e) return false;
    if (e.kind === 'ride') {
      for (const pt of [e.entrance, e.exit]) if (pt && pt.x === nx && pt.z === nz && ((pt.dir + 2) & 3) === d) return true;
    }
    if (e.kind === 'shop') {
      const dd = def(e.defId);
      const fdir = ((1 + e.rot) & 3);
      if (dd.w === 1 && dd.d === 1 && ((fdir + 2) & 3) === d) return true;
    }
    return false;
  }

  private addDecorTrees(gen: MapGenResult | null) {
    if (!this.hAt) return;
    const w = this.sim.park.world;
    const rng = new Rng(this.sim.park.seed + 99);
    const ocean = this.sim.park.mapStyle === 'island';
    if (ocean) return;
    let id = 10_000_000;
    const S = w.size;
    for (let i = 0; i < 4200; i++) {
      const cx = rng.range(-90, S + 90);
      const cz = rng.range(-90, S + 90);
      if (cx > -1 && cz > -1 && cx < S + 1 && cz < S + 1) continue;
      const h = this.hAt(cx, cz);
      if (h < w.waterLevel + 0.8) continue;
      const sp: Species = rng.weighted(['oak', 'pine', 'birch', 'maple', 'cypress'] as Species[], [3, 4, 2, 2, 1]);
      this.trees.add({ id: id++, decor: true, species: sp, variant: rng.int(0, 4), x: cx * TILE, y: h - 0.3, z: cz * TILE, rot: rng.range(0, 6.28), scale: rng.range(0.8, 1.25), tint: rng.next() });
    }
    void gen;
  }

  // ------------------------------------------------------------------ entities
  private placeRoot(e: Entity, o: THREE.Object3D) {
    const dd = def(e.defId);
    const [W, D] = footprintSize(dd, e.rot);
    const cx = (e.x + W / 2) * TILE;
    const cz = (e.z + D / 2) * TILE;
    const ox = (e as any).ox ?? 0;
    const oz = (e as any).oz ?? 0;
    o.position.set(cx + ox, e.baseH, cz + oz);
    o.rotation.y = dirAngle((1 + e.rot) & 3);
  }

  addEntity(e: Entity) {
    if (this.visuals.has(e.id)) this.removeEntity(e);
    const w = this.sim.park.world;
    if (e.kind === 'tree') {
      const wx = (e.x + 0.5) * TILE + e.ox;
      const wz = (e.z + 0.5) * TILE + e.oz;
      this.trees.add({ id: e.id, species: e.species as Species, variant: e.variant, x: wx, y: w.heightAt(wx, wz) - 0.1, z: wz, rot: e.yaw, scale: e.scale, tint: e.tint });
      this.visuals.set(e.id, { e, root: new THREE.Object3D() });
      return;
    }
    const v: EntityVisual = { e, root: new THREE.Group() };
    if (e.kind === 'scenery') {
      v.inst = buildProp(e.defId, e.id);
    } else if (e.kind === 'shop') {
      v.inst = buildShop(e.defId);
    } else if (e.kind === 'ride') {
      if (e.rideType === 'tracked') {
        v.coaster = new CoasterView(e, (x, z) => w.heightAt(x, z));
        v.coaster.rebuild();
        v.root.add(v.coaster.group);
      } else {
        v.inst = buildRide(e.defId, e.colors);
        v.paintKey = paintKey(e);
      }
    }
    if (v.inst) {
      const holder = new THREE.Group();
      holder.add(v.inst.root);
      this.placeRoot(e, holder);
      v.root.add(holder);
      v.holder = holder;
      // still scenery and shops are drawn through a merged per-chunk batch
      if ((e.kind === 'scenery' || e.kind === 'shop') && !v.inst.update && batchable(holder)) {
        holder.visible = false;
        this.joinBatch(v, e);
      }
    }
    if (e.kind === 'ride') this.buildPortals(v, e);
    this.visuals.set(e.id, v);
    this.root.add(v.root);
    v.root.userData.entityId = e.id;
    v.root.traverse((o) => (o.userData.entityId = e.id));
  }

  private buildPortals(v: EntityVisual, r: RideEntity) {
    if (v.portals) for (const p of v.portals) v.root.remove(p);
    v.portals = [];
    const w = this.sim.park.world;
    const col = r.rideType === 'tracked' ? (r.colors.a || 0x2f6ad8) : rideMainColor(r.defId, r.colors);
    for (const [pt, kind] of [[r.entrance, 'entrance'], [r.exit, 'exit']] as const) {
      if (!pt) continue;
      const g = buildRidePortal(kind, kind === 'entrance' ? col : 0x8a3a3a, kind === 'entrance' ? r.name : 'EXIT');
      g.position.set((pt.x + 0.5) * TILE, w.tileMaxH(pt.x, pt.z), (pt.z + 0.5) * TILE);
      g.rotation.y = dirAngle(pt.dir);
      // floor
      const mb = new ModelBuilder();
      const fm = new THREE.Mesh(new THREE.BoxGeometry(TILE - 0.2, 0.2, TILE - 0.2), PORTAL_FLOOR[kind]);
      fm.position.y = 0.05;
      fm.receiveShadow = true;
      g.add(fm);
      void mb;
      g.traverse((o) => (o.userData.entityId = r.id));
      v.root.add(g);
      v.portals.push(g);
    }
    // gates never move: draw them through the chunk batch, keep the originals for picking
    if (v.portals.length && v.portals.every(batchable)) {
      for (const g of v.portals) g.visible = false;
      if (v.batch) this.dirtyBatches.add(v.batch);
      else this.joinBatch(v, r);
    }
  }

  removeEntity(e: Entity) {
    const v = this.visuals.get(e.id);
    if (!v) return;
    if (e.kind === 'tree') this.trees.remove(e.id);
    if (v.batch) {
      this.batches.get(v.batch)?.members.delete(e.id);
      this.dirtyBatches.add(v.batch);
    }
    this.root.remove(v.root);
    disposeTree(v.root);
    this.visuals.delete(e.id);
  }

  changeEntity(e: Entity) {
    const v = this.visuals.get(e.id);
    if (!v) return this.addEntity(e);
    if (e.kind === 'ride') {
      if (v.coaster) v.coaster.rebuild();
      else if (v.paintKey !== paintKey(e)) this.repaintFlatRide(v, e);
      this.buildPortals(v, e);
      v.root.traverse((o) => (o.userData.entityId = e.id));
    } else if (e.kind === 'tree' || e.kind === 'scenery') {
      this.addEntity(e);
    }
  }

  /** Rebuild a flat ride's model with its new colors (animation restarts from rest) */
  private repaintFlatRide(v: EntityVisual, r: RideEntity) {
    if (v.holder) {
      v.root.remove(v.holder);
      disposeTree(v.holder);
    }
    v.inst = buildRide(r.defId, r.colors);
    v.paintKey = paintKey(r);
    const holder = new THREE.Group();
    holder.add(v.inst.root);
    this.placeRoot(r, holder);
    v.root.add(holder);
    v.holder = holder;
  }

  private joinBatch(v: EntityVisual, e: Entity) {
    v.batch = `${Math.floor(e.x / 16)}:${Math.floor(e.z / 16)}`;
    let b = this.batches.get(v.batch);
    if (!b) this.batches.set(v.batch, (b = { group: new THREE.Group(), members: new Set() }));
    b.members.add(e.id);
    this.dirtyBatches.add(v.batch);
  }

  /** Merge every static prop of a chunk into one mesh per material */
  private rebuildBatch(key: string) {
    const b = this.batches.get(key);
    if (!b) return;
    for (const m of b.group.children) (m as THREE.Mesh).geometry.dispose();
    b.group.clear();
    if (!b.members.size) {
      this.root.remove(b.group);
      this.batches.delete(key);
      return;
    }
    const parts = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; cast: boolean; receive: boolean }>();
    for (const id of b.members) {
      const v = this.visuals.get(id);
      if (!v) continue;
      // rides contribute their entrance and exit gates; scenery and shops their whole model
      const objs = v.e.kind === 'ride' ? v.portals ?? [] : v.holder ? [v.holder] : [];
      for (const obj of objs) {
      obj.updateMatrixWorld(true);
      obj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || Array.isArray(m.material)) return;
        const g = m.geometry;
        const attrs = Object.keys(g.attributes).sort().join(',');
        const k = `${m.material.uuid}|${attrs}|${g.index ? 1 : 0}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}`;
        let p = parts.get(k);
        if (!p) parts.set(k, (p = { mat: m.material, geos: [], cast: m.castShadow, receive: m.receiveShadow }));
        const c = g.clone();
        c.applyMatrix4(m.matrixWorld);
        p.geos.push(c);
      });
      }
    }
    for (const p of parts.values()) {
      const merged = p.geos.length === 1 ? p.geos[0] : mergeGeometries(p.geos, false);
      if (p.geos.length > 1) for (const g of p.geos) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, p.mat);
      mesh.castShadow = p.cast;
      mesh.receiveShadow = p.receive;
      mesh.matrixAutoUpdate = false;
      b.group.add(mesh);
    }
    if (!b.group.parent) this.root.add(b.group);
  }

  // ------------------------------------------------------------------ fences
  rebuildFences(all = false) {
    const w = this.sim.park.world;
    const ids = all ? Array.from({ length: w.chunksPerSide ** 2 }, (_, i) => i) : [...w.dirtyFences];
    w.dirtyFences.clear();
    const C = World.CHUNK;
    const per = w.chunksPerSide;
    for (const id of ids) {
      const old = this.fenceChunks.get(id);
      if (old) {
        old.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        this.fences.remove(old);
      }
      const mb = new ModelBuilder();
      const x0 = (id % per) * C;
      const z0 = Math.floor(id / per) * C;
      let any = false;
      for (let z = z0; z < Math.min(w.size, z0 + C); z++)
        for (let x = x0; x < Math.min(w.size, x0 + C); x++) {
          const i = w.idx(x, z);
          for (let d = 0; d < 4; d++) {
            const type = w.fence[i * 4 + d];
            if (!type) continue;
            any = true;
            // edge endpoints, inset slightly into the tile
            const cx = (x + 0.5) * TILE;
            const cz = (z + 0.5) * TILE;
            const ex = cx + DX[d] * (TILE / 2 - 0.15);
            const ez = cz + DZ[d] * (TILE / 2 - 0.15);
            const px = -DZ[d];
            const pz = DX[d];
            const a = new THREE.Vector3(ex - px * TILE / 2, 0, ez - pz * TILE / 2);
            const b = new THREE.Vector3(ex + px * TILE / 2, 0, ez + pz * TILE / 2);
            const ga = w.heightAt(a.x, a.z);
            const gb = w.heightAt(b.x, b.z);
            a.y = ga;
            b.y = gb;
            fenceSegment(type, mb, a, b, ga, gb);
          }
        }
      if (!any) {
        this.fenceChunks.delete(id);
        continue;
      }
      const g = mb.build('fences');
      this.fenceChunks.set(id, g);
      this.fences.add(g);
    }
  }

  // ------------------------------------------------------------------ per frame
  update(dt: number, alpha: number) {
    this.time += dt;
    const sim = this.sim;
    const p = sim.park;
    const w = p.world;
    const gfx = this.gfx;
    // terrain/paths dirty
    if (w.dirtyTerrain.size) {
      this.terrain.update();
      this.paths.buildAll();
      this.rebuildFences(true);
      for (const v of this.visuals.values()) if (v.e.kind === 'ride') this.buildPortals(v, v.e);
    }
    this.paths.update(6);
    if (w.dirtyFences.size) this.rebuildFences();
    for (const k of this.dirtyBatches) {
      this.rebuildBatch(k);
      this.dirtyBatches.delete(k);
      break; // one chunk per frame
    }
    this.overlay.update(dt, w.terrainVersion * 100000 + w.pathVersion);
    // environment
    const wt = sim.weather;
    gfx.updateEnvironment(p.clock.hour, p.clock.yearFrac, wt.cloud, wt.overcast, dt, dt);
    const sky = gfx.sky;
    setNightFactor(sky.lightsOn);
    this.clouds.update(dt, gfx.focus, sky.sunDir, wt.cloud, wt.overcast, wt.wind);
    this.paths.setNight(sky.lightsOn);
    const wu = this.water.material.uniforms;
    wu.uTime.value += dt;
    wu.uSunDir.value.copy(sky.sunDir.y > 0 ? sky.sunDir : sky.moonDir);
    wu.uSunColor.value.copy(sky.sunColor);
    wu.uSunI.value = gfx.sun.intensity;
    wu.uAmbient.value.copy(gfx.horizon).multiplyScalar(0.9);
    wu.uRain.value = wt.rain;
    const U = this.terrain.U;
    U.uTime.value = this.time;
    U.uWet.value += ((wt.rain > 0.3 ? 1 : 0) - U.uWet.value) * Math.min(1, dt * (wt.rain > 0.3 ? 0.05 : 0.02));
    U.uSnow.value += ((wt.snow > 0.5 ? 0.85 : 0) - U.uSnow.value) * Math.min(1, dt * 0.01);
    const yf = p.clock.yearFrac;
    const autumn = Math.max(0, Math.sin((yf - 0.62) * Math.PI * 3)) * (yf > 0.62 && yf < 0.95 ? 1 : 0);
    const winter = yf < 0.15 || yf > 0.92 ? 1 : 0;
    U.uSeason.value.set(1 + autumn * 0.15 - winter * 0.1, 1 - autumn * 0.08 - winter * 0.12, 1 - autumn * 0.25 - winter * 0.05);
    this.trees.setSeason(yf);
    // grass
    const S = w.size;
    this.grass.updateMask((i) => {
      if (w.pathType[i]) return false;
      const o = w.occ[i];
      if (o !== 0) {
        const e = p.entities.get(o);
        if (!e || e.kind !== 'tree') return false;
      }
      const x = i % S;
      const z = (i - x) / S;
      if (w.tileMinH(x, z) < w.waterLevel + 0.45) return false;
      if (w.tileMaxH(x, z) - w.tileMinH(x, z) > 2) return false;
      const sf = w.surface[i];
      if (sf === 1 || sf === 2 || sf === 3) return false;
      if (p.trackTiles.has(i)) return false;
      return true;
    }, w.pathVersion * 7 + w.terrainVersion, p.entities.size);
    const sunCol = sky.sunColor.clone().multiplyScalar(gfx.sun.intensity * 0.32);
    this.grass.update(gfx.focus, this.time, wt.wind, sunCol, sky.sunDir.y > 0 ? sky.sunDir : sky.moonDir, gfx.horizon.clone().multiplyScalar(0.75), U.uSeason.value);
    this.trees.update(dt, gfx.camera, this.time);
    CoasterView.tick(dt);
    (this.trees as any).windUniforms;
    // entities
    const ctxBase = { hour: p.clock.hour };
    const seats: SeatAssignment[] = [];
    const camPos = gfx.camera.position;
    for (const v of this.visuals.values()) {
      const e = v.e;
      if (e.kind === 'scenery' && v.inst?.update) {
        const dx = (e.x * TILE) - camPos.x;
        const dz = (e.z * TILE) - camPos.z;
        if (dx * dx + dz * dz < 250 * 250) v.inst.update(this.time, dt, ctxBase);
      } else if (e.kind === 'ride') {
        if (e.rideType === 'flat' && v.inst?.update) {
          const d = def(e.defId) as RideDef;
          const ctx: RideAnimCtx = { phase: e.phase, cycleT: e.cycleT, cycle: d.cycle, status: e.status, night: sky.lightsOn };
          v.inst.update(this.time, dt, ctx);
          const sts = v.inst.seats ?? [];
          for (let i = 0; i < e.riders.length && i < sts.length; i++) {
            const g = sim.guests.map.get(e.riders[i]);
            if (g) seats.push({ obj: sts[i], guest: g, thrill: e.phase === 'running' ? 1 : 0 } as SeatAssignment);
          }
        } else if (v.coaster) {
          const rt = sim.rides.rt.get(e.id);
          v.coaster.updateTrains(rt?.path, rt?.trains, this.time, dt);
          if (rt?.trains) {
            rt.trains.forEach((t, ti) => {
              const sm = v.coaster!.seatMap[ti] ?? [];
              for (let i = 0; i < t.riders.length && i < sm.length; i++) {
                const g = sim.guests.map.get(t.riders[i]);
                if (g) seats.push({ obj: sm[i], guest: g, thrill: t.mode === 'running' ? 1 : 0 } as SeatAssignment);
              }
            });
          }
        }
      }
    }
    this.people.update(sim.guests.list, sim.staff.list, seats, alpha, gfx.camera, this.time, wt.raining);
    this.thoughts.update(sim.guests.list, gfx.camera, p.clock.t, this.showThoughts && this.people.group.visible);
    this.fireworks.update(dt, sim.fireworks.show, p.clock.t, gfx.camera, gfx.renderer.getDrawingBufferSize(this.tmpV2).y);
    this.updateParticles(dt);
  }

  private updateParticles(dt: number) {
    const wt = this.sim.weather;
    const cam = this.gfx.camera.position;
    const n = Math.floor(wt.rain * 5000);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(cam.x - this.gfx.focus.x, cam.z - this.gfx.focus.z));
    const s = new THREE.Vector3(1, 1, 1);
    const v = new THREE.Vector3();
    const fx = this.gfx.focus.x;
    const fz = this.gfx.focus.z;
    const fy = this.gfx.focus.y;
    for (let i = 0; i < n; i++) {
      let y = this.rainData[i * 3 + 1] - dt * 28;
      if (y < 0) y += 60;
      this.rainData[i * 3 + 1] = y;
      v.set(fx + this.rainData[i * 3], fy + y - 5, fz + this.rainData[i * 3 + 2]);
      m.compose(v, q, s);
      this.rain.setMatrixAt(i, m);
    }
    this.rain.count = n;
    this.rain.instanceMatrix.needsUpdate = true;
    const ns = Math.floor(wt.snow * 3000);
    for (let i = 0; i < ns; i++) {
      const bx = this.rainData[i * 3];
      const bz = this.rainData[i * 3 + 2];
      const y = ((this.rainData[i * 3 + 1] * 0.37 - this.time * 1.6) % 50 + 50) % 50;
      v.set(fx + bx + Math.sin(this.time + i) * 0.6, fy + y - 5, fz + bz + Math.cos(this.time * 0.7 + i) * 0.6);
      m.makeTranslation(v.x, v.y, v.z);
      this.snow.setMatrixAt(i, m);
    }
    this.snow.count = ns;
    this.snow.instanceMatrix.needsUpdate = true;
  }

  /** objects that can be clicked (for picking entities) */
  pickables(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const v of this.visuals.values()) if (v.e.kind !== 'tree') out.push(v.root);
    return out;
  }
}
