/**
 * Grass blades on all the grassy ground the camera can see.
 *
 * Blades sit on fixed world grids ("rings") around the camera: ring 0 is dense and short-range,
 * and each further ring doubles the spacing and the range, with wider blades. Rings cross-fade
 * blade by blade, so detail thins out gradually with distance instead of ending at a visible edge.
 * Positions come from hashing the world grid cell, so blades never slide as the camera moves.
 *
 * Each blade takes the terrain's own grass colour at its root (same textures, macro tint,
 * season and wetness as the ground shader) and is lit as standard material with the ground's
 * normal, so it receives the same sun, sky light and shadows as the ground it grows from.
 */
import * as THREE from 'three';
import { World, TILE } from '../sim/world';
import { Tex, MacroNoise } from './assets';
import type { TerrainUniforms } from './terrain';

/** per quality level: grid cells per ring side, ring count, ring 0 cell size (m) */
const LEVELS: Record<1 | 2, { grid: number; rings: number; cell: number }> = {
  1: { grid: 88, rings: 4, cell: 0.38 },
  2: { grid: 128, rings: 4, cell: 0.3 },
};

const vertPars = /* glsl */ `
attribute vec3 aCell; // grid x, grid z, ring
attribute vec2 aShape; // across (-1..1, tapered), up (0..1)
uniform sampler2D tGHeight;
uniform sampler2D tGMask;
uniform sampler2D tGGrass;
uniform sampler2D tGMacro;
uniform vec3 uGCam;
uniform vec3 uGFwd;
uniform float uGCell;
uniform float uGGrid;
uniform float uGRange;
uniform float uGTime;
uniform float uGWind;
uniform float uGCorners;
uniform float uGMapSize;
uniform vec3 uSeason;
uniform float uWet;
uniform float uSnow;
varying vec3 vGrassCol;
vec3 gHash3(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yzz) * p3.zyx);
}
`;

const vertMain = /* glsl */ `
  // ---- blade placement: world-stable cells of this blade's ring
  float gk = aCell.z;
  float gcs = uGCell * exp2(gk);
  float gD = uGRange * exp2(gk);
  vec2 gcen = uGCam.xz + uGFwd.xz * (0.5 * gD);
  vec2 gcell = floor(gcen / gcs) - uGGrid * 0.5 + aCell.xy;
  vec3 gh = gHash3(gcell + gk * 131.7);
  vec2 groot = (gcell + gh.xy) * gcs;
  float grnd = gh.z;
  vec2 gcuv = (groot / ${TILE.toFixed(1)} + 0.5) / uGCorners;
  vec3 gw0 = vec3(groot.x, texture2D(tGHeight, gcuv).r, groot.y);
  // ---- visibility: range of this ring (cross-faded with the next ring), grass mask, frustum
  float gd = distance(gw0, uGCam);
  float gvis = 1.0 - smoothstep(gD * 0.7, gD, gd);
  if (gk > 0.5) gvis *= smoothstep(gD * 0.35, gD * 0.5, gd);
  if (groot.x < 0.0 || groot.y < 0.0 || groot.x > uGMapSize || groot.y > uGMapSize) gvis = 0.0;
  vec4 gclip = projectionMatrix * (viewMatrix * vec4(gw0, 1.0));
  float gm = 1.15 * gclip.w + 2.0;
  if (gclip.w < 0.05 || abs(gclip.x) > gm || abs(gclip.y) > gm) gvis = 0.0;
  if (gvis > 0.0) gvis *= texture2D(tGMask, groot / uGMapSize).r;
  // dissolve blade by blade rather than shrinking them all together
  float gsel = fract(grnd * 17.31);
  float gs = smoothstep(gsel * 0.8, gsel * 0.8 + 0.2, gvis) * (1.0 - uSnow);
  if (gs < 0.01) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  // ---- blade shape
  float gt = aShape.y;
  float gwid = gcs * (0.17 + 0.13 * fract(grnd * 7.13)) * mix(0.5, 1.0, gs);
  float ghgt = (0.2 + grnd * 0.26) * (1.0 + 0.18 * gk) * gs;
  float gang = fract(grnd * 3.71) * 6.2831;
  vec2 gdir = vec2(cos(gang), sin(gang));
  vec3 glp = vec3(gdir.x * aShape.x * gwid, gt * ghgt, gdir.y * aShape.x * gwid);
  float gwv = sin(uGTime * 1.7 + groot.x * 0.35 + groot.y * 0.21) * 0.5 + sin(uGTime * 2.9 + groot.x * 0.8) * 0.25;
  float gbend = gt * gt * (0.4 + uGWind) * gs;
  glp.x += gwv * gbend * 0.22 + (fract(grnd * 5.3) - 0.5) * gt * gt * 0.12 * gs;
  glp.z += cos(uGTime * 1.3 + groot.y * 0.4) * gbend * 0.08 + (fract(grnd * 9.7) - 0.5) * gt * gt * 0.12 * gs;
  vec3 gWorld = gw0 + glp;
  // ---- lit like the ground it grows from
  float gtx = 1.0 / uGCorners;
  float ghl = texture2D(tGHeight, gcuv - vec2(gtx, 0.0)).r;
  float ghr = texture2D(tGHeight, gcuv + vec2(gtx, 0.0)).r;
  float ghd = texture2D(tGHeight, gcuv - vec2(0.0, gtx)).r;
  float ghu = texture2D(tGHeight, gcuv + vec2(0.0, gtx)).r;
  vec3 objectNormal = normalize(vec3(ghl - ghr, ${(2 * TILE).toFixed(1)}, ghd - ghu));
  // ---- the ground shader's grass colour at the root (see makeTerrainMaterial)
  vec4 gmac = textureLod(tGMacro, groot / 220.0, 0.0);
  vec4 gmac2 = textureLod(tGMacro, groot / 47.0, 0.0);
  vec3 gga = mix(textureLod(tGGrass, groot / 6.0, 2.0).rgb, textureLod(tGGrass, groot / 23.0 + 0.37, 2.0).rgb, 0.35 + 0.3 * gmac.g);
  gga *= mix(vec3(0.78, 0.86, 0.8), vec3(1.16, 1.08, 0.88), gmac.r);
  gga *= mix(vec3(1.06, 0.98, 0.92), vec3(0.92, 1.02, 1.04), gmac2.r);
  gga *= uSeason * mix(1.0, 0.72, uWet);
  // darker at the root, brighter at the tip, a little variation per blade
  vGrassCol = gga * (0.88 + 0.24 * fract(grnd * 11.3)) * mix(0.55, 1.2, gt);
`;

export class GrassSystem {
  mesh: THREE.Mesh | null = null;
  material: THREE.MeshStandardMaterial;
  maskTex: THREE.DataTexture;
  private maskData: Uint8Array;
  private level = 0;
  private lastVersion = -1;
  private entCount = -1;
  /** furthest distance any blade can show at the current level */
  private reach = 0;
  private u: Record<string, THREE.IUniform>;

  constructor(private world: World, heightTex: THREE.Texture, terrainU: TerrainUniforms) {
    const S = world.size;
    this.maskData = new Uint8Array(S * S);
    this.maskTex = new THREE.DataTexture(this.maskData, S, S, THREE.RedFormat);
    this.maskTex.magFilter = THREE.LinearFilter;
    this.maskTex.minFilter = THREE.LinearFilter;
    this.u = {
      tGHeight: { value: heightTex },
      tGMask: { value: this.maskTex },
      tGGrass: { value: Tex.grass.map },
      tGMacro: { value: MacroNoise },
      uGCam: { value: new THREE.Vector3() },
      uGFwd: { value: new THREE.Vector3() },
      uGCell: { value: 0.3 },
      uGGrid: { value: 128 },
      uGRange: { value: 34 },
      uGTime: { value: 0 },
      uGWind: { value: 0.3 },
      uGCorners: { value: S + 1 },
      uGMapSize: { value: S * TILE },
      // shared with the ground shader, so season, rain and snow stay in step
      uSeason: terrainU.uSeason,
      uWet: terrainU.uWet,
      uSnow: terrainU.uSnow,
    };
    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side: THREE.DoubleSide });
    this.material.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + vertPars)
        .replace('#include <beginnormal_vertex>', vertMain)
        .replace('#include <begin_vertex>', 'vec3 transformed = gWorld;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGrassCol;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb *= vGrassCol;')
        // both faces of a blade take the ground normal (no back-face flip)
        .replace('#include <normal_fragment_begin>', 'float faceDirection = gl_FrontFacing ? 1.0 : -1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
    };
    this.material.customProgramCacheKey = () => 'grass-rings';
  }

  setLevel(level: number, parent: THREE.Object3D) {
    if (level === this.level && (this.mesh || level === 0)) return;
    this.level = level;
    if (this.mesh) {
      this.mesh.geometry.dispose();
      parent.remove(this.mesh);
      this.mesh = null;
    }
    if (level !== 1 && level !== 2) return;
    const L = LEVELS[level];
    const G = L.grid;
    // ring 0's grid, centred half its range ahead of the camera, reaches about this far
    const range = (G * L.cell) / 1.12;
    this.u.uGCell.value = L.cell;
    this.u.uGGrid.value = G;
    this.u.uGRange.value = range;
    this.reach = range * 2 ** (L.rings - 1);
    // one blade: 3 tapered segments, 7 vertices. Shape lives in aShape; position is all zeros,
    // so passes that swap in their own material (ambient occlusion, depth of field) draw nothing.
    const segs = 3;
    const shape: number[] = [];
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      shape.push(-(1 - t * 0.85), t, 1 - t * 0.85, t);
    }
    shape.push(0, 1);
    const idx: number[] = [];
    for (let s = 0; s < segs - 1; s++) {
      const a = s * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    idx.push((segs - 1) * 2, (segs - 1) * 2 + 1, segs * 2);
    const count = G * G * L.rings;
    const cells = new Float32Array(count * 3);
    let n = 0;
    for (let k = 0; k < L.rings; k++)
      for (let z = 0; z < G; z++)
        for (let x = 0; x < G; x++) {
          cells[n++] = x;
          cells[n++] = z;
          cells[n++] = k;
        }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((segs * 2 + 1) * 3), 3));
    // placeholder normals: without the attribute three.js would compile a flat-shaded variant
    // (the real normal, the ground's, is computed in the vertex shader)
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array((segs * 2 + 1) * 3), 3));
    g.setAttribute('aShape', new THREE.Float32BufferAttribute(shape, 2));
    g.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 3));
    g.setIndex(idx);
    g.instanceCount = count;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.raycast = () => {};
    this.mesh.renderOrder = 1;
    this.mesh.name = 'grass';
    parent.add(this.mesh);
  }

  /** rebuild the grass mask when paths/objects change */
  updateMask(isGrassTile: (i: number) => boolean, version: number, entCount: number) {
    if (version === this.lastVersion && entCount === this.entCount) return;
    this.lastVersion = version;
    this.entCount = entCount;
    for (let i = 0; i < this.maskData.length; i++) this.maskData[i] = isGrassTile(i) ? 255 : 0;
    this.maskTex.needsUpdate = true;
  }

  update(camera: THREE.Camera, time: number, wind: number) {
    if (!this.mesh) return;
    const p = camera.position;
    const S = this.world.size * TILE;
    const ground = this.world.heightAt(Math.min(Math.max(p.x, 0), S - 0.01), Math.min(Math.max(p.z, 0), S - 0.01));
    // too high up for any blade to be in range: skip the draw entirely
    this.mesh.visible = p.y - ground < this.reach;
    this.u.uGCam.value.copy(p);
    camera.getWorldDirection(this.u.uGFwd.value);
    this.u.uGTime.value = time;
    this.u.uGWind.value = wind;
  }
}
