/**
 * Path rendering per chunk: surfaces, curbs, skirts, elevated decks & supports, queue railings,
 * path furniture (benches, bins, lamps with night light pools), litter and vomit.
 */
import * as THREE from 'three';
import { World, TILE, PATH_SURFACES, Addon } from '../sim/world';
import { GeoBuilder } from './geo';
import { M, Tex, GlowTex } from './assets';
import { DX, DZ } from '../util/math';
import { ModelBuilder, T } from './models/kit';

const SURF_Y = 0.1;

type PartMap = Map<THREE.Material, GeoBuilder>;

function part(parts: PartMap, mat: THREE.Material) {
  let g = parts.get(mat);
  if (!g) parts.set(mat, (g = new GeoBuilder()));
  return g;
}

/** Prebuilt furniture prototypes as (material, geometry) lists in local space (origin at base) */
interface Proto {
  parts: { mat: THREE.Material; geo: THREE.BufferGeometry }[];
}

function protoFrom(mb: ModelBuilder): Proto {
  const grp = mb.build();
  const parts: Proto['parts'] = [];
  for (const c of grp.children) {
    const m = c as THREE.Mesh;
    parts.push({ mat: m.material as THREE.Material, geo: m.geometry });
  }
  return { parts };
}

function makeBench(broken = false): Proto {
  const mb = new ModelBuilder();
  const wood = M.wood(0xc08850, 1, 1);
  const iron = M.paint(0x1f2a24, 0.6, 0.6);
  const tilt = broken ? 0.35 : 0;
  // cast iron legs (sides)
  for (const x of [-0.75, 0.75]) {
    mb.box(iron, 0.06, 0.45, 0.5, T(x, 0.22, 0, 0, 0, broken && x > 0 ? tilt : 0));
    mb.box(iron, 0.06, 0.5, 0.06, T(x, 0.68, -0.2, -0.15, 0, 0));
    mb.box(iron, 0.06, 0.06, 0.45, T(x, 0.62, 0.02, 0, 0, 0));
  }
  // seat slats
  for (let i = 0; i < 4; i++) mb.box(wood, 1.7, 0.04, 0.09, T(0, 0.46, -0.16 + i * 0.11, 0, 0, broken && i === 1 ? 0.25 : 0), 0.01);
  // back slats
  for (let i = 0; i < 3; i++) mb.box(wood, 1.7, 0.09, 0.035, T(0, 0.62 + i * 0.12, -0.25 - i * 0.03, -0.25, 0, 0), 0.01);
  return protoFrom(mb);
}

function makeBin(): Proto {
  const mb = new ModelBuilder();
  const green = M.paint(0x2c5a3a, 0.7, 0.5);
  mb.lathe(green, [[0, 0], [0.24, 0], [0.27, 0.05], [0.25, 0.85], [0.28, 0.88], [0.28, 0.92], [0, 0.92]], T(), 18);
  mb.lathe(M.paint(0x1d2b22, 0.6, 0.6), [[0, 0.92], [0.3, 0.92], [0.3, 0.98], [0.12, 1.05], [0.04, 1.08], [0, 1.08]], T(), 18);
  // vertical ribs
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    mb.box(M.paint(0x234a30, 0.7, 0.5), 0.03, 0.8, 0.03, T(Math.cos(a) * 0.265, 0.45, Math.sin(a) * 0.265));
  }
  return protoFrom(mb);
}

function makeLamp(broken = false): Proto {
  const mb = new ModelBuilder();
  const iron = M.paint(0x1c2420, 0.5, 0.7);
  const lean = broken ? 0.2 : 0;
  const m = (x: number, y: number, z: number, ry = 0) => T(x + Math.sin(lean) * y, y, z, 0, ry, -lean);
  mb.lathe(iron, [[0, 0], [0.16, 0], [0.16, 0.08], [0.1, 0.16], [0.07, 0.4], [0.06, 0.42], [0, 0.42]], m(0, 0, 0), 14);
  mb.cyl(iron, 0.045, 0.06, 3.0, m(0, 1.9, 0), 10);
  mb.torus(iron, 0.07, 0.025, m(0, 0.9, 0, 0), 6, 12);
  // ornate arms and lantern
  mb.cyl(iron, 0.09, 0.05, 0.12, m(0, 3.45, 0), 10);
  mb.lathe(M.glass(0xfff1cc), [[0, 0], [0.16, 0.05], [0.18, 0.3], [0.14, 0.45], [0, 0.45]], m(0, 3.5, 0), 12);
  mb.sphere(broken ? M.plastic(0x333333) : M.bulb(0xffd59a, 10), 0.1, m(0, 3.72, 0), 10, 8);
  mb.lathe(iron, [[0, 0], [0.22, 0], [0.12, 0.1], [0.03, 0.22], [0, 0.26]], m(0, 3.95, 0), 12);
  mb.sphere(iron, 0.04, m(0, 4.22, 0), 6, 5);
  return protoFrom(mb);
}

function makeSign(): Proto {
  const mb = new ModelBuilder();
  const wood = M.wood(0x8a6a4a, 1, 2);
  mb.cyl(wood, 0.06, 0.07, 2.6, T(0, 1.3, 0), 8);
  mb.sphere(M.paint(0xe8c050, 0.3, 0.9), 0.08, T(0, 2.65, 0), 8, 6);
  const cols = [0x2f6ad8, 0xd83a3a, 0x2fae6a];
  for (let i = 0; i < 3; i++) {
    const y = 2.25 - i * 0.42;
    const yaw = [0.3, 2.1, -1.2][i];
    const g = mb.g(M.paint(cols[i], 0.5, 0.2));
    const m = T(0, y, 0, 0, yaw, 0);
    const pts: [number, number][] = [[0.05, -0.14], [0.85, -0.14], [1.05, 0], [0.85, 0.14], [0.05, 0.14]];
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false });
    geo.rotateX(Math.PI / 2);
    g.addGeometry(geo, m);
    geo.dispose();
  }
  return protoFrom(mb);
}

const PROTOS: Record<string, Proto> = {};
function proto(k: 'bench' | 'benchB' | 'bin' | 'lamp' | 'lampB' | 'sign'): Proto {
  if (!PROTOS[k]) {
    PROTOS[k] = k === 'bench' ? makeBench() : k === 'benchB' ? makeBench(true) : k === 'bin' ? makeBin() : k === 'lamp' ? makeLamp() : k === 'sign' ? makeSign() : makeLamp(true);
  }
  return PROTOS[k];
}

let glowMat: THREE.MeshBasicMaterial | null = null;
export function lightPoolMaterial() {
  if (!glowMat) {
    glowMat = new THREE.MeshBasicMaterial({
      map: GlowTex,
      color: new THREE.Color(1.0, 0.72, 0.42),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      fog: true,
    });
  }
  return glowMat;
}

let litterMat: THREE.MeshStandardMaterial | null = null;
let vomitMat: THREE.MeshStandardMaterial | null = null;

export class PathView {
  readonly group = new THREE.Group();
  private chunks = new Map<number, THREE.Group>();
  private surfaceMats = new Map<number, THREE.Material>();
  queueMat!: THREE.Material;
  /** treat as connected (ride portals, gate) */
  extraConnect: (x: number, z: number, d: number) => boolean = () => false;

  constructor(private world: World) {
    this.group.name = 'paths';
  }

  private surfMat(type: number, queue: boolean): THREE.Material {
    if (queue) {
      if (!this.queueMat) this.queueMat = M.tex('queue', 0xb8d0e8, 1, 1);
      return this.queueMat;
    }
    let m = this.surfaceMats.get(type);
    if (!m) {
      const def = PATH_SURFACES.find((p) => p.id === type) ?? PATH_SURFACES[0];
      const t = Tex[def.tex];
      m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 });
      this.surfaceMats.set(type, m);
    }
    return m;
  }

  buildAll() {
    for (const g of this.chunks.values()) this.disposeChunk(g);
    this.chunks.clear();
    const per = this.world.chunksPerSide;
    for (let i = 0; i < per * per; i++) this.rebuildChunk(i);
    this.world.dirtyPaths.clear();
  }

  update(maxPerFrame = 4) {
    const w = this.world;
    let n = 0;
    for (const id of w.dirtyPaths) {
      this.rebuildChunk(id);
      w.dirtyPaths.delete(id);
      if (++n >= maxPerFrame) break;
    }
  }

  setNight(lightsOn: number) {
    lightPoolMaterial().opacity = lightsOn * 0.55;
  }

  private disposeChunk(g: THREE.Group) {
    g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.group.remove(g);
  }

  private connected(x: number, z: number, d: number) {
    return this.world.pathConnects(x, z, d) || this.extraConnect(x, z, d);
  }

  private rebuildChunk(id: number) {
    const w = this.world;
    const old = this.chunks.get(id);
    if (old) this.disposeChunk(old);
    const per = w.chunksPerSide;
    const C = World.CHUNK;
    const cx0 = (id % per) * C;
    const cz0 = Math.floor(id / per) * C;
    const parts: PartMap = new Map();
    const curbMat = M.stone(0xd8d4cc, 1, 1);
    const railMat = M.paint(0x3b4a5a, 0.5, 0.7);
    const queueRail = M.chrome();
    const supportMat = M.wood(0x9a7a5a, 1, 1);
    const deckMat = M.planks(0xffffff, 1, 1);
    const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    for (let z = cz0; z < Math.min(cz0 + C, w.size); z++)
      for (let x = cx0; x < Math.min(cx0 + C, w.size); x++) {
        const i = w.idx(x, z);
        const type = w.pathType[i];
        if (!type) continue;
        const queue = w.pathQueue[i] === 1;
        const x0 = x * TILE;
        const z0 = z * TILE;
        const x1 = x0 + TILE;
        const z1 = z0 + TILE;
        const hy = (lx: number, lz: number) => w.pathHeightLocal(x, z, lx, lz) + SURF_Y;
        const g = part(parts, this.surfMat(type, queue));
        const u = (v: number) => v / TILE;
        g.quad(P(x0, hy(0, 0), z0), P(x1, hy(1, 0), z0), P(x1, hy(1, 1), z1), P(x0, hy(0, 1), z1), [u(x0), u(z0), u(x1), u(z0), u(x1), u(z1), u(x0), u(z1)]);
        const elevated = w.isElevated(x, z);
        const conn = [0, 1, 2, 3].map((d) => this.connected(x, z, d));
        // edge geometry
        const corners: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
        // edge d -> corner indices
        const edgeCorners: [number, number][] = [[1, 2], [2, 3], [3, 0], [0, 1]];
        for (let d = 0; d < 4; d++) {
          const [ca, cb] = edgeCorners[d];
          const [ax, az] = corners[ca];
          const [bx, bz] = corners[cb];
          const pa = P(x0 + ax * TILE, hy(ax, az), z0 + az * TILE);
          const pb = P(x0 + bx * TILE, hy(bx, bz), z0 + bz * TILE);
          const ga = w.heightAt(pa.x, pa.z);
          const gb = w.heightAt(pb.x, pb.z);
          if (!conn[d]) {
            // skirt down to the ground (or deck thickness when elevated)
            const ya = elevated ? pa.y - 0.4 : Math.min(ga, pa.y) - 0.05;
            const yb = elevated ? pb.y - 0.4 : Math.min(gb, pb.y) - 0.05;
            part(parts, elevated ? deckMat : curbMat).quad(P(pa.x, ya, pa.z), P(pb.x, yb, pb.z), pb, pa, [0, 0, 1, 0, 1, 0.1, 0, 0.1]);
            // curb strip on top along the edge (inset)
            const nx = -DX[d];
            const nz = -DZ[d];
            const cw = queue || elevated ? 0.12 : 0.22;
            const ch = queue ? 0.06 : 0.12;
            const qa = pa.clone().add(P(nx * cw, 0, nz * cw));
            const qb = pb.clone().add(P(nx * cw, 0, nz * cw));
            const cg = part(parts, curbMat);
            cg.quad(P(pa.x, pa.y + ch, pa.z), P(pb.x, pb.y + ch, pb.z), P(qb.x, qb.y + ch, qb.z), P(qa.x, qa.y + ch, qa.z));
            cg.quad(P(qa.x, qa.y + ch, qa.z), P(qb.x, qb.y + ch, qb.z), qb, qa);
            cg.quad(pa, pb, P(pb.x, pb.y + ch, pb.z), P(pa.x, pa.y + ch, pa.z));
            // railings
            if (queue || elevated) {
              const rm = queue ? queueRail : railMat;
              const rg = part(parts, rm);
              const inset = 0.15;
              const ra = pa.clone().add(P(nx * inset, 0, nz * inset));
              const rb = pb.clone().add(P(nx * inset, 0, nz * inset));
              const posts = 3;
              for (let k = 0; k <= posts; k++) {
                const t = k / posts;
                const pp = ra.clone().lerp(rb, t);
                rg.cylinder(pp, P(pp.x, pp.y + 1.05, pp.z), 0.035, 6);
              }
              for (const hgt of queue ? [0.55, 1.0] : [0.5, 1.05]) rg.cylinder(P(ra.x, ra.y + hgt, ra.z), P(rb.x, rb.y + hgt, rb.z), queue ? 0.025 : 0.03, 6, false);
            }
          }
        }
        if (elevated) {
          // deck underside
          const dg = part(parts, deckMat);
          dg.quad(P(x0, hy(0, 1) - 0.4, z1), P(x1, hy(1, 1) - 0.4, z1), P(x1, hy(1, 0) - 0.4, z0), P(x0, hy(0, 0) - 0.4, z0));
          // beams along connected edges to hide gaps
          for (let d = 0; d < 4; d++) {
            if (!conn[d]) continue;
            const [ca, cb] = edgeCorners[d];
            const [ax, az] = corners[ca];
            const [bx, bz] = corners[cb];
            const pa = P(x0 + ax * TILE, hy(ax, az), z0 + az * TILE);
            const pb = P(x0 + bx * TILE, hy(bx, bz), z0 + bz * TILE);
            dg.quad(P(pa.x, pa.y - 0.4, pa.z), P(pb.x, pb.y - 0.4, pb.z), pb, pa);
          }
          // supports
          const sg = part(parts, supportMat);
          for (const [lx, lz] of [[0.18, 0.18], [0.82, 0.18], [0.82, 0.82], [0.18, 0.82]]) {
            const px = x0 + lx * TILE;
            const pz = z0 + lz * TILE;
            const top = hy(lx, lz) - 0.4;
            const gnd = Math.min(w.heightAt(px, pz), w.waterLevel < top ? Math.max(w.heightAt(px, pz), w.heightAt(px, pz)) : top) - 0.3;
            if (top - gnd > 0.2) sg.box(px - 0.12, gnd, pz - 0.12, px + 0.12, top, pz + 0.12, 1);
          }
          const midTop = hy(0.5, 0.5) - 0.4;
          const gnd = w.heightAt(x0 + 2, z0 + 2);
          if (midTop - gnd > 3) {
            sg.cylinder(P(x0 + 0.72, gnd + 0.5, z0 + 0.72), P(x1 - 0.72, midTop - 0.3, z1 - 0.72), 0.07, 6);
            sg.cylinder(P(x1 - 0.72, gnd + 0.5, z0 + 0.72), P(x0 + 0.72, midTop - 0.3, z1 - 0.72), 0.07, 6);
          }
        }
        // ---------------- furniture
        const add = w.addon[i];
        if (add && !queue) {
          const broken = !!w.addonBroken[i];
          // choose an unconnected edge if possible
          let side = -1;
          for (let d = 0; d < 4; d++) if (!conn[d]) {
            side = d;
            break;
          }
          const cxm = x0 + TILE / 2;
          const czm = z0 + TILE / 2;
          let m: THREE.Matrix4;
          if (add === Addon.Bench || add === Addon.Bin) {
            const off = 1.55;
            const sd = side >= 0 ? side : 0;
            const px = cxm + DX[sd] * off + (add === Addon.Bin ? DZ[sd] * 1.35 : 0);
            const pz = czm + DZ[sd] * off - (add === Addon.Bin ? DX[sd] * 1.35 : 0);
            const yaw = Math.atan2(-DX[sd], -DZ[sd]);
            const y = w.pathHeightLocal(x, z, (px - x0) / TILE, (pz - z0) / TILE) + SURF_Y;
            m = new THREE.Matrix4().compose(P(px, y, pz), new THREE.Quaternion().setFromAxisAngle(P(0, 1, 0), yaw), P(1, 1, 1));
            const pr = add === Addon.Bench ? proto(broken ? 'benchB' : 'bench') : proto('bin');
            for (const pp of pr.parts) part(parts, pp.mat).addGeometry(pp.geo, m);
          } else if (add === Addon.Sign) {
            const sd = side >= 0 ? side : 2;
            const px = cxm + DX[sd] * 1.6 - DZ[sd] * 1.6;
            const pz = czm + DZ[sd] * 1.6 + DX[sd] * 1.6;
            const y = w.pathHeightLocal(x, z, (px - x0) / TILE, (pz - z0) / TILE) + SURF_Y;
            m = new THREE.Matrix4().makeTranslation(px, y, pz);
            for (const pp of proto('sign').parts) part(parts, pp.mat).addGeometry(pp.geo, m);
          } else if (add === Addon.Lamp) {
            const sd = side >= 0 ? side : 1;
            const px = cxm + DX[sd] * 1.6 + DZ[sd] * 1.6;
            const pz = czm + DZ[sd] * 1.6 - DX[sd] * 1.6;
            const y = w.pathHeightLocal(x, z, (px - x0) / TILE, (pz - z0) / TILE) + SURF_Y;
            m = new THREE.Matrix4().makeTranslation(px, y, pz);
            for (const pp of proto(broken ? 'lampB' : 'lamp').parts) part(parts, pp.mat).addGeometry(pp.geo, m);
            if (!broken) {
              const lg = part(parts, lightPoolMaterial());
              const r = 4.5;
              const yy = y + 0.05;
              lg.quad(P(px - r, yy, pz + r), P(px + r, yy, pz + r), P(px + r, yy, pz - r), P(px - r, yy, pz - r), [0, 0, 1, 0, 1, 1, 0, 1]);
            }
          }
        }
        // ---------------- litter / vomit
        const lit = w.litter[i];
        if (lit) {
          if (!litterMat) litterMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, vertexColors: false });
          const lg = part(parts, litterMat);
          let seed = i * 9301 + 49297;
          const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
          for (let k = 0; k < lit; k++) {
            const px = x0 + 0.5 + rnd() * (TILE - 1);
            const pz = z0 + 0.5 + rnd() * (TILE - 1);
            const y = w.pathHeightLocal(x, z, (px - x0) / TILE, (pz - z0) / TILE) + SURF_Y + 0.02;
            const s = 0.1 + rnd() * 0.08;
            const a = rnd() * 6.28;
            const ca = Math.cos(a) * s;
            const sa = Math.sin(a) * s;
            lg.quad(P(px - ca, y, pz - sa), P(px + sa, y + 0.01, pz - ca), P(px + ca, y, pz + sa), P(px - sa, y + 0.02, pz + ca));
          }
        }
        if (w.vomit[i]) {
          if (!vomitMat) vomitMat = new THREE.MeshStandardMaterial({ color: 0x9aa84a, roughness: 0.2, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -2 });
          const vg = part(parts, vomitMat);
          const px = x0 + 1.2 + ((i * 37) % 17) / 10;
          const pz = z0 + 1.2 + ((i * 53) % 13) / 9;
          const y = w.pathHeightLocal(x, z, (px - x0) / TILE, (pz - z0) / TILE) + SURF_Y + 0.015;
          const segs = 9;
          const base = vg.vcount;
          vg.vert(px, y, pz, 0, 1, 0, 0.5, 0.5);
          for (let k = 0; k <= segs; k++) {
            const a = (k / segs) * Math.PI * 2;
            const r = 0.35 + Math.sin(k * 2.3 + i) * 0.12;
            vg.vert(px + Math.cos(a) * r, y, pz + Math.sin(a) * r, 0, 1, 0, 0, 0);
          }
          for (let k = 0; k < segs; k++) vg.tri(base, base + k + 2, base + k + 1);
        }
      }
    const grp = new THREE.Group();
    for (const [mat, b] of parts) {
      if (b.empty) continue;
      const mesh = new THREE.Mesh(b.build(), mat);
      const isGlow = mat === lightPoolMaterial();
      mesh.receiveShadow = !isGlow;
      mesh.castShadow = !isGlow && mat !== this.surfMat(1, false) && !(mat as THREE.MeshStandardMaterial).polygonOffset;
      if (isGlow) mesh.renderOrder = 3;
      grp.add(mesh);
    }
    grp.userData.chunk = id;
    this.chunks.set(id, grp);
    this.group.add(grp);
  }
}
