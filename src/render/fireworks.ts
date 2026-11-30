/**
 * Fireworks: shells rise on sparkling trails and burst into peonies, rings, willows, crossettes,
 * glitter and salutes. HDR additive point sprites so bloom makes them glow; a point light flashes
 * the park with each burst. The show follows a choreography (opening, main show, finale) derived
 * from the show seed and the show clock, so it plays the same at any game speed.
 */
import * as THREE from 'three';
import type { FireworksShow } from '../sim/fireworks';
import { SHOW_LENGTH } from '../sim/fireworks';
import { Rng } from '../util/rng';

const MAX = 9000;
const G = -9.8;

type Kind = 0 | 1 | 2 | 3; // 0 spark, 1 rising shell, 2 crossette star (splits), 3 trail ember
type ShellType = 'peony' | 'ring' | 'willow' | 'crossette' | 'glitter' | 'salute' | 'twotone' | 'palm';

const PALETTE: [number, number, number][] = [
  [3.2, 0.45, 0.35], // red
  [0.5, 3.0, 0.7], // green
  [0.55, 0.95, 3.6], // blue
  [3.1, 2.0, 0.6], // gold
  [2.7, 2.7, 2.9], // silver
  [2.3, 0.6, 3.1], // purple
  [3.2, 0.9, 2.1], // pink
  [0.6, 2.7, 3.1], // cyan
];
const GOLD: [number, number, number] = [3.0, 1.7, 0.45];

interface Pending {
  at: number;
  fn: () => void;
}

export class FireworksView {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private base = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private life = new Float32Array(MAX);
  private maxLife = new Float32Array(MAX);
  private drag = new Float32Array(MAX);
  private grav = new Float32Array(MAX);
  private kind = new Uint8Array(MAX);
  private flags = new Uint8Array(MAX); // 1 trail, 2 glitter, 4 bursts into shell
  private shellType: ShellType[] = new Array(MAX);
  private shellCol = new Uint8Array(MAX);
  private n = 0;
  private geo = new THREE.BufferGeometry();
  private mat: THREE.ShaderMaterial;
  private light: THREE.PointLight | null = null;
  private lightLevel = 0;
  private scene: THREE.Object3D;
  /** show being played and how far along the choreography is */
  private showKey = -1;
  private nextLaunch = 0;
  private rng = new Rng(1);
  private clock = 0;
  private pending: Pending[] = [];
  private cam = new THREE.Vector3();
  /** sound hook: id, volume 0..1, delay seconds */
  onSound?: (id: string, vol: number, delay: number) => void;

  constructor(scene: THREE.Object3D) {
    this.scene = scene;
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: /* glsl */ `
        attribute vec3 color;
        attribute float size;
        attribute float alpha;
        uniform float uScale;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(size * uScale / max(1.0, -mv.z), 1.5, 96.0);
          vColor = color;
          vAlpha = alpha;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          if (r > 1.0) discard;
          float halo = pow(1.0 - r, 2.2);
          float core = smoothstep(0.38, 0.0, r);
          gl_FragColor = vec4(vColor * (halo + core * 1.6) * vAlpha, 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  get active(): boolean {
    return this.n > 0 || this.showKey >= 0;
  }

  // ------------------------------------------------------------------ particles
  private add(k: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, c: [number, number, number], size: number, life: number, drag: number, grav: number, flags = 0): number {
    if (this.n >= MAX) return -1;
    const i = this.n++;
    const i3 = i * 3;
    this.pos[i3] = x;
    this.pos[i3 + 1] = y;
    this.pos[i3 + 2] = z;
    this.vel[i3] = vx;
    this.vel[i3 + 1] = vy;
    this.vel[i3 + 2] = vz;
    this.base[i3] = c[0];
    this.base[i3 + 1] = c[1];
    this.base[i3 + 2] = c[2];
    this.size[i] = size;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.drag[i] = drag;
    this.grav[i] = grav;
    this.kind[i] = k;
    this.flags[i] = flags;
    return i;
  }

  private remove(i: number) {
    const last = --this.n;
    if (i === last) return;
    const i3 = i * 3;
    const l3 = last * 3;
    for (let k = 0; k < 3; k++) {
      this.pos[i3 + k] = this.pos[l3 + k];
      this.vel[i3 + k] = this.vel[l3 + k];
      this.base[i3 + k] = this.base[l3 + k];
    }
    this.size[i] = this.size[last];
    this.life[i] = this.life[last];
    this.maxLife[i] = this.maxLife[last];
    this.drag[i] = this.drag[last];
    this.grav[i] = this.grav[last];
    this.kind[i] = this.kind[last];
    this.flags[i] = this.flags[last];
    this.shellType[i] = this.shellType[last];
    this.shellCol[i] = this.shellCol[last];
  }

  // ------------------------------------------------------------------ shells
  private launch(show: FireworksShow, type: ShellType, spread: number, height: number) {
    const r = this.rng;
    const a = r.next() * Math.PI * 2;
    const off = r.next() * spread;
    const x = show.x + Math.cos(a) * off;
    const z = show.z + Math.sin(a) * off;
    const vy = Math.sqrt(2 * 9.8 * height) * (0.95 + r.next() * 0.08);
    const i = this.add(1, x, show.y + 1, z, (r.next() - 0.5) * 3, vy, (r.next() - 0.5) * 3, [2.6, 1.8, 0.9], 0.8, 8, 0.02, 1, 1);
    if (i < 0) return;
    this.shellType[i] = type;
    this.shellCol[i] = r.int(0, PALETTE.length);
    this.sound('fw_launch', x, show.y, z);
  }

  private burst(i: number) {
    const r = this.rng;
    const i3 = i * 3;
    const x = this.pos[i3];
    const y = this.pos[i3 + 1];
    const z = this.pos[i3 + 2];
    const type = this.shellType[i] ?? 'peony';
    const c = PALETTE[this.shellCol[i] % PALETTE.length];
    const c2 = PALETTE[(this.shellCol[i] + 3) % PALETTE.length];
    const sphere = (n: number, speed: number, color: [number, number, number], life: number, size: number, drag: number, grav: number, flags = 0, kind: Kind = 0) => {
      for (let k = 0; k < n; k++) {
        // even distribution on a sphere (golden spiral) with jitter
        const t = (k + 0.5) / n;
        const phi = Math.acos(1 - 2 * t);
        const th = k * 2.39996 + r.next() * 0.3;
        const s = speed * (0.88 + r.next() * 0.2);
        const vx = Math.sin(phi) * Math.cos(th) * s;
        const vy = Math.cos(phi) * s;
        const vz = Math.sin(phi) * Math.sin(th) * s;
        this.add(kind, x, y, z, vx, vy, vz, color, size, life * (0.85 + r.next() * 0.3), drag, grav, flags);
      }
    };
    let flash = 1;
    let boom = 'fw_boom';
    switch (type) {
      case 'peony':
        sphere(190, 17, c, 2.0, 0.85, 1.4, 0.35, 1);
        break;
      case 'twotone':
        sphere(140, 18, c, 2.0, 0.85, 1.4, 0.35);
        sphere(90, 10, c2, 1.7, 0.75, 1.4, 0.35);
        break;
      case 'ring': {
        // ring in a random tilted plane
        const ax = new THREE.Vector3(r.next() - 0.5, 1.5, r.next() - 0.5).normalize();
        const u = new THREE.Vector3(1, 0, 0).cross(ax).normalize();
        const v = ax.clone().cross(u);
        for (let k = 0; k < 90; k++) {
          const a = (k / 90) * Math.PI * 2;
          const s = 16;
          this.add(0, x, y, z, (u.x * Math.cos(a) + v.x * Math.sin(a)) * s, (u.y * Math.cos(a) + v.y * Math.sin(a)) * s, (u.z * Math.cos(a) + v.z * Math.sin(a)) * s, c, 0.9, 1.9, 1.3, 0.3, 1);
        }
        sphere(40, 5, c2, 1.3, 0.7, 1.2, 0.4);
        break;
      }
      case 'willow':
        sphere(160, 13, GOLD, 3.8, 0.7, 0.9, 0.9, 1);
        flash = 0.8;
        break;
      case 'palm':
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * Math.PI * 2;
          for (let m = 0; m < 9; m++) {
            const s = 14 + m * 0.6;
            this.add(0, x, y, z, Math.cos(a) * s * 0.8, 6 + m * 0.4, Math.sin(a) * s * 0.8, GOLD, 0.9, 2.8, 0.9, 0.8, 1);
          }
        }
        break;
      case 'crossette':
        sphere(18, 15, c, 0.9, 1.0, 0.8, 0.5, 5, 2);
        break;
      case 'glitter':
        sphere(200, 15, [2.8, 2.6, 2.2], 2.5, 0.7, 1.6, 0.5, 2);
        break;
      case 'salute':
        sphere(50, 22, [3, 3, 3], 0.4, 1.0, 3, 0.2);
        flash = 1.8;
        boom = 'fw_salute';
        break;
    }
    // bright core flash
    this.add(0, x, y, z, 0, 0, 0, [c[0] * 1.5 + 2, c[1] * 1.5 + 2, c[2] * 1.5 + 2], 5 * flash, 0.12, 0, 0);
    this.flashLight(x, y, z, type === 'willow' || type === 'palm' ? GOLD : type === 'salute' ? [3, 3, 3] : c, flash);
    this.sound(boom, x, y, z);
  }

  private flashLight(x: number, y: number, z: number, c: [number, number, number], strength: number) {
    if (!this.light) {
      // added on the first burst only, so normal play never pays for an extra light
      this.light = new THREE.PointLight(0xffffff, 0, 260, 1.4);
      this.light.castShadow = false;
      this.scene.add(this.light);
    }
    this.light.position.set(x, y, z);
    const m = Math.max(c[0], c[1], c[2]);
    this.light.color.setRGB(c[0] / m, c[1] / m, c[2] / m);
    this.lightLevel = Math.min(2.2, this.lightLevel + strength);
  }

  // ------------------------------------------------------------------ choreography
  private choreograph(show: FireworksShow, t: number) {
    const r = this.rng;
    const pick = (): ShellType => {
      const u = r.next();
      return u < 0.26 ? 'peony' : u < 0.4 ? 'twotone' : u < 0.52 ? 'ring' : u < 0.66 ? 'willow' : u < 0.76 ? 'palm' : u < 0.86 ? 'crossette' : u < 0.95 ? 'glitter' : 'salute';
    };
    let guard = 0;
    while (t >= this.nextLaunch && guard++ < 12) {
      const at = this.nextLaunch;
      if (at < 5) {
        // opening: a single tall shell every ~1.6 s
        this.launch(show, 'peony', 6, 56 + r.next() * 10);
        this.nextLaunch += 1.6;
      } else if (at < SHOW_LENGTH - 10) {
        // main show: varied shells, sometimes a matched pair
        const type = pick();
        const pair = r.next() < 0.25;
        const h = 38 + r.next() * 26;
        this.launch(show, type, 14, h);
        if (pair) this.launch(show, type, 14, h);
        this.nextLaunch += 0.55 + r.next() * 0.75;
      } else if (at < SHOW_LENGTH - 7.5) {
        // breath before the finale
        this.nextLaunch = SHOW_LENGTH - 7.5;
      } else if (at < SHOW_LENGTH - 0.8) {
        // finale: rapid fire, building to salutes
        this.launch(show, r.next() < 0.3 ? 'salute' : pick(), 22, 36 + r.next() * 28);
        this.nextLaunch += 0.12 + r.next() * 0.12;
      } else {
        this.nextLaunch = Infinity;
      }
    }
  }

  // ------------------------------------------------------------------ per frame
  /**
   * @param show running show (null when none)
   * @param simT current game time (drives the choreography)
   * @param dt real frame time scaled by game speed
   */
  update(dt: number, show: FireworksShow | null, simT: number, camera: THREE.PerspectiveCamera, viewportH: number) {
    this.clock += dt;
    this.cam.copy(camera.position);
    if (show) {
      if (this.showKey !== show.start) {
        this.showKey = show.start;
        this.rng = new Rng(show.seed);
        this.nextLaunch = 0;
      }
      this.choreograph(show, simT - show.start);
    } else this.showKey = -1;
    for (let k = this.pending.length - 1; k >= 0; k--) if (this.pending[k].at <= this.clock) this.pending.splice(k, 1)[0].fn();
    if (!this.n) {
      this.geo.setDrawRange(0, 0);
      if (this.light) this.light.intensity = 0;
      return;
    }
    dt = Math.min(dt, 0.1);
    const r = this.rng;
    for (let i = this.n - 1; i >= 0; i--) {
      const i3 = i * 3;
      this.life[i] -= dt;
      const k = this.kind[i];
      if (this.life[i] <= 0) {
        if (k === 2) {
          // crossette: split into four
          const x = this.pos[i3];
          const y = this.pos[i3 + 1];
          const z = this.pos[i3 + 2];
          const a0 = r.next() * Math.PI;
          const c: [number, number, number] = [this.base[i3], this.base[i3 + 1], this.base[i3 + 2]];
          for (let m = 0; m < 4; m++) {
            const a = a0 + (m * Math.PI) / 2;
            this.add(0, x, y, z, this.vel[i3] * 0.3 + Math.cos(a) * 9, this.vel[i3 + 1] * 0.3 + (r.next() - 0.3) * 4, this.vel[i3 + 2] * 0.3 + Math.sin(a) * 9, c, 0.75, 1.2, 1.3, 0.4, 1);
          }
        }
        this.remove(i);
        continue;
      }
      // shell reaches apex → burst
      if (k === 1 && this.vel[i3 + 1] < 3) {
        this.burst(i);
        this.remove(i);
        continue;
      }
      const d = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i3] *= d;
      this.vel[i3 + 1] = this.vel[i3 + 1] * d + G * this.grav[i] * dt;
      this.vel[i3 + 2] *= d;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      // trails: shells and willow stars shed short-lived embers
      if (this.flags[i] & 1 && this.n < MAX - 400 && r.next() < (k === 1 ? 0.9 : 0.22)) {
        const e = k === 1 ? 0.9 : 0.6;
        this.add(3, this.pos[i3], this.pos[i3 + 1], this.pos[i3 + 2], (r.next() - 0.5) * 1.2, (r.next() - 0.5) * 1.2 - 1, (r.next() - 0.5) * 1.2, [this.base[i3] * e, this.base[i3 + 1] * e, this.base[i3 + 2] * e], k === 1 ? 0.5 : 0.42, k === 1 ? 0.55 : 0.8, 2, 0.5);
      }
    }
    // colors and fades
    for (let i = 0; i < this.n; i++) {
      const i3 = i * 3;
      const f = this.life[i] / this.maxLife[i];
      let a = this.kind[i] === 1 ? 1 : Math.min(1, f * 2.2) * (0.35 + 0.65 * f);
      if (this.flags[i] & 2) a *= 0.35 + 0.65 * (Math.sin((this.clock + i * 0.37) * 31) > 0.2 ? 1 : 0.15); // glitter
      // stars cool from white-hot to their color
      const hot = Math.max(0, f - 0.82) * 5.5;
      this.col[i3] = this.base[i3] + hot * 1.5;
      this.col[i3 + 1] = this.base[i3 + 1] + hot * 1.5;
      this.col[i3 + 2] = this.base[i3 + 2] + hot * 1.5;
      this.alpha[i] = a;
    }
    this.geo.setDrawRange(0, this.n);
    for (const name of ['position', 'color', 'size', 'alpha']) {
      const at = this.geo.getAttribute(name) as THREE.BufferAttribute;
      at.clearUpdateRanges();
      at.addUpdateRange(0, this.n * at.itemSize);
      at.needsUpdate = true;
    }
    this.mat.uniforms.uScale.value = viewportH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    if (this.light) {
      this.lightLevel *= Math.exp(-dt * 7);
      this.light.intensity = this.lightLevel * 2600;
    }
  }

  /** run a callback after a delay */
  later(delay: number, fn: () => void) {
    this.pending.push({ at: this.clock + delay, fn });
  }

  /** play a sound as heard from the camera: quieter far away and delayed by the speed of sound */
  private sound(id: string, x: number, y: number, z: number) {
    const d = Math.hypot(x - this.cam.x, y - this.cam.y, z - this.cam.z);
    const vol = Math.max(0.12, Math.min(1, 1.25 - d / 450));
    this.later(d / 343, () => this.onSound?.(id, vol, 0));
  }

  dispose() {
    this.scene.remove(this.points);
    this.geo.dispose();
    this.mat.dispose();
    if (this.light) this.scene.remove(this.light);
  }
}
