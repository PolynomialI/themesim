/**
 * Cloud shadows. An invisible layer high above the park, seen only by the sun's shadow
 * camera, lets drifting noise "clouds" block the sunlight. Its depth material dithers the
 * cloud density so the shadow filter blurs it into soft-edged patches; everything under it
 * (land, paths, rides, guests) darkens as a cloud passes, for the cost of one extra shadow draw.
 */
import * as THREE from 'three';
import { MacroNoise } from './assets';

const LAYER = 5;

export class CloudShadows {
  readonly mesh: THREE.Mesh;
  private offset = new THREE.Vector2(0, 0);
  private u = {
    uCover: { value: 0 },
    uOffset: { value: new THREE.Vector2() },
    tNoise: { value: null as THREE.Texture | null },
  };

  constructor(parent: THREE.Object3D, sun: THREE.DirectionalLight) {
    const geo = new THREE.PlaneGeometry(2400, 2400);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'cloud-shadows';
    // only the shadow camera renders this layer; the player's camera never draws it
    this.mesh.layers.set(LAYER);
    sun.shadow.camera.layers.enable(LAYER);
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    this.u.tNoise.value = MacroNoise;
    depth.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;\nuniform float uCover;\nuniform vec2 uOffset;\nuniform sampler2D tNoise;')
        .replace(
          'void main() {',
          /* glsl */ `void main() {
  // two octaves of drifting noise make the cloud field (about 900 m across per tile)
  float n = texture2D(tNoise, (vWXZ + uOffset) / 900.0).r * 0.72 + texture2D(tNoise, (vWXZ * 1.9 - uOffset * 1.4) / 900.0).g * 0.28;
  float dens = smoothstep(1.0 - uCover, 1.0 - uCover + 0.2, n);
  // dither: at most ~64% of shadow texels block, so the filter averages to a soft half-shadow
  float h = fract(sin(dot(floor(vWXZ * 6.0), vec2(12.9898, 78.233))) * 43758.5453);
  if (h > dens * 0.64) discard;`,
        );
    };
    this.mesh.customDepthMaterial = depth;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /**
   * @param cloud 0..1 cloud cover, @param overcast 0..1 (a full overcast is uniform: no patches),
   * @param wind 0..1
   */
  update(dt: number, focus: THREE.Vector3, sunDir: THREE.Vector3, cloud: number, overcast: number, wind: number) {
    const cover = THREE.MathUtils.clamp((cloud - 0.12) / 0.55, 0, 1) * (1 - overcast);
    const on = cover > 0.03 && sunDir.y > 0.1;
    this.mesh.visible = on;
    if (!on) return;
    this.u.uCover.value = 0.12 + cover * 0.45;
    const speed = 3 + wind * 10;
    this.offset.x -= 0.8 * speed * dt;
    this.offset.y -= 0.6 * speed * dt;
    this.u.uOffset.value.copy(this.offset);
    // centre the layer on where the sun's rays through the park cross it, and keep it
    // between the sun's shadow camera and the ground
    const H = Math.min(160, 560 * sunDir.y);
    const k = H / Math.max(0.1, sunDir.y);
    this.mesh.position.set(focus.x + sunDir.x * k, focus.y + H, focus.z + sunDir.z * k);
  }
}
