/**
 * Thought bubbles: when a nearby guest has a new thought it pops up over their head for a few
 * seconds as a small bubble with an icon (green ring for good, red for bad). One instanced,
 * camera-facing quad per bubble, drawn from an icon atlas built from the game's SVG icons.
 */
import * as THREE from 'three';
import { icon } from '../ui/icons';
import type { Guest } from '../sim/guests';

/** thought kind -> [icon, mood (+1 good, 0 neutral, -1 bad)] */
const KIND: Record<string, [string, number]> = {
  ride_fun: ['smile', 1], ride_great: ['heart', 1], ride_boring: ['meh', -1], ride_scary: ['frown', -1], ride_sick: ['frown', -1],
  ride_expensive: ['coin', -1], ride_queue: ['queue', -1], ride_broken: ['wrench', -1], hungry: ['burger', 0], thirsty: ['drink', 0],
  toilet: ['toilet', 0], tired: ['moon', 0], sick: ['frown', -1], lost: ['search', -1], litter: ['bin', -1], vomit: ['frown', -1],
  crowded: ['people', -1], rain: ['rain', -1], beautiful: ['flower', 1], expensive_item: ['coin', -1], great_value: ['heart', 1],
  cant_find: ['search', -1], no_money: ['coin', -1], park_expensive: ['ticket', -1], park_great: ['heart', 1], want_go_home: ['home', 0],
  yum: ['smile', 1], refreshing: ['drink', 1], entertainer: ['mask', 1], night: ['moon', 0], vandal: ['frown', -1], clean: ['broom', 1],
  ride_storm: ['storm', -1], fireworks: ['sparkle', 1], ride_splash: ['drink', 1], ride_cold: ['snow', -1],
};

const CELLS = 8;
const CELL = 64;
const MAX = 48;
/** seconds of game time a bubble stays up */
const LIFE = 4;

export class ThoughtBubbles {
  readonly mesh: THREE.Mesh;
  private geo: THREE.InstancedBufferGeometry;
  private pos = new Float32Array(MAX * 3);
  private cell = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private cellOf = new Map<string, number>();
  private ready = false;

  constructor(parent: THREE.Object3D) {
    const base = new THREE.PlaneGeometry(1, 1);
    base.translate(0, 0.5, 0);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute('position', base.getAttribute('position'));
    this.geo.setAttribute('uv', base.getAttribute('uv'));
    this.geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('iCell', new THREE.InstancedBufferAttribute(this.cell, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('iAlpha', new THREE.InstancedBufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.instanceCount = 0;
    const tex = new THREE.CanvasTexture(this.buildAtlas());
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.ShaderMaterial({
      uniforms: { tAtlas: { value: tex }, uSize: { value: 0.95 } },
      vertexShader: /* glsl */ `
        attribute vec3 iPos; attribute float iCell; attribute float iAlpha;
        uniform float uSize;
        varying vec2 vUv; varying float vA;
        void main() {
          vec4 mv = viewMatrix * vec4(iPos, 1.0);
          float pop = smoothstep(0.0, 0.35, iAlpha) * (1.0 + 0.25 * sin(iAlpha * 3.14159));
          mv.xy += (position.xy - vec2(0.0, 0.0)) * uSize * pop;
          gl_Position = projectionMatrix * mv;
          float col = mod(iCell, ${CELLS}.0);
          float row = floor(iCell / ${CELLS}.0);
          vUv = (vec2(col, ${CELLS - 1}.0 - row) + uv) / ${CELLS}.0;
          vA = min(1.0, iAlpha * 3.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tAtlas;
        varying vec2 vUv; varying float vA;
        void main() {
          vec4 c = texture2D(tAtlas, vUv);
          if (c.a < 0.03) discard;
          gl_FragColor = vec4(c.rgb * 0.82, c.a * vA);
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.name = 'thoughts';
    parent.add(this.mesh);
  }

  /** draw every bubble variant into one atlas (icons arrive asynchronously as SVG images) */
  private buildAtlas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = CELLS * CELL;
    const g = c.getContext('2d')!;
    const combos = [...new Set(Object.values(KIND).map(([ic, m]) => `${ic}|${m}`))];
    let loaded = 0;
    combos.forEach((key, i) => {
      this.cellOf.set(key, i);
      const [ic, m] = key.split('|');
      const x = (i % CELLS) * CELL;
      const y = Math.floor(i / CELLS) * CELL;
      // bubble with a little tail
      g.fillStyle = '#ffffff';
      g.strokeStyle = Number(m) > 0 ? '#3cc46a' : Number(m) < 0 ? '#ff5a5a' : '#3aa8ff';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(x + 32, y + 28, 24, 0, Math.PI * 2);
      g.moveTo(x + 24, y + 48);
      g.lineTo(x + 30, y + 61);
      g.lineTo(x + 38, y + 47);
      g.fill();
      g.beginPath();
      g.arc(x + 32, y + 28, 24, Math.PI * 0.62, Math.PI * 2.38);
      g.stroke();
      const img = new Image();
      const svg = icon(ic, 30).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replace(/currentColor/g, '#3a4560');
      img.onload = () => {
        g.drawImage(img, x + 17, y + 13, 30, 30);
        if (++loaded === combos.length) {
          this.ready = true;
          ((this.mesh?.material as THREE.ShaderMaterial)?.uniforms.tAtlas.value as THREE.Texture).needsUpdate = true;
        }
      };
      img.onerror = () => {
        if (++loaded === combos.length) this.ready = true;
      };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
    return c;
  }

  update(guests: Guest[], cam: THREE.Camera, now: number, show: boolean) {
    if (!show || !this.ready) {
      this.geo.instanceCount = 0;
      return;
    }
    const cp = cam.position;
    const fwd = cam.getWorldDirection(_f);
    let n = 0;
    for (const g of guests) {
      if (n >= MAX) break;
      if (!g.inPark || g.state === 'riding') continue;
      const th = g.thoughts[0];
      if (!th) continue;
      const age = now - th.t;
      if (age < 0 || age > LIFE) continue;
      const dx = g.x - cp.x;
      const dy = g.y - cp.y;
      const dz = g.z - cp.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 70 * 70 || dx * fwd.x + dy * fwd.y + dz * fwd.z < 0) continue;
      const kd = KIND[th.k];
      if (!kd) continue;
      const cell = this.cellOf.get(`${kd[0]}|${kd[1]}`);
      if (cell === undefined) continue;
      this.pos[n * 3] = g.x;
      this.pos[n * 3 + 1] = g.y + 2.05 * g.height + Math.sin(now * 2 + g.id) * 0.05;
      this.pos[n * 3 + 2] = g.z;
      this.cell[n] = cell;
      // rises 0..1 in the first quarter second, falls away over the last second
      this.alpha[n] = Math.min(age / 0.35, 1) * Math.min(1, (LIFE - age) / 1);
      n++;
    }
    this.geo.instanceCount = n;
    for (const a of ['iPos', 'iCell', 'iAlpha']) (this.geo.getAttribute(a) as THREE.BufferAttribute).needsUpdate = true;
  }
}

const _f = new THREE.Vector3();
