/**
 * Procedural modeling kit. ModelBuilder accumulates geometry per material and produces one mesh
 * per material (keeps draw calls low). Helpers for common park architecture elements.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GeoBuilder } from '../geo';
import { M } from '../assets';

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function T(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  m.compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V3(sx, sy, sz));
  return m;
}

export class ModelBuilder {
  private parts = new Map<THREE.Material, GeoBuilder>();
  extra: THREE.Object3D[] = [];
  castShadow = true;

  g(mat: THREE.Material): GeoBuilder {
    let b = this.parts.get(mat);
    if (!b) {
      b = new GeoBuilder();
      this.parts.set(mat, b);
    }
    return b;
  }

  geo(mat: THREE.Material, geo: THREE.BufferGeometry, m?: THREE.Matrix4) {
    this.g(mat).addGeometry(geo, m);
    geo.dispose();
    return this;
  }

  box(mat: THREE.Material, w: number, h: number, d: number, m: THREE.Matrix4, r = 0) {
    const geo = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
    if (r === 0) scaleUV(geo, Math.max(w, d) / 2, h / 2);
    return this.geo(mat, geo, m);
  }

  cyl(mat: THREE.Material, rTop: number, rBot: number, h: number, m: THREE.Matrix4, seg = 16, open = false) {
    return this.geo(mat, new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open), m);
  }

  sphere(mat: THREE.Material, r: number, m: THREE.Matrix4, ws = 16, hs = 12) {
    return this.geo(mat, new THREE.SphereGeometry(r, ws, hs), m);
  }

  torus(mat: THREE.Material, R: number, r: number, m: THREE.Matrix4, rs = 10, ts = 32, arc = Math.PI * 2) {
    return this.geo(mat, new THREE.TorusGeometry(R, r, rs, ts, arc), m);
  }

  lathe(mat: THREE.Material, pts: [number, number][], m: THREE.Matrix4, seg = 24) {
    return this.geo(mat, new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg), m);
  }

  /** cylinder between two points (in model space) */
  rod(mat: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 8) {
    this.g(mat).cylinder(a, b, r, seg, true);
    return this;
  }

  add(o: THREE.Object3D) {
    this.extra.push(o);
    return this;
  }

  build(name = 'model'): THREE.Group {
    const grp = new THREE.Group();
    grp.name = name;
    for (const [mat, b] of this.parts) {
      if (b.empty) continue;
      const geo = b.build();
      const mesh = new THREE.Mesh(geo, mat);
      const sm = mat as THREE.MeshStandardMaterial;
      const transparent = sm.transparent;
      const glowing = !!sm.emissive && sm.emissive.getHex() !== 0 && sm.emissiveMap == null && sm.color.equals(sm.emissive);
      // parts smaller than a football cast shadows nobody can see, but each costs a draw call
      geo.computeBoundingSphere();
      const tiny = (geo.boundingSphere?.radius ?? 1) < 0.3;
      mesh.castShadow = this.castShadow && !transparent && !glowing && !tiny && !(mat as any).userData?.noShadow;
      mesh.receiveShadow = true;
      grp.add(mesh);
    }
    for (const e of this.extra) grp.add(e);
    return grp;
  }
}

function scaleUV(geo: THREE.BufferGeometry, su: number, sv: number) {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
}

// ------------------------------------------------------------------ architecture helpers

/** Scalloped awning sloping down from back (y0) to front (y1), width along X, depth along Z. */
export function awning(mb: ModelBuilder, mat: THREE.Material, w: number, d: number, y0: number, y1: number, z0: number, scallops = 6) {
  const g = mb.g(mat);
  const segX = scallops * 4;
  const base = g.vcount;
  const rows = 4;
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    const z = z0 + d * t;
    const y = y0 + (y1 - y0) * t - Math.sin(t * Math.PI) * 0.06;
    for (let i = 0; i <= segX; i++) {
      const u = i / segX;
      const x = -w / 2 + w * u;
      g.vert(x, y, z, 0, 1, 0.2, u * scallops * 0.5, t);
    }
  }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < segX; i++) {
      const a = base + j * (segX + 1) + i;
      const b = a + segX + 1;
      g.tri(a, b, a + 1);
      g.tri(a + 1, b, b + 1);
    }
  // scalloped valance hanging from front edge
  const vb = g.vcount;
  const zf = z0 + d;
  for (let i = 0; i <= segX; i++) {
    const u = i / segX;
    const x = -w / 2 + w * u;
    const sc = Math.abs(Math.sin(u * scallops * Math.PI));
    g.vert(x, y1, zf, 0, 0, 1, u * scallops * 0.5, 0);
    g.vert(x, y1 - 0.18 - sc * 0.14, zf, 0, 0, 1, u * scallops * 0.5, 0.3);
  }
  for (let i = 0; i < segX; i++) {
    const a = vb + i * 2;
    g.tri(a, a + 1, a + 2);
    g.tri(a + 2, a + 1, a + 3);
  }
}

/** Pyramid/hip roof centered at origin top of walls (y), footprint w x d, height h, overhang o */
export function hipRoof(mb: ModelBuilder, mat: THREE.Material, w: number, d: number, y: number, h: number, o = 0.3) {
  const g = mb.g(mat);
  const hw = w / 2 + o;
  const hd = d / 2 + o;
  const ridge = Math.max(0, (w - d) / 2);
  const P = (x: number, yy: number, z: number) => V3(x, yy, z);
  const a = P(-hw, y, -hd), b = P(hw, y, -hd), c = P(hw, y, hd), dd = P(-hw, y, hd);
  const r1 = P(-ridge, y + h, 0), r2 = P(ridge, y + h, 0);
  const s = 0.5;
  const sl = Math.hypot(h, hd) * s * 2;
  g.quad(a, b, r2, r1, [0, 0, w * s * 2, 0, (hw + ridge) * s * 2, sl, (hw - ridge) * s * 2, sl]);
  g.quad(c, dd, r1, r2, [0, 0, w * s * 2, 0, (hw + ridge) * s * 2, sl, (hw - ridge) * s * 2, sl]);
  // ends (triangles as degenerate quads)
  g.quad(dd, a, r1, r1, [0, 0, d * s * 2, 0, hd * s * 2, sl, hd * s * 2, sl]);
  g.quad(b, c, r2, r2, [0, 0, d * s * 2, 0, hd * s * 2, sl, hd * s * 2, sl]);
}

/** Cone/tent roof */
export function coneRoof(mb: ModelBuilder, mat: THREE.Material, r: number, y: number, h: number, seg = 24) {
  mb.geo(mat, new THREE.ConeGeometry(r, h, seg, 1, true), T(0, y + h / 2, 0));
}

/** String of light bulbs along a polyline */
export function bulbs(mb: ModelBuilder, pts: THREE.Vector3[], spacing: number, r = 0.06, color = 0xfff0c0) {
  const mat = M.bulb(color, 8);
  const g = mb.g(mat);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = a.distanceTo(b);
    const n = Math.max(1, Math.floor(len / spacing));
    for (let k = 0; k < n; k++) {
      const p = a.clone().lerp(b, k / n);
      g.sphere(p, r, 6, 4);
    }
  }
}

/** Ring of bulbs */
export function bulbRing(mb: ModelBuilder, cx: number, y: number, cz: number, R: number, n: number, r = 0.07, color = 0xfff0c0) {
  const mat = M.bulb(color, 8);
  const g = mb.g(mat);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    g.sphere(V3(cx + Math.cos(a) * R, y, cz + Math.sin(a) * R), r, 6, 4);
  }
}

/** A text sign plane (two-sided board with frame). Returns object to add. */
export function signBoard(text: string, w: number, h: number, opts: Parameters<typeof M.sign>[1] = {}): THREE.Object3D {
  const grp = new THREE.Group();
  const mat = M.sign(text, { w: 512, h: Math.round((512 * h) / w), ...opts });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  front.position.z = 0.03;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  back.rotation.y = Math.PI;
  back.position.z = -0.03;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.05), M.paint(0x2a2f3a));
  frame.castShadow = true;
  grp.add(front, back, frame);
  return grp;
}

/** Flag on a pole */
export function flagPole(mb: ModelBuilder, x: number, z: number, h: number, color: number) {
  mb.cyl(M.chrome(), 0.05, 0.07, h, T(x, h / 2, z), 8);
  mb.sphere(M.paint(0xe8c050, 0.4, 0.8), 0.1, T(x, h + 0.08, z), 8, 6);
  const g = mb.g(M.plastic(color, 0.7));
  const segs = 6;
  const base = g.vcount;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const zz = z + Math.sin(t * 3) * 0.15 * t;
    g.vert(x + t * 1.4, h - 0.1, zz, 0, 0, 1, t, 1);
    g.vert(x + t * 1.4, h - 0.9, zz, 0, 0, 1, t, 0);
  }
  for (let i = 0; i < segs; i++) {
    const a = base + i * 2;
    g.tri(a, a + 1, a + 2);
    g.tri(a + 2, a + 1, a + 3);
  }
}

export function makeDoubleSided(mat: THREE.Material) {
  mat.side = THREE.DoubleSide;
  return mat;
}
