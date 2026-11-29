/**
 * Water surface with depth-based color and transparency (from the terrain height texture),
 * animated normals, fresnel reflections (sky cubemap or optional planar mirror), sun glints,
 * shoreline foam and rain ripples.
 */
import * as THREE from 'three';
import { WaterNormal } from './assets';
import { TILE } from '../sim/world';

const vert = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
varying vec3 vWPos;
varying vec4 vClip;
uniform mat4 uReflMatrix;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWPos = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  vClip = uReflMatrix * wp;
  #include <fog_vertex>
}
`;

const frag = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D tNormal;
uniform sampler2D tHeight;
uniform sampler2D tRefl;
uniform samplerCube tSky;
uniform float uHasRefl;
uniform float uTime;
uniform float uWater;
uniform float uMapSize;
uniform float uCorners;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunI;
uniform vec3 uAmbient;
uniform float uRain;
uniform float uOcean;
varying vec3 vWPos;
varying vec4 vClip;

float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

vec2 rainRipples(vec2 p, float t) {
  vec2 acc = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (k == 0 ? 1.3 : 0.83) + float(k) * 7.1;
    vec2 cell = floor(q);
    vec2 f = fract(q) - 0.5;
    float rnd = h21(cell + float(k) * 3.7);
    vec2 off = vec2(h21(cell + 1.3), h21(cell + 2.9)) - 0.5;
    float ph = fract(t * (0.8 + rnd * 0.6) + rnd);
    vec2 d = f - off * 0.5;
    float r = length(d);
    float ring = sin((r - ph * 0.6) * 60.0) * smoothstep(0.0, 0.05, ph * 0.6 - r + 0.05) * (1.0 - ph) * smoothstep(0.6, 0.0, r);
    acc += normalize(d + 1e-4) * ring;
  }
  return acc;
}

void main() {
  vec2 cuv = (vWPos.xz / ${TILE.toFixed(1)} + 0.5) / uCorners;
  float ground = texture2D(tHeight, cuv).r;
  float depth = uWater - ground;
  if (uOcean > 0.5 && (vWPos.x < 0.0 || vWPos.z < 0.0 || vWPos.x > uMapSize || vWPos.z > uMapSize)) depth = 6.0;
  if (depth < -0.05) discard;
  depth = max(depth, 0.0);

  vec2 p = vWPos.xz;
  vec3 n1 = texture2D(tNormal, p / 19.0 + vec2(uTime * 0.012, uTime * 0.008)).xyz * 2.0 - 1.0;
  vec3 n2 = texture2D(tNormal, p / 7.3 - vec2(uTime * 0.017, -uTime * 0.011)).xyz * 2.0 - 1.0;
  vec3 n3 = texture2D(tNormal, p / 53.0 + vec2(-uTime * 0.005, uTime * 0.007)).xyz * 2.0 - 1.0;
  vec3 tn = normalize(vec3(n1.xy * 0.6 + n2.xy * 0.45 + n3.xy * 0.5, 1.0));
  tn.xy *= mix(0.35, 1.0, smoothstep(0.0, 1.5, depth));
  if (uRain > 0.0) tn.xy += rainRipples(p * 0.9, uTime) * 0.6 * uRain;
  vec3 n = normalize(vec3(tn.x, tn.z, tn.y));

  vec3 V = normalize(cameraPosition - vWPos);
  float ndv = max(dot(n, V), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, n);
  vec3 refl = textureCube(tSky, R).rgb;
  if (uHasRefl > 0.5) {
    vec2 suv = vClip.xy / vClip.w;
    suv += n.xz * 0.03;
    vec3 pr = texture2D(tRefl, suv).rgb;
    refl = pr;
  }
  vec3 shallow = vec3(0.07, 0.24, 0.22);
  vec3 deep = vec3(0.006, 0.04, 0.07);
  float absorb = 1.0 - exp(-depth * 0.35);
  vec3 body = mix(shallow, deep, absorb);
  float light = max(dot(vec3(0.0, 1.0, 0.0), uSunDir), 0.0) * uSunI * 0.3;
  body *= uAmbient + uSunColor * light;
  // subsurface-ish glow on wave faces toward the sun
  float sss = pow(max(dot(V, -uSunDir + vec3(0.0, 0.3, 0.0)), 0.0), 4.0) * 0.15 * uSunI;
  body += vec3(0.05, 0.25, 0.22) * sss * (1.0 - absorb);
  vec3 col = mix(body, refl, fres);
  // sun glint
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(n, H), 0.0), 700.0) * 18.0 + pow(max(dot(n, H), 0.0), 90.0) * 0.4;
  col += uSunColor * spec * uSunI * step(0.0, uSunDir.y);
  // shoreline foam
  float fn = texture2D(tNormal, p / 3.1 + uTime * 0.03).z;
  float wave = sin(depth * 14.0 - uTime * 1.6 + fn * 6.0) * 0.5 + 0.5;
  float foam = smoothstep(0.45, 0.0, depth) * smoothstep(0.35, 0.8, wave * fn + 0.25);
  foam = max(foam, smoothstep(0.08, 0.0, depth) * 0.7);
  col = mix(col, (uAmbient * 1.4 + uSunColor * light * 1.2) * 0.75, foam * 0.6);
  float alpha = clamp(mix(0.35, 1.0, smoothstep(0.0, 2.4, depth)) + fres * 0.5 + foam, 0.0, 1.0);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export class WaterView {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly cubeRT: THREE.WebGLCubeRenderTarget;
  readonly cubeCam: THREE.CubeCamera;
  reflRT: THREE.WebGLRenderTarget | null = null;
  private reflCam = new THREE.PerspectiveCamera();
  private clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  constructor(mapSize: number, heightTex: THREE.Texture, ocean = false) {
    this.cubeRT = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
    this.cubeCam = new THREE.CubeCamera(1, 30000, this.cubeRT);
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      fog: true,
      depthWrite: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          tNormal: { value: null },
          tHeight: { value: null },
          tRefl: { value: null },
          tSky: { value: null },
          uHasRefl: { value: 0 },
          uTime: { value: 0 },
          uWater: { value: 2.5 },
          uMapSize: { value: mapSize * TILE },
          uCorners: { value: mapSize + 1 },
          uSunDir: { value: new THREE.Vector3(0, 1, 0) },
          uSunColor: { value: new THREE.Color(1, 1, 1) },
          uSunI: { value: 1 },
          uAmbient: { value: new THREE.Color(0.4, 0.45, 0.5) },
          uRain: { value: 0 },
          uOcean: { value: ocean ? 1 : 0 },
          uReflMatrix: { value: new THREE.Matrix4() },
        },
      ]),
    });
    const u = this.material.uniforms;
    u.tNormal.value = WaterNormal;
    u.tHeight.value = heightTex;
    u.tSky.value = this.cubeRT.texture;
    const span = ocean ? 6000 : mapSize * TILE;
    const g = new THREE.PlaneGeometry(span, span, 1, 1);
    g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.position.set((mapSize * TILE) / 2, 0, (mapSize * TILE) / 2);
    this.mesh.renderOrder = 2;
    this.mesh.name = 'water';
  }

  setLevel(y: number) {
    this.mesh.position.y = y;
    this.material.uniforms.uWater.value = y;
  }

  /** Render the sky into the reflection cubemap */
  updateSkyCube(renderer: THREE.WebGLRenderer, skyScene: THREE.Scene) {
    this.cubeCam.position.set(0, 0, 0);
    this.cubeCam.update(renderer, skyScene);
  }

  setPlanarReflections(on: boolean, w: number, h: number) {
    if (on) {
      if (!this.reflRT) this.reflRT = new THREE.WebGLRenderTarget(Math.max(2, w >> 1), Math.max(2, h >> 1), { type: THREE.HalfFloatType });
      else this.reflRT.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
      this.material.uniforms.tRefl.value = this.reflRT.texture;
      this.material.uniforms.uHasRefl.value = 1;
    } else {
      this.reflRT?.dispose();
      this.reflRT = null;
      this.material.uniforms.uHasRefl.value = 0;
    }
  }

  /** Render the mirrored scene for planar reflections. Call before the main render. */
  renderReflection(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    if (!this.reflRT) return;
    const y = this.mesh.position.y;
    const rc = this.reflCam;
    rc.copy(cam);
    rc.position.set(cam.position.x, 2 * y - cam.position.y, cam.position.z);
    const target = new THREE.Vector3();
    cam.getWorldDirection(target);
    target.y = -target.y;
    rc.up.set(0, -1, 0);
    rc.lookAt(rc.position.clone().add(target));
    rc.up.set(0, 1, 0);
    rc.updateMatrixWorld();
    rc.projectionMatrix.copy(cam.projectionMatrix);
    rc.matrixWorldInverse.copy(rc.matrixWorld).invert();
    const tm = this.material.uniforms.uReflMatrix.value as THREE.Matrix4;
    tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    tm.multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);
    this.clip.set(new THREE.Vector3(0, 1, 0), -y + 0.05);
    const vis = this.mesh.visible;
    this.mesh.visible = false;
    const oldClip = renderer.clippingPlanes;
    renderer.clippingPlanes = [this.clip];
    const old = renderer.getRenderTarget();
    renderer.setRenderTarget(this.reflRT);
    renderer.clear();
    renderer.render(scene, rc);
    renderer.setRenderTarget(old);
    renderer.clippingPlanes = oldClip;
    this.mesh.visible = vis;
  }
}
