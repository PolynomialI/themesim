/**
 * In-game session: owns sim + view + camera + tools + UI, runs the loop and routes input.
 */
import { uiZoom, setUiZoom } from '../ui/dom';
import { PhotoMode } from '../ui/photomode';
import * as THREE from 'three';
import { GameSim } from '../sim/game';
import { ParkView } from '../render/parkview';
import { Graphics } from '../render/graphics';
import { CameraController, FollowTarget } from '../render/camera';
import { TILE } from '../sim/world';
import { Tool, Hit, InspectTool } from './tools';
import { GameUI } from '../ui/gameui';
import { audio, AudioEngine } from '../audio/audio';
import { saveGame, saveCloseSnapshot, clearCloseSnapshot } from './saves';
import { CAR_SPACING, frameAt } from '../sim/coaster';
import { clamp } from '../util/math';

export const SIM_DT = 0.05;

export class Session {
  sim: GameSim;
  view: ParkView;
  cam: CameraController;
  ui: GameUI;
  audio: AudioEngine = audio;
  tool: Tool;
  defaultTool: Tool;
  lastHit: Hit | null = null;
  lastRot = 0;
  speed = 1;
  paused = false;
  private acc = 0;
  private down = false;
  /** photo mode */
  photo: PhotoMode;
  private photoDrag: { x: number; y: number } | null = null;
  /** time (ms) of the player's last canvas/keyboard input */
  private lastInput = 0;
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private lastMonth = -1;
  /** real seconds since the last autosave */
  private saveT = 0;
  private saving = false;
  /** savedAt of the last close-time snapshot */
  private snapAt = 0;
  private onHidden = () => {
    if (document.visibilityState === 'hidden') this.closeSave();
  };
  private onPageHide = () => this.closeSave();
  slot = 'autosave';
  private touch = new Map<number, { x: number; y: number }>();
  private touchPan: { x: number; y: number; moved: boolean; e: PointerEvent } | null = null;
  private pinch: { d: number; a: number; cx: number; cy: number } | null = null;
  disposed = false;
  private moneyT = 0;
  onExit?: () => void;

  constructor(public gfx: Graphics, sim: GameSim, public canvas: HTMLCanvasElement, public uiRoot: HTMLElement) {
    this.sim = sim;
    this.view = new ParkView(sim, gfx);
    this.view.applyQuality(gfx.q);
    this.cam = new CameraController(gfx.camera, canvas);
    const w = sim.park.world;
    this.cam.groundAt = (x, z) => (w.inBounds(Math.floor(x / TILE), Math.floor(z / TILE)) ? w.heightAt(x, z) : (this.view as any).hAt?.(x / TILE, z / TILE) ?? w.heightAt(x, z));
    this.cam.bounds = { minX: -40, minZ: -40, maxX: w.size * TILE + 40, maxZ: w.size * TILE + 40 };
    const ent = w.parkEntrance;
    this.cam.target.set((ent.x + 0.5) * TILE, w.heightAt((ent.x + 0.5) * TILE, (ent.z - 6) * TILE), (ent.z - 4) * TILE);
    this.cam.dist = 105;
    this.cam.pitch = 0.82;
    this.cam.yaw = 0.2;
    this.cam.snap();
    this.defaultTool = this.tool = new InspectTool(this);
    this.ui = new GameUI(this, uiRoot);
    this.photo = new PhotoMode(this, uiRoot);
    this.lastMonth = sim.park.clock.monthIndex;
    this.bindInput();
    // keep the park saved: now, every 30 seconds, monthly, and whenever the page is hidden or closed
    document.addEventListener('visibilitychange', this.onHidden);
    window.addEventListener('pagehide', this.onPageHide);
    void this.autosave();
    sim.park.events.on('sound', (s) => this.audio.play(s.id, s.vol ?? 1));
    // test helper: world tile -> screen position
    (window as any).__tileToScreen = (tx: number, tz: number) => {
      const v = new THREE.Vector3((tx + 0.5) * TILE, w.heightAt((tx + 0.5) * TILE, (tz + 0.5) * TILE), (tz + 0.5) * TILE).project(this.gfx.camera);
      const r = this.canvas.getBoundingClientRect();
      return { x: ((v.x + 1) / 2) * r.width + r.left, y: ((1 - v.y) / 2) * r.height + r.top };
    };
    sim.park.events.on('money', (m) => this.moneyPopup(m.amount, m.x, m.y, m.z));
  }

  // ------------------------------------------------------------------ tools
  /**
   * True while the player is in the middle of something (dragging, building, panning),
   * so story dialogs and level-up screens wait instead of interrupting.
   */
  busy(): boolean {
    if (this.down || this.touch.size > 0) return true;
    const idle = performance.now() - this.lastInput;
    return idle < (this.tool !== this.defaultTool ? 5000 : 900);
  }

  /** Frame the sky above the fireworks launch site */
  watchFireworks() {
    const f = this.sim.fireworks.show;
    if (!f) return;
    this.exitFollow();
    this.cam.jumpTo(f.x, f.z, 175);
    this.cam.pitch = 0.13;
  }

  setTool(t: Tool | null) {
    this.tool.deactivate();
    this.tool = t ?? this.defaultTool;
    this.tool.activate();
    if (this.lastHit) this.tool.hover(this.lastHit);
    this.ui.toolChanged();
  }

  // ------------------------------------------------------------------ picking
  /** ray-march the terrain heightfield */
  pick(clientX: number, clientY: number): Hit | null {
    const r = this.canvas.getBoundingClientRect();
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.gfx.camera);
    const o = this.ray.ray.origin;
    const d = this.ray.ray.direction;
    const w = this.sim.park.world;
    let t = 0;
    let prev = -1;
    const step = 1.0;
    const groundAt = (x: number, z: number) => {
      const tx = Math.floor(x / TILE);
      const tz = Math.floor(z / TILE);
      let h = w.heightAt(x, z);
      if (w.inBounds(tx, tz)) {
        const i = w.idx(tx, tz);
        if (w.pathType[i] && w.isElevated(tx, tz)) h = Math.max(h, w.pathHeightLocal(tx, tz, x / TILE - tx, z / TILE - tz));
        h = Math.max(h, w.waterLevel);
      }
      return h;
    };
    for (let i = 0; i < 4000; i++) {
      const x = o.x + d.x * t;
      const y = o.y + d.y * t;
      const z = o.z + d.z * t;
      const g = groundAt(x, z);
      if (y <= g) {
        // refine
        let a = prev < 0 ? 0 : prev;
        let b = t;
        for (let k = 0; k < 10; k++) {
          const m = (a + b) / 2;
          if (o.y + d.y * m <= groundAt(o.x + d.x * m, o.z + d.z * m)) b = m;
          else a = m;
        }
        const hx = o.x + d.x * b;
        const hz = o.z + d.z * b;
        const tx = Math.floor(hx / TILE);
        const tz = Math.floor(hz / TILE);
        const lx = hx / TILE - tx;
        const lz = hz / TILE - tz;
        const dists = [1 - lx, 1 - lz, lx, lz];
        let edge = 0;
        for (let k = 1; k < 4; k++) if (dists[k] < dists[edge]) edge = k;
        return { wx: hx, wy: o.y + d.y * b, wz: hz, tx, tz, edge, inMap: w.inBounds(tx, tz) };
      }
      prev = t;
      t += step * (1 + t / 200);
      if (t > 3000) break;
    }
    return null;
  }

  pickEntity(clientX: number, clientY: number): number | undefined {
    const r = this.canvas.getBoundingClientRect();
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.gfx.camera);
    const hits = this.ray.intersectObjects(this.view.pickables(), true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && o.userData.entityId === undefined) o = o.parent;
      if (o) return o.userData.entityId;
    }
    return undefined;
  }

  pickPerson(clientX: number, clientY: number): { kind: 'guest' | 'staff'; id: number } | null {
    const r = this.canvas.getBoundingClientRect();
    const cam = this.gfx.camera;
    const v = new THREE.Vector3();
    let best: { kind: 'guest' | 'staff'; id: number } | null = null;
    let bd = 22 * 22;
    const test = (x: number, y: number, z: number, kind: 'guest' | 'staff', id: number) => {
      v.set(x, y + 0.9, z).project(cam);
      if (v.z > 1) return;
      const sx = ((v.x + 1) / 2) * r.width + r.left;
      const sy = ((1 - v.y) / 2) * r.height + r.top;
      const d = (sx - clientX) ** 2 + (sy - clientY) ** 2;
      if (d < bd) {
        bd = d;
        best = { kind, id };
      }
    };
    for (const g of this.sim.guests.list) if (g.state !== 'riding' && g.state !== 'gone') test(g.x, g.y, g.z, 'guest', g.id);
    for (const s of this.sim.staff.list) test(s.x, s.y, s.z, 'staff', s.id);
    return best;
  }

  // ------------------------------------------------------------------ cameras
  followGuest(id: number) {
    const g0 = this.sim.guests.map.get(id);
    if (!g0) return;
    this.view.people.selectedId = id;
    this.cam.follow = {
      get: (out) => {
        const g = this.sim.guests.map.get(id);
        if (!g || g.state === 'gone') return false;
        out.set(g.x, g.y + 1, g.z);
        return true;
      },
    };
    this.cam.dist = Math.min(this.cam.dist, 30);
  }

  followStaff(id: number) {
    this.view.people.selectedId = id + 100000;
    this.cam.follow = {
      get: (out) => {
        const s = this.sim.staff.list.find((x) => x.id === id);
        if (!s) return false;
        out.set(s.x, s.y + 1, s.z);
        return true;
      },
    };
    this.cam.dist = Math.min(this.cam.dist, 30);
  }

  /** First-person ride-along on a coaster (train 0, front car) */
  rideAlong(rideId: number): boolean {
    const rt = this.sim.rides.rt.get(rideId);
    if (!rt?.path || !rt.trains?.length) return false;
    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const up = new THREE.Vector3();
    const side = new THREE.Vector3();
    const m = new THREE.Matrix4();
    const ft: FollowTarget = {
      firstPerson: true,
      get: (out, q) => {
        const r2 = this.sim.rides.rt.get(rideId);
        if (!r2?.path || !r2.trains?.length) return false;
        const tr = r2.trains[0];
        frameAt(r2.path, tr.s - 0.6 - CAR_SPACING * 0, pos, tan, up);
        side.crossVectors(tan, up).normalize();
        const realUp = new THREE.Vector3().crossVectors(side, tan).normalize();
        out.copy(pos).addScaledVector(realUp, 1.55);
        // camera looks along -Z: basis (side, up, -tan)
        m.makeBasis(side, realUp, tan.clone().negate());
        q?.setFromRotationMatrix(m);
        return true;
      },
    };
    this.cam.fpYaw = 0;
    this.cam.fpPitch = -0.08;
    this.cam.follow = ft;
    this.ui.showRideCamBanner(true);
    return true;
  }

  /** First-person ride-along on a flat ride using its first seat */
  rideAlongFlat(rideId: number): boolean {
    const v = (this.view as any).visuals.get(rideId);
    const seat: THREE.Object3D | undefined = v?.inst?.seats?.[0];
    if (!seat) return false;
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    this.cam.fpYaw = Math.PI;
    this.cam.fpPitch = -0.1;
    this.cam.follow = {
      firstPerson: true,
      get: (out, oq) => {
        if (!(this.view as any).visuals.get(rideId)) return false;
        seat.updateWorldMatrix(true, false);
        seat.matrixWorld.decompose(p, q, s);
        out.copy(p).add(new THREE.Vector3(0, 0.75, 0).applyQuaternion(q));
        oq?.copy(q);
        return true;
      },
    };
    this.ui.showRideCamBanner(true);
    return true;
  }

  exitFollow() {
    this.cam.follow = null;
    this.view.people.selectedId = -1;
    this.ui.showRideCamBanner(false);
  }

  // ------------------------------------------------------------------ input
  private bindInput() {
    const c = this.canvas;
    const mark = () => (this.lastInput = performance.now());
    c.addEventListener('pointerdown', mark);
    c.addEventListener('wheel', mark, { passive: true });
    window.addEventListener('keydown', mark);
    c.addEventListener('pointerdown', (e) => {
      audio.start();
      if (e.pointerType === 'touch') {
        this.touch.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.touch.size === 2) {
          this.down = false;
          this.touchPan = null;
          this.startPinch();
          return;
        }
        if (this.tool === this.defaultTool) {
          // one finger in inspect mode: drag pans, tap selects
          this.touchPan = { x: e.clientX, y: e.clientY, moved: false, e };
          return;
        }
      }
      if (e.button !== 0) return;
      if (this.photo.active) {
        // photo mode: left-drag orbits the camera instead of using a tool
        this.photoDrag = { x: e.clientX, y: e.clientY };
        c.setPointerCapture(e.pointerId);
        return;
      }
      this.down = true;
      c.setPointerCapture(e.pointerId);
      const h = this.pick(e.clientX, e.clientY);
      this.lastHit = h;
      this.tool.down(h, e);
    });
    c.addEventListener('pointermove', (e) => {
      this.ui.cursorTip(e.clientX, e.clientY);
      if (e.pointerType === 'touch' && this.touch.has(e.pointerId)) {
        this.touch.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.touch.size === 2) return this.updatePinch();
        if (this.touchPan) {
          const dx = e.clientX - this.touchPan.x;
          const dy = e.clientY - this.touchPan.y;
          if (this.touchPan.moved || Math.hypot(dx, dy) > 8) {
            this.touchPan.moved = true;
            const s = this.cam.dist * 0.0022;
            this.cam.pan(-dx * s, -dy * s);
            this.cam.breakFollow();
            this.touchPan.x = e.clientX;
            this.touchPan.y = e.clientY;
          }
          return;
        }
      }
      if (this.photoDrag) {
        this.cam.yaw -= (e.clientX - this.photoDrag.x) * 0.006;
        this.cam.pitch = Math.max(0.12, Math.min(1.45, this.cam.pitch + (e.clientY - this.photoDrag.y) * 0.004));
        this.photoDrag = { x: e.clientX, y: e.clientY };
        return;
      }
      const h = this.pick(e.clientX, e.clientY);
      this.lastHit = h;
      if (this.down) mark();
      if (this.down) this.tool.drag(h, e);
      else this.tool.hover(h);
    });
    c.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch') {
        this.touch.delete(e.pointerId);
        if (this.touch.size < 2) this.pinch = null;
        if (this.touchPan) {
          const tp = this.touchPan;
          this.touchPan = null;
          if (!tp.moved) this.tool.down(this.pick(e.clientX, e.clientY), e);
          return;
        }
      }
      if (this.photoDrag) {
        this.photoDrag = null;
        return;
      }
      if (e.button !== 0 || !this.down) return;
      this.down = false;
      const h = this.pick(e.clientX, e.clientY);
      this.tool.up(h, e);
    });
    c.addEventListener('pointercancel', (e) => {
      this.touch.delete(e.pointerId);
      this.pinch = null;
      this.down = false;
    });
    c.addEventListener('pointerleave', () => this.ui.cursorTip(-1, -1));
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  private startPinch() {
    const [a, b] = [...this.touch.values()];
    this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }
  private updatePinch() {
    if (!this.pinch) return this.startPinch();
    const [a, b] = [...this.touch.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    this.cam.dist = clamp(this.cam.dist * (this.pinch.d / Math.max(10, d)), this.cam.minDist, this.cam.maxDist);
    this.cam.yaw -= ang - this.pinch.a;
    const s = this.cam.dist * 0.0022;
    this.cam.pan(-(cx - this.pinch.cx) * s, -(cy - this.pinch.cy) * s);
    this.pinch = { d, a: ang, cx, cy };
  }

  private onKey(e: KeyboardEvent) {
    if (this.disposed) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (this.ui.modalOpen()) {
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') this.ui.advanceModal();
      e.preventDefault();
      return;
    }
    if (this.tool.key(e)) {
      e.preventDefault();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+' || e.key === '-')) {
      // interface size, instead of the browser zooming the whole page
      setUiZoom(uiZoom + (e.key === '-' ? -0.05 : 0.05));
      this.ui.wm.wins.get('settings')?.rerender();
      e.preventDefault();
      return;
    }
    if (this.photo.active && e.code === 'Escape') {
      this.photo.exit();
      return;
    }
    switch (e.code) {
      case 'KeyK':
        this.photo.toggle();
        break;
      case 'Escape':
        if (this.cam.follow) this.exitFollow();
        else if (this.tool !== this.defaultTool) this.setTool(null);
        else if (!this.ui.wm.closeTop()) this.ui.closeDrawer();
        break;
      case 'Space':
        this.paused = !this.paused;
        this.ui.speedChanged();
        e.preventDefault();
        break;
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
      case 'Digit4': {
        const sp = [1, 2, 4, 8][Number(e.code.slice(5)) - 1];
        this.speed = sp;
        this.paused = false;
        this.ui.speedChanged();
        break;
      }
      case 'F1':
        this.uiRoot.classList.toggle('ui-hidden');
        e.preventDefault();
        break;
      case 'KeyG':
        this.view.terrain.U.uGrid.value = this.view.terrain.U.uGrid.value ? 0 : 1;
        break;
      case 'KeyN':
        this.ui.map.toggle();
        break;
      case 'KeyO':
        this.ui.map.cycleOverlay();
        break;
      case 'KeyB':
        this.ui.toggleDrawer('bulldoze');
        break;
      case 'KeyP':
        this.ui.toggleDrawer('paths');
        break;
      case 'KeyT':
        this.ui.toggleDrawer('terrain');
        break;
      case 'KeyF':
        this.ui.openFinances();
        break;
      case 'KeyM':
        this.ui.openQuests();
        break;
      case 'KeyH':
        this.ui.openHelp();
        break;
    }
  }

  // ------------------------------------------------------------------ popups
  private moneyPopup(amount: number, x: number, y: number, z: number) {
    if (this.moneyT > 0) return;
    const v = new THREE.Vector3(x, y, z);
    if (v.distanceTo(this.gfx.camera.position) > 140) return;
    v.project(this.gfx.camera);
    if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return;
    this.moneyT = 0.12;
    const r = this.canvas.getBoundingClientRect();
    this.ui.floaty(`+$${amount.toFixed(2)}`, ((v.x + 1) / 2) * r.width, ((1 - v.y) / 2) * r.height);
    this.audio.play('cash', 0.5);
  }

  // ------------------------------------------------------------------ loop
  update(dt: number) {
    const sim = this.sim;
    this.photo.update();
    if (!this.paused && !this.ui.modalOpen()) {
      this.acc += dt * this.speed;
      let steps = 0;
      while (this.acc >= SIM_DT && steps < 40) {
        sim.tick(SIM_DT);
        this.acc -= SIM_DT;
        steps++;
      }
      if (steps >= 40) this.acc = 0;
    }
    this.moneyT -= dt;
    this.cam.update(dt);
    this.gfx.focus.copy(this.cam.focus);
    this.gfx.shadowSpan = clamp(this.cam.dist * 1.3, 50, 320);
    this.tool.update(dt);
    this.view.update(dt, this.paused ? 1 : Math.min(1, this.acc / SIM_DT));
    this.ui.update(dt);
    // audio
    const cam = this.gfx.camera.position;
    let near = 0;
    for (const g of sim.guests.list) {
      const dx = g.x - cam.x;
      const dz = g.z - cam.z;
      if (dx * dx + dz * dz < 80 * 80) near++;
    }
    let coaster: { dist: number; speed: number; chain: boolean } | null = null;
    for (const [id, rt] of sim.rides.rt) {
      if (!rt.trains || !rt.path) continue;
      for (const t of rt.trains) {
        if (t.mode !== 'running') continue;
        const i = Math.min(rt.path.samples.length - 1, Math.max(0, Math.floor(((t.s % rt.path.length) + rt.path.length) % rt.path.length / 0.5)));
        const smp = rt.path.samples[i];
        if (!smp) continue;
        const d = smp.p.distanceTo(cam);
        if (!coaster || d < coaster.dist) coaster = { dist: d, speed: Math.abs(t.v), chain: smp.chain };
      }
      void id;
    }
    const day = 1 - this.gfx.sky.nightFactor;
    this.audio.update(dt, near / 120, day, sim.weather.rain, sim.weather.wind, coaster, this.ui.musicOn);
    // band organ near running carousels
    let organ = 0;
    for (const r of sim.park.rides) {
      if (r.defId !== 'carousel' || r.phase !== 'running') continue;
      const d = Math.hypot((r.x + 1.5) * TILE - cam.x, (r.z + 1.5) * TILE - cam.z, cam.y - r.baseH);
      organ = Math.max(organ, 1 - d / 90);
    }
    this.audio.organ(dt, organ);
    // autosave monthly and every 30 seconds
    const m = sim.park.clock.monthIndex;
    this.saveT += dt;
    if (m !== this.lastMonth || this.saveT >= 30) {
      this.lastMonth = m;
      this.saveT = 0;
      void this.autosave();
    }
  }

  /**
   * Save the park to the autosave slot (the one the game resumes from). The snapshot is taken
   * synchronously, so it is safe to call right before disposing. `quick` skips compression and
   * runs even if a save is in flight: used when the page is being hidden or closed.
   */
  async autosave(quick = false, data?: any) {
    if (this.disposed || (this.saving && !quick)) return;
    this.saving = true;
    try {
      const d = data ?? this.sim.serialize();
      await saveGame('autosave', d, !quick);
      // the stored autosave is now at least as new as the close-time snapshot: drop the snapshot
      if (d.meta.savedAt >= this.snapAt) clearCloseSnapshot();
    } catch (e) {
      console.warn('autosave failed', e);
    } finally {
      this.saving = false;
    }
  }

  /** the page is being hidden or closed: snapshot synchronously, then store it as usual */
  private closeSave() {
    if (this.disposed) return;
    const data = this.sim.serialize() as any;
    if (saveCloseSnapshot(data)) this.snapAt = data.meta.savedAt;
    void this.autosave(true, data);
  }

  dispose() {
    document.removeEventListener('visibilitychange', this.onHidden);
    window.removeEventListener('pagehide', this.onPageHide);
    this.disposed = true;
    this.tool.deactivate();
    this.view.dispose();
    this.ui.dispose();
  }
}
