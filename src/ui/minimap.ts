/**
 * Map dock: a live minimap (terrain, water, paths, rides, shops, guests and the camera's view;
 * click or drag to move the camera), the map overlay switches, and the active overlay's legend.
 */
import * as THREE from 'three';
import type { Session } from '../game/session';
import { h } from './dom';
import { icon } from './icons';
import { OVERLAYS, OverlayMode } from '../render/overlay';
import { TILE } from '../sim/world';

const KEY = 'themesim.minimap';

export class MapDock {
  readonly el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private base: HTMLCanvasElement;
  private baseKey = '';
  private t = 0;
  private open = true;
  private legend: HTMLElement;
  private chips = new Map<string, HTMLButtonElement>();
  private dragging = false;
  /** the square of tiles the map shows: the owned land plus a margin */
  private win = { x0: 0, z0: 0, n: 128 };

  constructor(private s: Session) {
    try {
      this.open = localStorage.getItem(KEY) !== '0';
    } catch {
      /* ignore */
    }
    const S = s.sim.park.world.size;
    this.base = document.createElement('canvas');
    this.base.width = this.base.height = S;
    this.canvas = h('canvas', { cls: 'mm-canvas', 'data-tip': 'Park map. Click or drag to look somewhere else.' }) as HTMLCanvasElement;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = this.canvas.height = Math.round(150 * dpr);
    const toggle = h('button', { cls: 'mm-toggle', 'data-tip': 'Show or hide the map (N)', html: icon('map', 18) });
    toggle.addEventListener('click', () => this.setOpen(!this.open));
    const chips = h('div', { cls: 'mm-chips' });
    for (const o of OVERLAYS) {
      const b = h('button', { cls: 'mm-chip', html: icon(o.icon, 18), 'data-tip': `${o.name} overlay. ${o.tip}` }) as HTMLButtonElement;
      b.addEventListener('click', () => this.setOverlay(s.view.overlay.mode === o.id ? 'off' : o.id));
      this.chips.set(o.id, b);
      chips.append(b);
    }
    this.legend = h('div', { cls: 'mm-legend' });
    this.el = h('div', { cls: 'mapdock' }, h('div', { cls: 'mm-frame' }, this.canvas, toggle), chips, this.legend);
    const jump = (e: PointerEvent) => {
      const r = this.canvas.getBoundingClientRect();
      const fx = THREE.MathUtils.clamp((e.clientX - r.left) / r.width, 0, 1);
      const fz = THREE.MathUtils.clamp((e.clientY - r.top) / r.height, 0, 1);
      const cam = s.cam;
      cam.target.x = THREE.MathUtils.clamp(this.win.x0 + fx * this.win.n, 0, S) * TILE;
      cam.target.z = THREE.MathUtils.clamp(this.win.z0 + fz * this.win.n, 0, S) * TILE;
      cam.breakFollow();
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      jump(e);
    });
    this.canvas.addEventListener('pointermove', (e) => this.dragging && jump(e));
    this.canvas.addEventListener('pointerup', () => (this.dragging = false));
    this.setOpen(this.open);
    this.renderLegend();
  }

  /** told when the map opens or closes (to keep windows clear of it) */
  onToggle?: (open: boolean) => void;
  get isOpen() {
    return this.open;
  }

  setOpen(v: boolean) {
    this.open = v;
    this.onToggle?.(v);
    this.el.classList.toggle('closed', !v);
    try {
      localStorage.setItem(KEY, v ? '1' : '0');
    } catch {
      /* ignore */
    }
    this.t = 0;
  }
  toggle() {
    this.setOpen(!this.open);
  }

  setOverlay(m: OverlayMode) {
    this.s.view.overlay.setMode(m);
    for (const [id, b] of this.chips) b.classList.toggle('on', id === m);
    this.renderLegend();
    this.t = 0;
  }

  /** cycle through the overlays (O) */
  cycleOverlay() {
    const order: OverlayMode[] = ['off', ...OVERLAYS.map((o) => o.id)];
    const i = order.indexOf(this.s.view.overlay.mode);
    this.setOverlay(order[(i + 1) % order.length]);
  }

  private renderLegend() {
    const m = this.s.view.overlay.mode;
    const o = OVERLAYS.find((x) => x.id === m);
    this.legend.replaceChildren();
    this.legend.hidden = !o;
    if (!o) return;
    const bar = h('div', { cls: 'mm-ramp', style: `background:${o.ramp}` });
    this.legend.append(h('div', { cls: 'mm-lt' }, o.name), bar, h('div', { cls: 'mm-ll' }, h('span', { text: o.low }), h('span', { text: o.high })));
  }

  /** terrain, water, paths and buildings, redrawn only when the park changes */
  private drawBase() {
    const sim = this.s.sim;
    const p = sim.park;
    const w = p.world;
    const S = w.size;
    const key = `${w.terrainVersion}:${w.pathVersion}:${p.entities.size}:${w.own.reduce((a, b, i) => (b ? a + i : a), 0)}`;
    if (key === this.baseKey) return;
    this.baseKey = key;
    const g = this.base.getContext('2d')!;
    const img = g.createImageData(S, S);
    const d = img.data;
    let lo = Infinity;
    let hi = -Infinity;
    for (let z = 0; z < S; z++)
      for (let x = 0; x < S; x++) {
        const hgt = w.tileMaxH(x, z);
        lo = Math.min(lo, hgt);
        hi = Math.max(hi, hgt);
      }
    const span = Math.max(1, hi - lo);
    for (let z = 0; z < S; z++)
      for (let x = 0; x < S; x++) {
        const i = w.idx(x, z);
        let r = 0;
        let gg = 0;
        let b = 0;
        if (w.isWater(x, z)) [r, gg, b] = [58, 132, 196];
        else {
          const k = 0.78 + 0.32 * ((w.tileMaxH(x, z) - lo) / span);
          [r, gg, b] = [84 * k, 150 * k, 70 * k];
        }
        if (w.pathType[i]) [r, gg, b] = w.pathQueue[i] ? [214, 160, 102] : [222, 206, 176];
        const occ = w.occ[i];
        if (occ) {
          const e = p.entities.get(occ);
          if (e?.kind === 'ride') [r, gg, b] = [255, 96, 128];
          else if (e?.kind === 'shop') [r, gg, b] = [255, 182, 64];
          else if (e?.kind === 'scenery') [r, gg, b] = [150, 120, 210];
        }
        if (p.trackTiles.get(i)) [r, gg, b] = [255, 96, 128];
        if (!w.isOwned(x, z)) {
          r *= 0.42;
          gg *= 0.46;
          b *= 0.5;
        }
        d[i * 4] = r;
        d[i * 4 + 1] = gg;
        d[i * 4 + 2] = b;
        d[i * 4 + 3] = 255;
      }
    g.putImageData(img, 0, 0);
    // frame the owned land with a margin
    let x0 = S;
    let z0 = S;
    let x1 = 0;
    let z1 = 0;
    for (let z = 0; z < S; z++)
      for (let x = 0; x < S; x++)
        if (w.isOwned(x, z)) {
          x0 = Math.min(x0, x);
          z0 = Math.min(z0, z);
          x1 = Math.max(x1, x);
          z1 = Math.max(z1, z);
        }
    if (x1 < x0) this.win = { x0: 0, z0: 0, n: S };
    else {
      const n = Math.min(S, Math.max(x1 - x0, z1 - z0) + 1 + 16);
      const cx = (x0 + x1 + 1) / 2;
      const cz = (z0 + z1 + 1) / 2;
      this.win = { x0: THREE.MathUtils.clamp(cx - n / 2, 0, S - n), z0: THREE.MathUtils.clamp(cz - n / 2, 0, S - n), n };
    }
  }

  update(dt: number) {
    if (!this.open) return;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.3;
    const sim = this.s.sim;
    const S = sim.park.world.size;
    this.drawBase();
    const c = this.canvas;
    const g = c.getContext('2d')!;
    const { x0, z0, n: wn } = this.win;
    const k = c.width / wn;
    const mx = (wx: number) => (wx / TILE - x0) * k;
    const mz = (wz: number) => (wz / TILE - z0) * k;
    g.imageSmoothingEnabled = false;
    g.drawImage(this.base, x0, z0, wn, wn, 0, 0, c.width, c.height);
    // the active overlay, tinted over the map
    const ov = this.s.view.overlay;
    if (ov.mode !== 'off') {
      const tmp = document.createElement('canvas');
      tmp.width = tmp.height = S;
      const tg = tmp.getContext('2d')!;
      const img = tg.createImageData(S, S);
      img.data.set(ov.pixels);
      tg.putImageData(img, 0, 0);
      g.imageSmoothingEnabled = true;
      g.drawImage(tmp, x0, z0, wn, wn, 0, 0, c.width, c.height);
    }
    // guests and staff
    g.fillStyle = 'rgba(255,244,200,0.95)';
    const dot = Math.max(1.5, k * 0.45);
    let n = 0;
    for (const gu of sim.guests.list) {
      if (!gu.inPark) continue;
      if (++n > 2500) break;
      g.fillRect(mx(gu.x) - dot / 2, mz(gu.z) - dot / 2, dot, dot);
    }
    g.fillStyle = '#5ae0ff';
    for (const st of sim.staff.list) g.fillRect(mx(st.x) - dot, mz(st.z) - dot, dot * 2, dot * 2);
    // what the camera sees: where the screen corners meet the ground
    const cam = this.s.gfx.camera;
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.s.cam.target.y);
    const pts: THREE.Vector2[] = [];
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 0.95], [-1, 0.95]]) {
      ray.setFromCamera(new THREE.Vector2(sx, sy), cam);
      const hit = new THREE.Vector3();
      if (ray.ray.intersectPlane(plane, hit)) {
        // clamp far corners (looking at the horizon) to a sane distance
        const dx = hit.x - cam.position.x;
        const dz = hit.z - cam.position.z;
        const dd = Math.hypot(dx, dz);
        const max = 600;
        if (dd > max) hit.set(cam.position.x + (dx / dd) * max, 0, cam.position.z + (dz / dd) * max);
        pts.push(new THREE.Vector2(mx(hit.x), mz(hit.z)));
      }
    }
    if (pts.length >= 3) {
      g.beginPath();
      pts.forEach((pt, i) => (i ? g.lineTo(pt.x, pt.y) : g.moveTo(pt.x, pt.y)));
      g.closePath();
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fill();
      g.lineWidth = Math.max(1.5, k * 0.5);
      g.strokeStyle = 'rgba(255,255,255,0.9)';
      g.stroke();
    }
    const tgt = this.s.cam.target;
    g.fillStyle = '#ffd23a';
    g.beginPath();
    g.arc(mx(tgt.x), mz(tgt.z), Math.max(2.5, k * 0.6), 0, Math.PI * 2);
    g.fill();
  }
}
