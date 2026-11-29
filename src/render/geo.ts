/**
 * Incremental geometry builder for procedurally generated, merged meshes.
 */
import * as THREE from 'three';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _t = new THREE.Vector3();
const _u = new THREE.Vector3();

export class GeoBuilder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] | null = null;
  idx: number[] = [];

  get vcount() {
    return this.pos.length / 3;
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    return this.vcount - 1;
  }

  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  /** Quad p0..p3 counter-clockwise when viewed from the front. Flat normal. */
  quad(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3, uv?: number[]) {
    _a.subVectors(p1, p0);
    _b.subVectors(p3, p0);
    _n.crossVectors(_b, _a).normalize();
    if (_n.lengthSq() < 0.5) _n.crossVectors(_a, _c.subVectors(p2, p0)).normalize().negate();
    const u = uv ?? [0, 0, 1, 0, 1, 1, 0, 1];
    const i0 = this.vert(p0.x, p0.y, p0.z, _n.x, _n.y, _n.z, u[0], u[1]);
    const i1 = this.vert(p1.x, p1.y, p1.z, _n.x, _n.y, _n.z, u[2], u[3]);
    const i2 = this.vert(p2.x, p2.y, p2.z, _n.x, _n.y, _n.z, u[4], u[5]);
    const i3 = this.vert(p3.x, p3.y, p3.z, _n.x, _n.y, _n.z, u[6], u[7]);
    this.tri(i0, i2, i1);
    this.tri(i0, i3, i2);
  }

  /** Axis aligned box from min to max, uv scaled in meters by uvScale */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, uvScale = 1) {
    const s = uvScale;
    const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    // +Y
    this.quad(P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1), [x0 * s, z0 * s, x1 * s, z0 * s, x1 * s, z1 * s, x0 * s, z1 * s]);
    // -Y
    this.quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y0, z0), P(x0, y0, z0));
    // +X
    this.quad(P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0), [z0 * s, y0 * s, z1 * s, y0 * s, z1 * s, y1 * s, z0 * s, y1 * s]);
    // -X
    this.quad(P(x0, y0, z1), P(x0, y0, z0), P(x0, y1, z0), P(x0, y1, z1), [z1 * s, y0 * s, z0 * s, y0 * s, z0 * s, y1 * s, z1 * s, y1 * s]);
    // +Z
    this.quad(P(x1, y0, z1), P(x0, y0, z1), P(x0, y1, z1), P(x1, y1, z1), [x1 * s, y0 * s, x0 * s, y0 * s, x0 * s, y1 * s, x1 * s, y1 * s]);
    // -Z
    this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), [x0 * s, y0 * s, x1 * s, y0 * s, x1 * s, y1 * s, x0 * s, y1 * s]);
  }

  /** Oriented box centered at c with axes (unit, right-handed) ax, ay, az and half sizes */
  obox(c: THREE.Vector3, ax: THREE.Vector3, ay: THREE.Vector3, az: THREE.Vector3, hx: number, hy: number, hz: number, uvLen = 1) {
    const face = (N: THREE.Vector3, hn: number, U: THREE.Vector3, hu: number, V: THREE.Vector3, hv: number) => {
      const o = new THREE.Vector3().copy(c).addScaledVector(N, hn);
      const p = (su: number, sv: number) => new THREE.Vector3().copy(o).addScaledVector(U, su * hu).addScaledVector(V, sv * hv);
      const lu = (hu * 2) / uvLen;
      const lv = (hv * 2) / uvLen;
      this.quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), [0, 0, lu, 0, lu, lv, 0, lv]);
    };
    const nax = ax.clone().negate();
    const nay = ay.clone().negate();
    const naz = az.clone().negate();
    face(ay, hy, ax, hx, az, hz);
    face(nay, hy, az, hz, ax, hx);
    face(ax, hx, az, hz, ay, hy);
    face(nax, hx, ay, hy, az, hz);
    face(az, hz, ay, hy, ax, hx);
    face(naz, hz, ax, hx, ay, hy);
  }

  /** Cylinder between two points */
  cylinder(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 8, caps = true, r2 = r) {
    _t.subVectors(b, a);
    const len = _t.length();
    if (len < 1e-5) return;
    _t.divideScalar(len);
    // perpendicular basis
    _u.set(0, 1, 0);
    if (Math.abs(_t.y) > 0.9) _u.set(1, 0, 0);
    const p = new THREE.Vector3().crossVectors(_t, _u).normalize();
    const q = new THREE.Vector3().crossVectors(_t, p).normalize();
    const base = this.vcount;
    for (let i = 0; i <= seg; i++) {
      const ang = (i / seg) * Math.PI * 2;
      const cx = Math.cos(ang);
      const sx = Math.sin(ang);
      const nx = p.x * cx + q.x * sx;
      const ny = p.y * cx + q.y * sx;
      const nz = p.z * cx + q.z * sx;
      this.vert(a.x + nx * r, a.y + ny * r, a.z + nz * r, nx, ny, nz, i / seg, 0);
      this.vert(b.x + nx * r2, b.y + ny * r2, b.z + nz * r2, nx, ny, nz, i / seg, len);
    }
    for (let i = 0; i < seg; i++) {
      const a0 = base + i * 2;
      this.tri(a0, a0 + 2, a0 + 1);
      this.tri(a0 + 1, a0 + 2, a0 + 3);
    }
    if (caps) {
      for (const [pt, sign, rr] of [[a, -1, r], [b, 1, r2]] as [THREE.Vector3, number, number][]) {
        const c = this.vert(pt.x, pt.y, pt.z, _t.x * sign, _t.y * sign, _t.z * sign, 0.5, 0.5);
        const ring = this.vcount;
        for (let i = 0; i <= seg; i++) {
          const ang = (i / seg) * Math.PI * 2;
          const cx = Math.cos(ang);
          const sx = Math.sin(ang);
          this.vert(pt.x + (p.x * cx + q.x * sx) * rr, pt.y + (p.y * cx + q.y * sx) * rr, pt.z + (p.z * cx + q.z * sx) * rr, _t.x * sign, _t.y * sign, _t.z * sign, 0.5 + cx * 0.5, 0.5 + sx * 0.5);
        }
        for (let i = 0; i < seg; i++) {
          if (sign > 0) this.tri(c, ring + i, ring + i + 1);
          else this.tri(c, ring + i + 1, ring + i);
        }
      }
    }
  }

  sphere(c: THREE.Vector3, r: number, ws = 10, hs = 8) {
    const base = this.vcount;
    for (let j = 0; j <= hs; j++) {
      const v = j / hs;
      const th = v * Math.PI;
      for (let i = 0; i <= ws; i++) {
        const u = i / ws;
        const ph = u * Math.PI * 2;
        const nx = -Math.cos(ph) * Math.sin(th);
        const ny = Math.cos(th);
        const nz = Math.sin(ph) * Math.sin(th);
        this.vert(c.x + nx * r, c.y + ny * r, c.z + nz * r, nx, ny, nz, u, v);
      }
    }
    for (let j = 0; j < hs; j++)
      for (let i = 0; i < ws; i++) {
        const a = base + j * (ws + 1) + i;
        const b = a + ws + 1;
        this.tri(a, b, a + 1);
        this.tri(b, b + 1, a + 1);
      }
  }

  /** Append an existing BufferGeometry transformed by matrix */
  addGeometry(g: THREE.BufferGeometry, m?: THREE.Matrix4) {
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const base = this.vcount;
    const nm = m ? new THREE.Matrix3().getNormalMatrix(m) : null;
    for (let i = 0; i < pos.count; i++) {
      _a.fromBufferAttribute(pos, i);
      if (m) _a.applyMatrix4(m);
      if (nor) {
        _n.fromBufferAttribute(nor, i);
        if (nm) _n.applyMatrix3(nm).normalize();
      } else _n.set(0, 1, 0);
      this.vert(_a.x, _a.y, _a.z, _n.x, _n.y, _n.z, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
    }
    const index = g.getIndex();
    if (index) for (let i = 0; i < index.count; i++) this.idx.push(base + index.getX(i));
    else for (let i = 0; i < pos.count; i++) this.idx.push(base + i);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.vcount > 65535) g.setIndex(new THREE.Uint32BufferAttribute(this.idx, 1));
    else g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }

  get empty() {
    return this.idx.length === 0;
  }
}

/** Merge many geometries (same attribute layout) applying transforms */
export function mergeInto(parts: { g: THREE.BufferGeometry; m?: THREE.Matrix4 }[]): THREE.BufferGeometry {
  const b = new GeoBuilder();
  for (const p of parts) b.addGeometry(p.g, p.m);
  return b.build();
}
