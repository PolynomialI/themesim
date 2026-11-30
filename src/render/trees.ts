/**
 * Procedural trees: recursive branch skeletons rendered as tapered tubes, canopies built from
 * alpha-tested leaf cards with volumetric normals, wind animation in the vertex shader,
 * seasonal colors, 3 LODs and instanced rendering.
 */
import * as THREE from 'three';
import { ViewCull } from './cull';
import { GeoBuilder } from './geo';
import { Tex, Leaf } from './assets';
import { Rng } from '../util/rng';
import { clamp, lerp } from '../util/math';

export type Species = 'oak' | 'maple' | 'birch' | 'pine' | 'cypress' | 'palm' | 'cherry' | 'bush' | 'hedge' | 'flowerbush';

export interface SpeciesDef {
  id: Species;
  name: string;
  cost: number;
  evergreen: boolean;
  leaf: string;
  bark: string;
  leafColor: number;
  autumn: number[];
  height: [number, number];
}

export const SPECIES: Record<Species, SpeciesDef> = {
  oak: { id: 'oak', name: 'Oak', cost: 45, evergreen: false, leaf: 'broad', bark: 'bark', leafColor: 0x6f9a40, autumn: [0xb8742a, 0x9c5a24, 0xc49a3a], height: [10, 14] },
  maple: { id: 'maple', name: 'Maple', cost: 50, evergreen: false, leaf: 'maple', bark: 'bark', leafColor: 0x6a9440, autumn: [0xd2421e, 0xe0702a, 0xc9301e], height: [9, 12] },
  birch: { id: 'birch', name: 'Silver Birch', cost: 40, evergreen: false, leaf: 'small', bark: 'birch', leafColor: 0x8aae4a, autumn: [0xe8c23a, 0xd8b030], height: [11, 15] },
  pine: { id: 'pine', name: 'Pine', cost: 40, evergreen: true, leaf: 'needle', bark: 'bark', leafColor: 0x4f7a48, autumn: [], height: [14, 20] },
  cypress: { id: 'cypress', name: 'Cypress', cost: 45, evergreen: true, leaf: 'needle', bark: 'bark', leafColor: 0x44703f, autumn: [], height: [9, 13] },
  palm: { id: 'palm', name: 'Palm', cost: 60, evergreen: true, leaf: 'palm', bark: 'bark', leafColor: 0x6e9a40, autumn: [], height: [8, 12] },
  cherry: { id: 'cherry', name: 'Cherry Blossom', cost: 70, evergreen: false, leaf: 'blossom', bark: 'bark', leafColor: 0xffffff, autumn: [0xd0703a, 0xb8502a], height: [6, 8] },
  bush: { id: 'bush', name: 'Bush', cost: 15, evergreen: true, leaf: 'broad2', bark: 'bark', leafColor: 0x58803a, autumn: [], height: [1.2, 1.8] },
  flowerbush: { id: 'flowerbush', name: 'Flowering Shrub', cost: 25, evergreen: false, leaf: 'blossom', bark: 'bark', leafColor: 0xffd0e0, autumn: [0x9a7a40], height: [1.3, 1.9] },
  hedge: { id: 'hedge', name: 'Hedge', cost: 20, evergreen: true, leaf: 'small', bark: 'bark', leafColor: 0x4a7a34, autumn: [], height: [1.6, 1.6] },
};

interface Branch {
  pts: THREE.Vector3[];
  radii: number[];
  level: number;
}

interface TreeVariant {
  lods: { trunk: THREE.BufferGeometry; leaves: THREE.BufferGeometry }[];
  height: number;
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ skeleton generation

function growDeciduous(rng: Rng, sp: Species, H: number) {
  const branches: Branch[] = [];
  const leafSpots: { p: THREE.Vector3; s: number }[] = [];
  const cfg = {
    oak: { trunkFrac: 0.38, spread: 0.95, levels: 3, children: 5, angle: 0.85, lenRatio: 0.62, r0: 0.032 },
    maple: { trunkFrac: 0.42, spread: 0.8, levels: 3, children: 5, angle: 0.7, lenRatio: 0.6, r0: 0.026 },
    birch: { trunkFrac: 0.5, spread: 0.45, levels: 3, children: 4, angle: 0.55, lenRatio: 0.55, r0: 0.02 },
    cherry: { trunkFrac: 0.32, spread: 1.15, levels: 3, children: 5, angle: 0.95, lenRatio: 0.66, r0: 0.03 },
  }[sp as 'oak'] ?? { trunkFrac: 0.4, spread: 0.8, levels: 3, children: 4, angle: 0.75, lenRatio: 0.6, r0: 0.026 };

  const r0 = H * cfg.r0 + 0.12;
  const grow = (start: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, level: number) => {
    const segs = Math.max(3, Math.round(len / 0.9));
    const pts = [start.clone()];
    const radii = [rad];
    const d = dir.clone();
    const p = start.clone();
    for (let i = 1; i <= segs; i++) {
      // gentle curvature and upward tendency
      d.x += rng.range(-0.12, 0.12);
      d.z += rng.range(-0.12, 0.12);
      d.y += level === 0 ? 0.04 : 0.06 * (1 - level * 0.2);
      d.normalize();
      p.addScaledVector(d, len / segs);
      pts.push(p.clone());
      radii.push(rad * lerp(1, level === 0 ? 0.55 : 0.3, i / segs));
    }
    branches.push({ pts, radii, level });
    if (level >= cfg.levels) {
      // leaves around the tip and along the last part
      for (let i = Math.floor(segs * 0.3); i <= segs; i++) {
        leafSpots.push({ p: pts[i].clone(), s: 0.9 + rng.next() * 0.6 });
      }
      return;
    }
    const nChildren = level === 0 ? cfg.children : Math.max(2, cfg.children - level);
    const golden = 2.39996;
    let ang = rng.range(0, 6.28);
    for (let c = 0; c < nChildren; c++) {
      const t = level === 0 ? lerp(cfg.trunkFrac, 0.98, (c + rng.next() * 0.5) / nChildren) : lerp(0.35, 0.95, (c + rng.next()) / nChildren);
      const idx = Math.min(pts.length - 1, Math.round(t * segs));
      const base = pts[idx];
      ang += golden;
      // child direction: rotate away from parent dir
      const pd = idx < pts.length - 1 ? pts[idx + 1].clone().sub(pts[idx]).normalize() : dir.clone();
      const side = V(Math.cos(ang), 0, Math.sin(ang));
      const tilt = cfg.angle * (0.75 + rng.next() * 0.5);
      const cd = pd.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(side, Math.sin(tilt) * cfg.spread * 1.3).normalize();
      const clen = len * cfg.lenRatio * (0.75 + rng.next() * 0.4) * (level === 0 ? lerp(1.2, 0.6, t) : 1);
      grow(base, cd, clen, radii[idx] * 0.62, level + 1);
    }
    // continue leader for birch / maple
    if (level === 0) {
      const tip = pts[pts.length - 1];
      leafSpots.push({ p: tip.clone().add(V(0, 0.5, 0)), s: 1.3 });
    }
  };
  const lean = V(rng.range(-0.08, 0.08), 1, rng.range(-0.08, 0.08)).normalize();
  grow(V(0, -0.3, 0), lean, H * (sp === 'birch' ? 0.82 : 0.68), r0, 0);
  return { branches, leafSpots };
}

function growConifer(rng: Rng, sp: Species, H: number) {
  const branches: Branch[] = [];
  const leafSpots: { p: THREE.Vector3; s: number; d?: THREE.Vector3 }[] = [];
  const r0 = H * 0.022 + 0.1;
  const trunkPts: THREE.Vector3[] = [];
  const trunkR: number[] = [];
  const segs = 12;
  for (let i = 0; i <= segs; i++) {
    trunkPts.push(V(rng.range(-0.04, 0.04), -0.3 + (H * i) / segs, rng.range(-0.04, 0.04)));
    trunkR.push(r0 * lerp(1, 0.12, i / segs));
  }
  branches.push({ pts: trunkPts, radii: trunkR, level: 0 });
  const narrow = sp === 'cypress';
  const whorls = narrow ? 14 : 11;
  for (let w = 0; w < whorls; w++) {
    const t = lerp(narrow ? 0.12 : 0.25, 0.97, w / (whorls - 1));
    const y = -0.3 + H * t;
    const maxR = narrow ? H * 0.16 * Math.sin(Math.PI * Math.min(1, t * 1.05)) + 0.3 : H * 0.36 * (1 - t) + 0.35;
    const n = narrow ? 6 : 5 + Math.floor(rng.next() * 3);
    const off = rng.range(0, 6.28);
    for (let k = 0; k < n; k++) {
      const a = off + (k / n) * Math.PI * 2 + rng.range(-0.2, 0.2);
      const len = maxR * (0.8 + rng.next() * 0.3);
      const droop = narrow ? 0.35 : -0.15 - t * 0.1;
      const dir = V(Math.cos(a), droop, Math.sin(a)).normalize();
      const st = V(0, y, 0);
      const pts = [st.clone()];
      const radii = [r0 * 0.3 * (1 - t) + 0.03];
      const p = st.clone();
      const steps = 3;
      for (let i = 1; i <= steps; i++) {
        p.addScaledVector(dir, len / steps);
        if (!narrow) p.y -= 0.06 * i;
        pts.push(p.clone());
        radii.push(radii[0] * (1 - i / (steps + 1)));
      }
      branches.push({ pts, radii, level: 1 });
      for (let i = 1; i <= steps; i++) {
        leafSpots.push({ p: pts[i].clone(), s: (narrow ? 0.9 : 1.15) * (1.1 - t * 0.4), d: dir.clone() });
      }
    }
  }
  leafSpots.push({ p: V(0, H - 0.4, 0), s: 0.8 });
  return { branches, leafSpots };
}

function growPalm(rng: Rng, H: number) {
  const branches: Branch[] = [];
  const pts: THREE.Vector3[] = [];
  const radii: number[] = [];
  const bend = V(rng.range(-1, 1), 0, rng.range(-1, 1)).normalize().multiplyScalar(H * 0.18);
  const segs = 16;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    pts.push(V(bend.x * t * t, -0.3 + H * t, bend.z * t * t));
    radii.push(lerp(0.32, 0.18, t) * (1 + (i % 2) * 0.06));
  }
  branches.push({ pts, radii, level: 0 });
  return { branches, top: pts[pts.length - 1].clone() };
}

// ------------------------------------------------------------------ geometry building

function tubeBranches(branches: Branch[], maxLevel: number, radial: number): THREE.BufferGeometry {
  const g = new GeoBuilder();
  for (const b of branches) {
    if (b.level > maxLevel) continue;
    const seg = Math.max(4, radial - b.level * 2);
    const n = b.pts.length;
    const base = g.vcount;
    let vAcc = 0;
    // parallel transport frame
    let normal = V(1, 0, 0);
    for (let i = 0; i < n; i++) {
      const p = b.pts[i];
      const t = (i < n - 1 ? b.pts[i + 1].clone().sub(p) : p.clone().sub(b.pts[i - 1])).normalize();
      if (i === 0) {
        normal = Math.abs(t.y) < 0.9 ? V(0, 1, 0).cross(t).normalize() : V(1, 0, 0).cross(t).normalize();
      } else {
        // project previous normal onto plane perpendicular to t
        normal.sub(t.clone().multiplyScalar(normal.dot(t))).normalize();
      }
      const binorm = t.clone().cross(normal).normalize();
      if (i > 0) vAcc += p.distanceTo(b.pts[i - 1]);
      const r = b.radii[i];
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        const nx = normal.x * Math.cos(a) + binorm.x * Math.sin(a);
        const ny = normal.y * Math.cos(a) + binorm.y * Math.sin(a);
        const nz = normal.z * Math.cos(a) + binorm.z * Math.sin(a);
        g.vert(p.x + nx * r, p.y + ny * r, p.z + nz * r, nx, ny, nz, (k / seg) * Math.max(1, Math.round(r * 6)), vAcc * 0.5);
      }
    }
    for (let i = 0; i < n - 1; i++)
      for (let k = 0; k < seg; k++) {
        const a = base + i * (seg + 1) + k;
        const c = a + seg + 1;
        g.tri(a, a + 1, c);
        g.tri(a + 1, c + 1, c);
      }
  }
  return g.build();
}

/** Leaf cards: crossed quads at leaf spots with normals pointing away from the crown center */
function leafCards(
  spots: { p: THREE.Vector3; s: number; d?: THREE.Vector3 }[],
  center: THREE.Vector3,
  cardSize: number,
  keep: number,
  rng: Rng,
  flatten = 0.5,
): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const sp of spots) {
    if (rng.next() > keep) continue;
    const size = cardSize * sp.s * (keep < 1 ? 1 / Math.pow(keep, 0.55) : 1);
    const nCards = 2;
    for (let c = 0; c < nCards; c++) {
      if (flatten < 0.3) e.set(-Math.PI / 2 + rng.range(-0.45, 0.45), rng.range(0, Math.PI * 2), rng.range(-0.3, 0.3), 'YXZ');
      else e.set(rng.range(-1.2, 1.2) * flatten, rng.range(0, Math.PI * 2), rng.range(-0.5, 0.5));
      q.setFromEuler(e);
      const ax = V(1, 0, 0).applyQuaternion(q).multiplyScalar(size / 2);
      const ay = V(0, 1, 0).applyQuaternion(q).multiplyScalar(size / 2);
      const off = V(rng.range(-0.3, 0.3), rng.range(-0.2, 0.3), rng.range(-0.3, 0.3)).multiplyScalar(size);
      const cp = sp.p.clone().add(off);
      const vn = cp.clone().sub(center);
      vn.y *= 0.6;
      vn.y += 0.35 * vn.length();
      vn.normalize();
      const corners = [
        cp.clone().sub(ax).sub(ay),
        cp.clone().add(ax).sub(ay),
        cp.clone().add(ax).add(ay),
        cp.clone().sub(ax).add(ay),
      ];
      const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
      const base = g.vcount;
      for (let i = 0; i < 4; i++) {
        // blend volumetric normal with small per-corner variation for depth
        const cn = corners[i].clone().sub(center).normalize().lerp(vn, 0.65).normalize();
        g.vert(corners[i].x, corners[i].y, corners[i].z, cn.x, cn.y, cn.z, uvs[i * 2], uvs[i * 2 + 1]);
      }
      g.tri(base, base + 1, base + 2);
      g.tri(base, base + 2, base + 3);
    }
  }
  return g.build();
}

function palmFronds(top: THREE.Vector3, H: number, rng: Rng, count: number): THREE.BufferGeometry {
  const g = new GeoBuilder();
  for (let f = 0; f < count; f++) {
    const a = (f / count) * Math.PI * 2 + rng.range(-0.2, 0.2);
    const dir = V(Math.cos(a), 0, Math.sin(a));
    const side = V(-dir.z, 0, dir.x);
    const L = H * 0.42 * (0.85 + rng.next() * 0.3);
    const lift = rng.range(0.2, 0.7);
    const segs = 8;
    const base = g.vcount;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = top.clone().addScaledVector(dir, L * t);
      p.y += Math.sin(t * Math.PI * 0.9) * L * 0.28 * lift - t * t * L * 0.45;
      const w = Math.sin(Math.min(1, t * 1.3) * Math.PI) * 0.9 + 0.1;
      const droop = V(0, -0.35, 0).multiplyScalar(w);
      const l = p.clone().addScaledVector(side, -w).add(droop);
      const r = p.clone().addScaledVector(side, w).add(droop);
      const n = V(0, 1, 0).addScaledVector(dir, -0.3).normalize();
      g.vert(l.x, l.y, l.z, n.x, n.y, n.z, 0, t);
      g.vert(p.x, p.y, p.z, n.x, n.y, n.z, 0.5, t);
      g.vert(r.x, r.y, r.z, n.x, n.y, n.z, 1, t);
    }
    for (let i = 0; i < segs; i++) {
      const a0 = base + i * 3;
      g.tri(a0, a0 + 3, a0 + 1);
      g.tri(a0 + 1, a0 + 3, a0 + 4);
      g.tri(a0 + 1, a0 + 4, a0 + 2);
      g.tri(a0 + 2, a0 + 4, a0 + 5);
    }
  }
  return g.build();
}

function palmTexture(): THREE.Texture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, S, S);
  g.strokeStyle = '#9db86a';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(S / 2, 0);
  g.lineTo(S / 2, S);
  g.stroke();
  for (let y = 4; y < S; y += 7) {
    for (const s of [-1, 1]) {
      const len = S * 0.48 * Math.sin(Math.min(1, (y / S) * 1.2 + 0.05) * Math.PI) + 10;
      const sh = 0.7 + Math.random() * 0.3;
      g.strokeStyle = `rgb(${Math.round(150 * sh)},${Math.round(185 * sh)},${Math.round(110 * sh)})`;
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(S / 2, y);
      g.quadraticCurveTo(S / 2 + s * len * 0.5, y + 6, S / 2 + s * len, y + 18);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------ factory

const VARIANTS = 4;

export class TreeFactory {
  variants = new Map<Species, TreeVariant[]>();

  build(sp: Species): TreeVariant[] {
    let list = this.variants.get(sp);
    if (list) return list;
    list = [];
    const def = SPECIES[sp];
    for (let v = 0; v < VARIANTS; v++) {
      const rng = new Rng(1000 + v * 97 + sp.length * 13 + sp.charCodeAt(0));
      const H = lerp(def.height[0], def.height[1], (v + 0.5) / VARIANTS);
      const lods: TreeVariant['lods'] = [];
      if (sp === 'palm') {
        const { branches, top } = growPalm(rng, H);
        for (let l = 0; l < 3; l++) {
          lods.push({
            trunk: tubeBranches(branches, 0, l === 0 ? 10 : l === 1 ? 7 : 5),
            leaves: palmFronds(top, H, new Rng(v + 5), l === 2 ? 7 : 11),
          });
        }
      } else if (sp === 'bush' || sp === 'flowerbush' || sp === 'hedge') {
        const spots: { p: THREE.Vector3; s: number }[] = [];
        const hedge = sp === 'hedge';
        for (let i = 0; i < (hedge ? 90 : 46); i++) {
          const p = hedge
            ? V(rng.range(-1.9, 1.9), rng.range(0.2, H - 0.25), rng.range(-0.55, 0.55))
            : V(rng.range(-1, 1), rng.range(-0.2, 1), rng.range(-1, 1)).normalize().multiplyScalar(H * 0.42 * rng.range(0.6, 1)).add(V(0, H * 0.42, 0));
          spots.push({ p, s: 0.8 + rng.next() * 0.4 });
        }
        const center = V(0, H * 0.3, 0);
        const empty = new GeoBuilder();
        empty.vert(0, 0, 0, 0, 1, 0, 0, 0);
        empty.tri(0, 0, 0);
        const trunk = empty.build();
        for (let l = 0; l < 3; l++) {
          lods.push({ trunk, leaves: leafCards(spots, center, hedge ? 1.1 : 0.95, l === 0 ? 1 : l === 1 ? 0.5 : 0.22, new Rng(v * 3 + l), 1) });
        }
      } else {
        const conifer = sp === 'pine' || sp === 'cypress';
        const sk = conifer ? growConifer(rng, sp, H) : growDeciduous(rng, sp, H);
        let cx = 0, cy = 0, cz = 0;
        for (const s of sk.leafSpots) { cx += s.p.x; cy += s.p.y; cz += s.p.z; }
        const n = Math.max(1, sk.leafSpots.length);
        const center = V(cx / n, cy / n - (conifer ? 0 : H * 0.08), cz / n);
        const card = conifer ? (sp === 'cypress' ? 1.6 : 2.1) : sp === 'birch' ? 1.5 : sp === 'cherry' ? 1.9 : 2.2;
        lods.push({ trunk: tubeBranches(sk.branches, 3, 9), leaves: leafCards(sk.leafSpots, center, card, 1, new Rng(v + 11), conifer ? 0.25 : 0.6) });
        lods.push({ trunk: tubeBranches(sk.branches, 1, 6), leaves: leafCards(sk.leafSpots, center, card, 0.55, new Rng(v + 12), conifer ? 0.25 : 0.6) });
        lods.push({ trunk: tubeBranches(sk.branches, 0, 5), leaves: leafCards(sk.leafSpots, center, card, 0.25, new Rng(v + 13), conifer ? 0.25 : 0.6) });
      }
      list.push({ lods, height: H });
    }
    this.variants.set(sp, list);
    return list;
  }
}

// ------------------------------------------------------------------ materials with wind

export const windUniforms = {
  uTime: { value: 0 },
  uWind: { value: 0.35 },
};

function injectWind(mat: THREE.Material, leaves: boolean, key: string) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windUniforms.uTime;
    sh.uniforms.uWind = windUniforms.uWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 ip = vec3(0.0);
          #ifdef USE_INSTANCING
            ip = instanceMatrix[3].xyz;
          #endif
          float ph = dot(ip.xz, vec2(0.131, 0.173));
          float h = max(transformed.y, 0.0);
          float bend = h * h * 0.0035 * uWind;
          float s1 = sin(uTime * 1.1 + ph) + 0.5 * sin(uTime * 2.3 + ph * 1.7);
          float s2 = cos(uTime * 0.9 + ph * 1.3);
          transformed.x += s1 * bend;
          transformed.z += s2 * bend * 0.6;
          ${leaves ? 'transformed += normal * sin(uTime * 5.0 + dot(transformed, vec3(2.1, 1.7, 2.9)) + ph) * 0.045 * (0.3 + uWind);' : ''}
        }`,
      );
  };
  mat.customProgramCacheKey = () => key;
}

const matCache = new Map<string, { trunk: THREE.Material; leaves: THREE.Material; leafDepth: THREE.Material; trunkDepth: THREE.Material }>();
let palmTex: THREE.Texture | null = null;

function materialsFor(sp: Species) {
  let m = matCache.get(sp);
  if (m) return m;
  const def = SPECIES[sp];
  const barkSet = Tex[def.bark] ?? Tex.bark;
  const trunk = new THREE.MeshStandardMaterial({
    map: barkSet.map,
    normalMap: barkSet.normalMap,
    roughness: 0.95,
    color: sp === 'palm' ? 0xb0a080 : 0xffffff,
  });
  injectWind(trunk, false, 'trunk-wind');
  let leafTex: THREE.Texture;
  if (def.leaf === 'palm') leafTex = palmTex ??= palmTexture();
  else leafTex = Leaf[def.leaf] ?? Leaf.broad;
  const leaves = new THREE.MeshStandardMaterial({
    map: leafTex,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    roughness: 0.92,
    color: 0xffffff,
    alphaToCoverage: true,
    envMapIntensity: 0.55,
  });
  injectWind(leaves, true, 'leaf-wind');
  const leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide });
  injectWind(leafDepth, true, 'leaf-depth-wind');
  const trunkDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  injectWind(trunkDepth, false, 'trunk-depth-wind');
  m = { trunk, leaves, leafDepth, trunkDepth };
  matCache.set(sp, m);
  return m;
}

// ------------------------------------------------------------------ instanced system

export interface TreeInstance {
  id: number;
  species: Species;
  variant: number;
  x: number;
  y: number;
  z: number;
  rot: number;
  scale: number;
  tint: number; // 0..1 per-instance color variation
  /** decorative countryside tree (not part of the park) */
  decor?: boolean;
}

interface Bucket {
  sp: Species;
  variant: number;
  lod: number;
  trunk: THREE.InstancedMesh;
  leaves: THREE.InstancedMesh;
  cap: number;
}

/** LOD switch distances per tree detail level (0 = off ... 4 = ultra) */
const LOD_TABLE: [number, number][] = [[0, 0], [30, 100], [70, 200], [110, 300], [170, 450]];

export class TreeSystem {
  readonly group = new THREE.Group();
  readonly factory = new TreeFactory();
  private trees = new Map<number, TreeInstance>();
  private buckets = new Map<string, Bucket>();
  private dirty = true;
  private lodTimer = 0;
  private lastCam = new THREE.Vector3(1e9, 0, 0);
  private lastDir = new THREE.Vector3();
  /** widened view frustum: trees well off screen (and their shadows) are skipped */
  private cull = new ViewCull();
  /** stats from the last rebuild */
  drawn = 0;
  season = 0; // 0..1 through the year
  private leafColors = new Map<number, THREE.Color>();
  foliage = 1;
  shadowDist = 260;
  /** 0 = off, 1 = low, 2 = medium, 3 = high, 4 = ultra */
  detail = 3;

  setDetail(level: number, foliage: number) {
    this.detail = level;
    this.foliage = level <= 1 ? 0 : foliage;
    this.group.visible = level > 0;
    this.dirty = true;
  }

  constructor() {
    this.group.name = 'trees';
  }

  add(t: TreeInstance) {
    this.trees.set(t.id, t);
    this.dirty = true;
  }
  remove(id: number) {
    if (this.trees.delete(id)) this.dirty = true;
  }
  get(id: number) {
    return this.trees.get(id);
  }
  clear() {
    this.trees.clear();
    this.dirty = true;
  }
  get count() {
    return this.trees.size;
  }

  private bucket(sp: Species, variant: number, lod: number, need: number): Bucket {
    const key = `${sp}:${variant}:${lod}`;
    let b = this.buckets.get(key);
    if (b && b.cap >= need) return b;
    const cap = Math.max(16, Math.ceil(need * 1.5));
    const v = this.factory.build(sp)[variant];
    const mats = materialsFor(sp);
    if (b) {
      this.group.remove(b.trunk, b.leaves);
      b.trunk.dispose();
      b.leaves.dispose();
    }
    const trunk = new THREE.InstancedMesh(v.lods[lod].trunk, mats.trunk, cap);
    const leaves = new THREE.InstancedMesh(v.lods[lod].leaves, mats.leaves, cap);
    trunk.customDepthMaterial = mats.trunkDepth;
    leaves.customDepthMaterial = mats.leafDepth;
    trunk.castShadow = leaves.castShadow = (lod === 0 || (lod === 1 && this.detail >= 4)) && this.detail >= 2;
    trunk.receiveShadow = leaves.receiveShadow = true;
    trunk.frustumCulled = leaves.frustumCulled = false;
    leaves.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    trunk.count = leaves.count = 0;
    this.group.add(trunk, leaves);
    b = { sp, variant, lod, trunk, leaves, cap };
    this.buckets.set(key, b);
    return b;
  }

  /** leaf color for species at current season */
  private seasonColor(def: SpeciesDef, tint: number, out: THREE.Color): number {
    // returns leaf visibility scale (0 = bare)
    const base = new THREE.Color(def.leafColor);
    const s = this.season; // 0 = Jan
    if (def.evergreen) {
      out.copy(base).multiplyScalar(lerp(0.85, 1.12, tint));
      if (s < 0.15 || s > 0.92) out.multiplyScalar(0.85);
      return 1;
    }
    // spring green-up, summer, autumn coloring, winter bare
    if (def.id === 'cherry' || def.id === 'flowerbush') {
      if (s > 0.16 && s < 0.36) {
        out.set(0xffffff).multiplyScalar(lerp(0.92, 1.05, tint));
        return 1;
      }
    }
    const summer = def.id === 'cherry' ? new THREE.Color(0x6a9440) : def.id === 'flowerbush' ? new THREE.Color(0x5e8a3e) : base;
    if (s < 0.1 || s > 0.94) {
      out.copy(summer);
      return 0;
    }
    if (s < 0.2) {
      // budding: light green, partially leafed
      out.copy(summer).lerp(new THREE.Color(0xa8c860), 0.5 * (1 - (s - 0.1) / 0.1));
      return clamp((s - 0.1) / 0.06, 0.15, 1);
    }
    if (s < 0.68) {
      out.copy(summer).multiplyScalar(lerp(0.88, 1.12, tint));
      return 1;
    }
    const a = def.autumn.length ? new THREE.Color(def.autumn[Math.floor(tint * def.autumn.length) % def.autumn.length]) : summer;
    const k = clamp((s - 0.68) / 0.12, 0, 1);
    out.copy(summer).lerp(a, k);
    return s > 0.86 ? clamp(1 - (s - 0.86) / 0.08, 0, 1) : 1;
  }

  setSeason(s: number) {
    if (Math.abs(s - this.season) < 0.002) return;
    this.season = s;
    this.dirty = true;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, timeSec: number) {
    windUniforms.uTime.value = timeSec;
    this.lodTimer -= dt;
    const cam = camera.position;
    const dir = camera.getWorldDirection(this._dir);
    // rebuild when the camera has moved or turned noticeably (throttled)
    const changed = cam.distanceToSquared(this.lastCam) > 36 || dir.dot(this.lastDir) < 0.985;
    if (!this.dirty && !(changed && this.lodTimer <= 0)) return;
    this.lodTimer = 0.2;
    this.lastCam.copy(cam);
    this.lastDir.copy(dir);
    this.dirty = false;
    this.cull.update(camera, 34);
    this.rebuild(cam);
  }
  private _dir = new THREE.Vector3();

  private rebuild(cam: THREE.Vector3) {
    // count per bucket
    const lists = new Map<string, TreeInstance[]>();
    const LD = LOD_TABLE[Math.max(0, Math.min(4, this.detail))];
    const far2 = LD[1] * LD[1];
    const near2 = LD[0] * LD[0];
    if (this.detail === 0) {
      for (const b of this.buckets.values()) b.trunk.count = b.leaves.count = 0;
      return;
    }
    for (const t of this.trees.values()) {
      if (t.decor && this.foliage <= 0) continue;
      if (t.decor && this.foliage < 1) {
        // thin decorative trees by quality
        if (((t.id * 2654435761) >>> 0) / 4294967296 > this.foliage) continue;
      }
      const dx = t.x - cam.x;
      const dz = t.z - cam.z;
      const d2 = dx * dx + dz * dz;
      // skip trees outside the (widened) view; the margin keeps nearby shadow casters
      if (d2 > 900 && !this.cull.sees(t.x, t.y + 6 * t.scale, t.z, 9 * t.scale + 22)) continue;
      const lod = d2 < near2 ? 0 : d2 < far2 ? 1 : 2;
      const key = `${t.species}:${t.variant}:${lod}`;
      let l = lists.get(key);
      if (!l) lists.set(key, (l = []));
      l.push(t);
    }
    for (const b of this.buckets.values()) {
      b.trunk.count = 0;
      b.leaves.count = 0;
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    for (const [key, l] of lists) {
      const [sp, vs, ls] = key.split(':');
      const b = this.bucket(sp as Species, +vs, +ls, l.length);
      const def = SPECIES[sp as Species];
      let li = 0;
      for (let i = 0; i < l.length; i++) {
        const t = l[i];
        q.setFromAxisAngle(up, t.rot);
        p.set(t.x, t.y, t.z);
        sc.setScalar(t.scale);
        m.compose(p, q, sc);
        b.trunk.setMatrixAt(i, m);
        const vis = this.seasonColor(def, t.tint, col);
        if (vis > 0.01) {
          if (vis < 1) {
            sc.multiplyScalar(lerp(0.6, 1, vis));
            m.compose(p, q, sc);
          }
          b.leaves.setMatrixAt(li, m);
          b.leaves.setColorAt(li, col);
          li++;
        }
      }
      b.trunk.count = l.length;
      b.leaves.count = li;
      b.trunk.instanceMatrix.needsUpdate = true;
      b.leaves.instanceMatrix.needsUpdate = true;
      if (b.leaves.instanceColor) b.leaves.instanceColor.needsUpdate = true;
    }
    let drawn = 0;
    for (const l of lists.values()) drawn += l.length;
    this.drawn = drawn;
    void this.leafColors;
  }
}
