/**
 * Animated grass blades around the camera. Blades are positioned on the GPU using the terrain
 * height texture and masked by a per-tile grass mask (no grass on paths, buildings, water...).
 */
import * as THREE from 'three';
import { World, TILE } from '../sim/world';

const vert = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
attribute vec3 aBlade; // local x, z offset in patch, random
uniform sampler2D tHeight;
uniform sampler2D tMask;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uTime;
uniform float uWind;
uniform float uCorners;
uniform float uMapSize;
varying float vT;
varying float vRnd;
varying vec3 vWPos;
varying float vMask;
void main() {
  vec2 p = uCenter + aBlade.xy;
  float rnd = aBlade.z;
  vec2 cuv = (p / ${TILE.toFixed(1)} + 0.5) / uCorners;
  float gy = texture2D(tHeight, cuv).r;
  float mask = texture2D(tMask, p / uMapSize).r;
  float dist = length(aBlade.xy);
  float fade = 1.0 - smoothstep(uRadius * 0.65, uRadius, dist);
  if (p.x < 0.0 || p.y < 0.0 || p.x > uMapSize || p.y > uMapSize) mask = 0.0;
  float h = (0.2 + rnd * 0.26) * mask * fade;
  vec3 pos = position;
  float t = uv.y;
  vT = t;
  vRnd = rnd;
  vMask = mask * fade;
  // rotate blade around Y by random angle
  float a = rnd * 6.2831;
  float ca = cos(a), sa = sin(a);
  vec3 lp = vec3(pos.x * ca, pos.y * h, pos.x * sa);
  // wind bend grows with height
  float w = sin(uTime * 1.7 + p.x * 0.35 + p.y * 0.21) * 0.5 + sin(uTime * 2.9 + p.x * 0.8) * 0.25;
  lp.x += w * t * t * 0.22 * (0.4 + uWind);
  lp.z += cos(uTime * 1.3 + p.y * 0.4) * t * t * 0.08 * (0.4 + uWind);
  vec3 world = vec3(p.x, gy, p.y) + lp;
  vWPos = world;
  vec4 mvPosition = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const frag = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform vec3 uBase;
uniform vec3 uTip;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform vec3 uAmbient;
varying float vT;
varying float vRnd;
varying vec3 vWPos;
varying float vMask;
void main() {
  if (vMask < 0.02) discard;
  vec3 col = mix(uBase, uTip, vT) * (0.82 + vRnd * 0.36);
  float light = 0.55 + 0.45 * max(uSunDir.y, 0.0);
  vec3 c = col * (uAmbient + uSun * light * (0.5 + vT * 0.6));
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export class GrassSystem {
  mesh: THREE.Mesh | null = null;
  material: THREE.ShaderMaterial;
  maskTex: THREE.DataTexture;
  private maskData: Uint8Array;
  private level = 0;
  private lastVersion = -1;
  private entCount = -1;

  constructor(private world: World, heightTex: THREE.Texture) {
    const S = world.size;
    this.maskData = new Uint8Array(S * S);
    this.maskTex = new THREE.DataTexture(this.maskData, S, S, THREE.RedFormat);
    this.maskTex.magFilter = THREE.LinearFilter;
    this.maskTex.minFilter = THREE.LinearFilter;
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      fog: true,
      side: THREE.DoubleSide,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          tHeight: { value: null },
          tMask: { value: null },
          uCenter: { value: new THREE.Vector2() },
          uRadius: { value: 50 },
          uTime: { value: 0 },
          uWind: { value: 0.3 },
          uCorners: { value: S + 1 },
          uMapSize: { value: S * TILE },
          uBase: { value: new THREE.Color(0x2a4a16) },
          uTip: { value: new THREE.Color(0x7aa83a) },
          uSun: { value: new THREE.Color(1, 1, 1) },
          uSunDir: { value: new THREE.Vector3(0, 1, 0) },
          uAmbient: { value: new THREE.Color(0.3, 0.35, 0.4) },
        },
      ]),
    });
    this.material.uniforms.tHeight.value = heightTex;
    this.material.uniforms.tMask.value = this.maskTex;
  }

  setLevel(level: number, parent: THREE.Object3D) {
    if (level === this.level && (this.mesh || level === 0)) return;
    this.level = level;
    if (this.mesh) {
      this.mesh.geometry.dispose();
      parent.remove(this.mesh);
      this.mesh = null;
    }
    if (level === 0) return;
    const count = level === 1 ? 18000 : 60000;
    const radius = level === 1 ? 38 : 56;
    this.material.uniforms.uRadius.value = radius;
    // blade: 3 segments, 7 verts (triangle strip as indexed triangles)
    const segs = 3;
    const vertsPer = segs * 2 + 1;
    const pos = new Float32Array(count * vertsPer * 3);
    const uv = new Float32Array(count * vertsPer * 2);
    const blade = new Float32Array(count * vertsPer * 3);
    const idx: number[] = [];
    let seed = 12345;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let b = 0; b < count; b++) {
      // distribute in a disc, denser near center
      const r = Math.pow(rnd(), 0.62) * radius;
      const a = rnd() * Math.PI * 2;
      const bx = Math.cos(a) * r;
      const bz = Math.sin(a) * r;
      const rr = rnd();
      const w = 0.06 + rnd() * 0.045;
      const base = b * vertsPer;
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const ww = w * (1 - t * 0.85);
        if (s < segs) {
          for (const side of [-1, 1]) {
            const vi = base + s * 2 + (side > 0 ? 1 : 0);
            pos[vi * 3] = side * ww;
            pos[vi * 3 + 1] = t;
            pos[vi * 3 + 2] = 0;
            uv[vi * 2] = side > 0 ? 1 : 0;
            uv[vi * 2 + 1] = t;
            blade[vi * 3] = bx;
            blade[vi * 3 + 1] = bz;
            blade[vi * 3 + 2] = rr;
          }
        } else {
          const vi = base + segs * 2;
          pos[vi * 3] = 0;
          pos[vi * 3 + 1] = 1;
          uv[vi * 2] = 0.5;
          uv[vi * 2 + 1] = 1;
          blade[vi * 3] = bx;
          blade[vi * 3 + 1] = bz;
          blade[vi * 3 + 2] = rr;
        }
      }
      for (let s = 0; s < segs - 1; s++) {
        const a0 = base + s * 2;
        idx.push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2);
      }
      const l = base + (segs - 1) * 2;
      idx.push(l, l + 1, base + segs * 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aBlade', new THREE.BufferAttribute(blade, 3));
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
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

  update(focus: THREE.Vector3, time: number, wind: number, sun: THREE.Color, sunDir: THREE.Vector3, ambient: THREE.Color, season: THREE.Vector3) {
    if (!this.mesh) return;
    const u = this.material.uniforms;
    // snap to avoid swimming
    u.uCenter.value.set(Math.round(focus.x), Math.round(focus.z));
    u.uTime.value = time;
    u.uWind.value = wind;
    u.uSun.value.copy(sun);
    u.uSunDir.value.copy(sunDir);
    u.uAmbient.value.copy(ambient);
    u.uBase.value.setRGB(0.1 * season.x, 0.19 * season.y, 0.05 * season.z);
    u.uTip.value.setRGB(0.27 * season.x, 0.4 * season.y, 0.13 * season.z);
  }
}
