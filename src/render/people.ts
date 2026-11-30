/**
 * Instanced, shader-animated people (guests, staff, riders) and the items they carry.
 */
import * as THREE from 'three';
import { ViewCull } from './cull';
import { GeoBuilder } from './geo';
import { SHIRT_COLORS, PANTS_COLORS, SKIN_COLORS, HAIR_COLORS, BALLOON_COLORS, Guest } from '../sim/guests';
import type { Staff } from '../sim/staff';
import { STAFF } from '../data/defs';
import { ITEMS } from '../data/defs';
import { M } from './assets';

// part ids: 0 body, 1 left leg, 2 right leg, 3 left arm, 4 right arm
// color slots: 0 shirt, 1 pants, 2 skin, 3 hair, 4 shoes, 5 eyes

interface PartGeo {
  g: THREE.BufferGeometry;
  part: number;
  slot: number;
  m: THREE.Matrix4;
  /** hair pieces: -1 = the hair cap, 1 long, 2 ponytail, 3 bun (shown only for that style) */
  style?: number;
}

/**
 * Hairstyles. The style travels in the hair color attribute (red + 2 * style) so it costs no
 * extra instance data; the vertex shader hides the pieces a guest doesn't wear.
 */
export const HAIR_STYLE = { short: 0, long: 1, ponytail: 2, bun: 3, bald: 4, curly: 5 } as const;

/** a stable hairstyle for a guest */
export function hairStyleFor(id: number, child: boolean): number {
  const u = ((id * 2654435761) >>> 0) / 4294967296;
  if (u < 0.3) return HAIR_STYLE.short;
  if (u < 0.52) return HAIR_STYLE.long;
  if (u < 0.66) return HAIR_STYLE.ponytail;
  if (u < 0.76) return HAIR_STYLE.bun;
  if (u < 0.86) return child ? HAIR_STYLE.short : HAIR_STYLE.bald;
  return HAIR_STYLE.curly;
}

function capsule(r: number, len: number, seg: number) {
  return new THREE.CapsuleGeometry(r, len, Math.max(2, seg >> 2), seg);
}

function buildPersonGeometry(detail: number): THREE.BufferGeometry {
  const seg = detail >= 2 ? 10 : detail === 1 ? 7 : 5;
  const parts: PartGeo[] = [];
  const T = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  // legs (pants) + shoes
  for (const [s, part] of [[-1, 1], [1, 2]] as [number, number][]) {
    parts.push({ g: capsule(0.075, 0.68, seg), part, slot: 1, m: T(s * 0.095, 0.5, 0) });
    parts.push({ g: new THREE.BoxGeometry(0.11, 0.08, 0.24), part, slot: 4, m: T(s * 0.095, 0.05, 0.04) });
  }
  // hips & torso
  parts.push({ g: capsule(0.15, 0.12, seg), part: 0, slot: 1, m: T(0, 0.92, 0, 0, 0, Math.PI / 2, 1, 1, 0.75) });
  const torso = new THREE.LatheGeometry(
    [[0.0, 0], [0.16, 0.0], [0.175, 0.15], [0.185, 0.35], [0.17, 0.48], [0.1, 0.56], [0.0, 0.58]].map(([x, y]) => new THREE.Vector2(x, y)),
    seg + 2,
  );
  parts.push({ g: torso, part: 0, slot: 0, m: T(0, 0.92, 0, 0, 0, 0, 1, 1, 0.72) });
  // arms (sleeves shirt + forearm skin)
  for (const [s, part] of [[-1, 3], [1, 4]] as [number, number][]) {
    parts.push({ g: capsule(0.055, 0.24, seg), part, slot: 0, m: T(s * 0.215, 1.3, 0, 0, 0, s * 0.08) });
    parts.push({ g: capsule(0.045, 0.24, seg), part, slot: 2, m: T(s * 0.235, 1.02, 0.01, 0, 0, s * 0.05) });
    parts.push({ g: new THREE.SphereGeometry(0.05, seg, Math.max(3, seg >> 1)), part, slot: 2, m: T(s * 0.24, 0.85, 0.02) });
  }
  // neck, head, hair
  parts.push({ g: new THREE.CylinderGeometry(0.05, 0.055, 0.1, seg), part: 0, slot: 2, m: T(0, 1.53, 0) });
  parts.push({ g: new THREE.SphereGeometry(0.115, seg + 2, seg), part: 0, slot: 2, m: T(0, 1.66, 0.0, 0, 0, 0, 0.92, 1.05, 1) });
  parts.push({ g: new THREE.SphereGeometry(0.125, seg + 2, seg, 0, Math.PI * 2, 0, Math.PI * 0.55), part: 0, slot: 3, style: -1, m: T(0, 1.665, -0.012, -0.25, 0, 0, 0.95, 1, 1) });
  // long hair: a shell down the back of the head to the shoulders
  parts.push({ g: new THREE.CylinderGeometry(0.118, 0.138, 0.3, seg + 2, 1, true, Math.PI * 0.55, Math.PI * 0.9), part: 0, slot: 3, style: 1, m: T(0, 1.56, -0.012, 0, 0, 0, 1, 1, 0.92) });
  // ponytail, gathered at the back and hanging down
  parts.push({ g: capsule(0.04, 0.16, seg), part: 0, slot: 3, style: 2, m: T(0, 1.58, -0.155, 0.35, 0, 0) });
  parts.push({ g: new THREE.SphereGeometry(0.03, seg, Math.max(3, seg >> 1)), part: 0, slot: 3, style: 2, m: T(0, 1.69, -0.125) });
  // bun high on the back of the head
  parts.push({ g: new THREE.SphereGeometry(0.062, seg, Math.max(3, seg >> 1)), part: 0, slot: 3, style: 3, m: T(0, 1.76, -0.085) });
  if (detail >= 1) {
    for (const s of [-1, 1]) parts.push({ g: new THREE.SphereGeometry(0.016, 5, 4), part: 0, slot: 5, m: T(s * 0.04, 1.68, 0.103) });
    parts.push({ g: new THREE.SphereGeometry(0.018, 5, 4), part: 0, slot: 2, m: T(0, 1.645, 0.112) });
  }
  // merge with attributes
  const b = new GeoBuilder();
  const partAttr: number[] = [];
  const slotAttr: number[] = [];
  const styleAttr: number[] = [];
  for (const p of parts) {
    const before = b.vcount;
    b.addGeometry(p.g, p.m);
    const n = b.vcount - before;
    for (let i = 0; i < n; i++) {
      partAttr.push(p.part);
      slotAttr.push(p.slot);
      styleAttr.push(p.style ?? 0);
    }
    p.g.dispose();
  }
  const g = b.build();
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(partAttr, 1));
  g.setAttribute('aSlot', new THREE.Float32BufferAttribute(slotAttr, 1));
  g.setAttribute('aStyle', new THREE.Float32BufferAttribute(styleAttr, 1));
  return g;
}

const PERSON_VERT_PARS = /* glsl */ `
attribute float aPart;
attribute float aSlot;
attribute float aStyle;
attribute vec3 iShirt;
attribute vec3 iPants;
attribute vec3 iSkin;
attribute vec3 iHair;
attribute vec4 iAnim; // phase, walk amount, pose (0 stand, 1 sit, 2 wave, 3 arms up), scale
varying vec3 vPCol;
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0,0.0,0.0, 0.0,c,s, 0.0,-s,c); }
mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c,s,0.0, -s,c,0.0, 0.0,0.0,1.0); }
`;

const PERSON_DEFORM = /* glsl */ `
  float ph = iAnim.x;
  float walk = iAnim.y;
  float pose = iAnim.z;
  // hairstyle: show only this guest's hair pieces
  float hstyle = floor(iHair.r * 0.5);
  vec3 pos = position;
  vec3 headC = vec3(0.0, 1.66, 0.0);
  if (aStyle > 0.5 && abs(aStyle - hstyle) > 0.5) pos = headC;
  if (aStyle < -0.5) {
    if (abs(hstyle - 4.0) < 0.5) pos = headC; // bald
    else if (hstyle > 4.5) pos = headC + (pos - headC) * vec3(1.2, 1.14, 1.2); // curly volume
  }
  mat3 R = mat3(1.0);
  vec3 pivot = vec3(0.0);
  if (aPart > 0.5 && aPart < 2.5) {
    // legs pivot at hip
    pivot = vec3(0.0, 0.9, 0.0);
    float side = aPart < 1.5 ? 1.0 : -1.0;
    float a = sin(ph) * 0.55 * walk * side;
    if (pose > 0.5 && pose < 1.5) a = -1.45;
    R = rotX(a);
  } else if (aPart > 2.5) {
    pivot = vec3(0.0, 1.42, 0.0);
    float side = aPart < 3.5 ? 1.0 : -1.0;
    float a = -sin(ph) * 0.45 * walk * side;
    if (pose > 0.5 && pose < 1.5) a = -0.5;
    if (pose > 1.5 && pose < 2.5 && aPart > 3.5) a = -2.6 + sin(ph * 3.0) * 0.3;
    if (pose > 2.5) a = -2.9 + sin(ph * 2.0 + side) * 0.15;
    R = rotX(a);
  }
`;

let personMat: THREE.MeshStandardMaterial | null = null;
let personDepth: THREE.MeshDepthMaterial | null = null;

function inject(sh: THREE.WebGLProgramParametersWithUniforms, depth: boolean) {
  let vs = sh.vertexShader.replace('#include <common>', '#include <common>\n' + PERSON_VERT_PARS);
  if (depth) {
    vs = vs.replace(
      '#include <begin_vertex>',
      `${PERSON_DEFORM}
      vec3 transformed = (R * (pos - pivot) + pivot) * iAnim.w;`,
    );
  } else {
    vs = vs
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        ${PERSON_DEFORM}
        objectNormal = R * objectNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = (R * (pos - pivot) + pivot) * iAnim.w;
        vec3 hairCol = vec3(iHair.r - hstyle * 2.0, iHair.g, iHair.b);
        vPCol = aSlot < 0.5 ? iShirt : aSlot < 1.5 ? iPants : aSlot < 2.5 ? iSkin : aSlot < 3.5 ? hairCol : aSlot < 4.5 ? vec3(0.08) : vec3(0.02);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPCol;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse * vPCol, opacity );');
  }
  sh.vertexShader = vs;
}

function personMaterial() {
  if (!personMat) {
    personMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0 });
    personMat.onBeforeCompile = (sh) => inject(sh, false);
    personMat.customProgramCacheKey = () => 'person';
    personDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    personDepth.onBeforeCompile = (sh) => inject(sh, true);
    personDepth.customProgramCacheKey = () => 'person-depth';
  }
  return personMat;
}

class PersonBatch {
  mesh: THREE.InstancedMesh;
  shirt: THREE.InstancedBufferAttribute;
  pants: THREE.InstancedBufferAttribute;
  skin: THREE.InstancedBufferAttribute;
  hair: THREE.InstancedBufferAttribute;
  anim: THREE.InstancedBufferAttribute;
  n = 0;
  constructor(geo: THREE.BufferGeometry, public cap: number, shadow: boolean) {
    const g = geo.clone();
    const mk = (k: number) => new THREE.InstancedBufferAttribute(new Float32Array(cap * k), k).setUsage(THREE.DynamicDrawUsage);
    this.shirt = mk(3);
    this.pants = mk(3);
    this.skin = mk(3);
    this.hair = mk(3);
    this.anim = mk(4);
    g.setAttribute('iShirt', this.shirt);
    g.setAttribute('iPants', this.pants);
    g.setAttribute('iSkin', this.skin);
    g.setAttribute('iHair', this.hair);
    g.setAttribute('iAnim', this.anim);
    this.mesh = new THREE.InstancedMesh(g, personMaterial(), cap);
    this.mesh.customDepthMaterial = personDepth!;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  begin() {
    this.n = 0;
  }
  push(m: THREE.Matrix4, shirt: THREE.Color, pants: THREE.Color, skin: THREE.Color, hair: THREE.Color, ph: number, walk: number, pose: number, scale: number, hairStyle = 0) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.mesh.setMatrixAt(i, m);
    this.shirt.setXYZ(i, shirt.r, shirt.g, shirt.b);
    this.pants.setXYZ(i, pants.r, pants.g, pants.b);
    this.skin.setXYZ(i, skin.r, skin.g, skin.b);
    this.hair.setXYZ(i, hair.r + hairStyle * 2, hair.g, hair.b);
    this.anim.setXYZW(i, ph, walk, pose, scale);
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    for (const a of [this.shirt, this.pants, this.skin, this.hair, this.anim]) {
      a.needsUpdate = true;
      a.addUpdateRange(0, this.n * a.itemSize);
    }
  }
}

class ItemBatch {
  mesh: THREE.InstancedMesh;
  n = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, public cap: number, colored = true) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    if (colored) this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.castShadow = true;
  }
  begin() {
    this.n = 0;
  }
  push(m: THREE.Matrix4, c?: THREE.Color) {
    if (this.n >= this.cap) return;
    this.mesh.setMatrixAt(this.n, m);
    if (c && this.mesh.instanceColor) this.mesh.setColorAt(this.n, c);
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

const SHIRTS = SHIRT_COLORS.map((c) => new THREE.Color(c));
const PANTS = PANTS_COLORS.map((c) => new THREE.Color(c));
const SKINS = SKIN_COLORS.map((c) => new THREE.Color(c));
const HAIRS = HAIR_COLORS.map((c) => new THREE.Color(c));
const BALLOONS = BALLOON_COLORS.map((c) => new THREE.Color(c));
const HAT_COLORS = [0xf0e0a0, 0xd83a3a, 0x3a6ad8, 0x2fae6a, 0xf2f2f2, 0x9b59b6].map((c) => new THREE.Color(c));

export interface SeatAssignment {
  obj: THREE.Object3D;
  guest: Guest;
}

export class PeopleView {
  readonly group = new THREE.Group();
  private near: PersonBatch;
  private far: PersonBatch;
  private riders: PersonBatch;
  private balloons: ItemBatch;
  private strings: ItemBatch;
  private hats: ItemBatch;
  private umbrellas: ItemBatch;
  private food: ItemBatch;
  private plush: ItemBatch;
  private mascotHeads: ItemBatch;
  private caps: ItemBatch;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  detail = 2;
  hidden = new Set<number>();
  selectedId = -1;
  private ring: THREE.Mesh;

  constructor(cap = 4000) {
    const gNear = buildPersonGeometry(2);
    const gFar = buildPersonGeometry(0);
    this.near = new PersonBatch(gNear, 900, true);
    this.far = new PersonBatch(gFar, cap, false);
    this.riders = new PersonBatch(buildPersonGeometry(1), 1500, true);
    this.group.add(this.near.mesh, this.far.mesh, this.riders.mesh);
    const balloonGeo = new THREE.LatheGeometry([[0, 0], [0.06, 0.02], [0.2, 0.15], [0.24, 0.32], [0.2, 0.48], [0.1, 0.56], [0, 0.58]].map(([x, y]) => new THREE.Vector2(x, y)), 12);
    this.balloons = new ItemBatch(balloonGeo, new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.05 }), 1500);
    this.strings = new ItemBatch(new THREE.CylinderGeometry(0.004, 0.004, 1, 3).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: 0xf0f0f0 }), 1500, false);
    const hatGeo = new THREE.LatheGeometry([[0, 0.0], [0.26, 0.0], [0.26, 0.015], [0.14, 0.02], [0.135, 0.1], [0.1, 0.15], [0, 0.155]].map(([x, y]) => new THREE.Vector2(x, y)), 14);
    this.hats = new ItemBatch(hatGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), 1500);
    const umbGeo = new THREE.ConeGeometry(0.62, 0.28, 10, 1, true);
    umbGeo.translate(0, 0.14, 0);
    const umbMat = new THREE.MeshStandardMaterial({ roughness: 0.5, side: THREE.DoubleSide });
    this.umbrellas = new ItemBatch(umbGeo, umbMat, 1500);
    this.food = new ItemBatch(new THREE.BoxGeometry(0.1, 0.12, 0.1), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 1500);
    const plushGeo = new THREE.SphereGeometry(0.11, 8, 6);
    this.plush = new ItemBatch(plushGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), 800);
    // mascot head: big head with ears
    const mg = new GeoBuilder();
    mg.sphere(new THREE.Vector3(0, 0, 0), 0.32, 14, 10);
    mg.sphere(new THREE.Vector3(-0.22, 0.25, 0), 0.1, 8, 6);
    mg.sphere(new THREE.Vector3(0.22, 0.25, 0), 0.1, 8, 6);
    mg.sphere(new THREE.Vector3(0, -0.05, 0.27), 0.11, 8, 6);
    this.mascotHeads = new ItemBatch(mg.build(), new THREE.MeshStandardMaterial({ roughness: 0.95 }), 64);
    const capGeo = new THREE.SphereGeometry(0.13, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    this.caps = new ItemBatch(capGeo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), 256);
    for (const b of [this.balloons, this.strings, this.hats, this.umbrellas, this.food, this.plush, this.mascotHeads, this.caps]) this.group.add(b.mesh);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 24), new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.9, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.group.add(this.ring);
    void M;
  }

  setDetail(d: number) {
    this.detail = d;
    this.near.mesh.castShadow = d >= 1;
  }

  /** widened view frustum for skipping off-screen people */
  private cull = new ViewCull();
  private itemColors = new Map<string, THREE.Color>();
  private plushColors = [0xb07848, 0xf2f2f2, 0xd8a8c0, 0x4a4a4a].map((c) => new THREE.Color(c));
  private staffColors = new Map<string, THREE.Color>();
  private mascotColors = [0xf2f2f2, 0xe8902a, 0x8a5a3a].map((c) => new THREE.Color(c));
  /** guests drawn last frame (for the FPS overlay / debugging) */
  drawn = 0;

  update(guests: Guest[], staff: Staff[], seats: SeatAssignment[], alpha: number, camera: THREE.PerspectiveCamera, time: number, raining: boolean) {
    const cam = camera.position;
    this.cull.update(camera, 16);
    let drawn = 0;
    const near = this.near;
    const far = this.far;
    near.begin();
    far.begin();
    this.riders.begin();
    for (const b of [this.balloons, this.strings, this.hats, this.umbrellas, this.food, this.plush, this.mascotHeads, this.caps]) b.begin();
    const nearD2 = this.detail >= 2 ? 70 * 70 : this.detail === 1 ? 40 * 40 : 0;
    const m = this.m;
    const q = this.q;
    const v = this.v;
    const s = this.s;
    let selFound = false;
    for (const g of guests) {
      if (g.state === 'riding' || g.state === 'gone') continue;
      const x = g.px + (g.x - g.px) * alpha;
      const y = g.py + (g.y - g.py) * alpha;
      const z = g.pz + (g.z - g.pz) * alpha;
      const dx = x - cam.x;
      const dz = z - cam.z;
      const d2 = dx * dx + dz * dz;
      if (g.id !== this.selectedId && d2 > 100 && !this.cull.sees(x, y + 1, z, 4)) continue;
      drawn++;
      const sitting = g.state === 'sitting';
      q.setFromAxisAngle(this.up, g.heading);
      v.set(x, y + (sitting ? -0.35 : 0), z);
      s.setScalar(1);
      m.compose(v, q, s);
      const ph = time * 7.5 * g.speed + g.id * 1.7;
      const walk = g.moving ? 1 : 0;
      const pose = sitting ? 1 : g.state === 'watching' ? 2 : 0;
      const batch = d2 < nearD2 ? near : far;
      batch.push(m, SHIRTS[g.colors[0]], PANTS[g.colors[1]], SKINS[g.colors[2]], HAIRS[g.colors[3]], ph, walk, pose, g.height, g.hat >= 0 ? HAIR_STYLE.short : hairStyleFor(g.id, g.height < 0.85));
      if (g.id === this.selectedId) {
        this.ring.position.set(x, y + 0.05, z);
        selFound = true;
      }
      if (d2 > 220 * 220) continue;
      const hs = g.height;
      if (g.balloon >= 0) {
        const bob = Math.sin(time * 2 + g.id) * 0.08;
        const sx = x + Math.sin(g.heading + 1.4) * 0.28 + Math.sin(time * 1.3 + g.id) * 0.08;
        const sz = z + Math.cos(g.heading + 1.4) * 0.28;
        const top = y + 2.5 * hs + 0.4 + bob;
        m.makeTranslation(sx, top, sz);
        this.balloons.push(m, BALLOONS[g.balloon]);
        const hand = y + 0.85 * hs;
        m.makeScale(1, top - hand, 1).setPosition(sx, hand, sz);
        this.strings.push(m);
      }
      if (g.umbrella >= 0 && raining && !sitting) {
        m.compose(v.set(x, y + 1.95 * hs, z), q, s.setScalar(hs));
        this.umbrellas.push(m, BALLOONS[g.umbrella]);
      } else if (g.hat >= 0) {
        m.compose(v.set(x, y + 1.72 * hs + (sitting ? -0.35 : 0), z), q, s.setScalar(hs));
        this.hats.push(m, HAT_COLORS[g.hat]);
      }
      if (g.holding && !sitting) {
        const I = ITEMS[g.holding];
        const hx = x + Math.sin(g.heading + 1.3) * 0.24 * hs;
        const hz = z + Math.cos(g.heading + 1.3) * 0.24 * hs;
        m.compose(v.set(hx, y + 1.0 * hs, hz), q, s.set(1, I.kind === 'drink' ? 1.4 : 0.8, 1));
        let fc = this.itemColors.get(g.holding);
        if (!fc) this.itemColors.set(g.holding, (fc = new THREE.Color(I.color ?? 0xffffff)));
        this.food.push(m, fc);
      }
      if (g.plush >= 0) {
        const hx = x + Math.sin(g.heading - 1.0) * 0.2 * hs;
        const hz = z + Math.cos(g.heading - 1.0) * 0.2 * hs;
        m.makeTranslation(hx, y + 1.1 * hs, hz);
        this.plush.push(m, this.plushColors[g.plush]);
      }
    }
    this.ring.visible = selFound;
    this.drawn = drawn;
    // staff
    for (const st of staff) {
      const x = st.px + (st.x - st.px) * alpha;
      const y = st.py + (st.y - st.py) * alpha;
      const z = st.pz + (st.z - st.pz) * alpha;
      q.setFromAxisAngle(this.up, st.heading);
      m.compose(v.set(x, y, z), q, s.setScalar(1));
      if (st.id + 100000 !== this.selectedId && !this.cull.sees(x, y + 1, z, 4)) continue;
      let shirt = this.staffColors.get(st.type);
      if (!shirt) this.staffColors.set(st.type, (shirt = new THREE.Color(STAFF[st.type].color)));
      const ent = st.type === 'entertainer';
      const mascotCol = this.mascotColors[st.costume] ?? this.mascotColors[0];
      const ph = time * 7 + st.id;
      const pose = ent && !st.moving ? 2 : 0;
      near.push(m, ent ? mascotCol : shirt, ent ? mascotCol : PANTS[0], ent ? mascotCol : SKINS[(st.id * 3) % SKINS.length], HAIRS[st.id % HAIRS.length], ph, st.moving ? 1 : 0, pose, ent ? 1.08 : 1);
      if (ent) {
        m.compose(v.set(x, y + 1.78, z), q, s.setScalar(1));
        this.mascotHeads.push(m, mascotCol);
      } else {
        m.compose(v.set(x, y + 1.68, z), q, s.setScalar(1));
        let cap = this.staffColors.get(st.type + ':cap');
        if (!cap) this.staffColors.set(st.type + ':cap', (cap = shirt.clone().multiplyScalar(0.7)));
        this.caps.push(m, cap);
      }
      if (st.id + 100000 === this.selectedId) {
        this.ring.position.set(x, y + 0.05, z);
        this.ring.visible = true;
      }
    }
    // riders
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    const ws = new THREE.Vector3();
    for (const sa of seats) {
      sa.obj.updateWorldMatrix(true, false);
      sa.obj.matrixWorld.decompose(wp, wq, ws);
      const g = sa.guest;
      m.compose(wp.add(this.v.set(0, -0.48 * g.height, 0).applyQuaternion(wq)), wq, ws.setScalar(1));
      const thrill = (sa as any).thrill ?? 0;
      this.riders.push(m, SHIRTS[g.colors[0]], PANTS[g.colors[1]], SKINS[g.colors[2]], HAIRS[g.colors[3]], time * 2 + g.id, 0, thrill > 0.5 && g.id % 3 === 0 ? 3 : 1, g.height, g.hat >= 0 ? HAIR_STYLE.short : hairStyleFor(g.id, g.height < 0.85));
    }
    near.end();
    far.end();
    this.riders.end();
    for (const b of [this.balloons, this.strings, this.hats, this.umbrellas, this.food, this.plush, this.mascotHeads, this.caps]) b.end();
  }
}
