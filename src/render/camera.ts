/**
 * Strategy camera: orbit around a ground target with smooth damping. Supports follow mode
 * (track an entity) and first-person ride mode.
 */
import * as THREE from 'three';
import { clamp, lerp } from '../util/math';

export interface FollowTarget {
  /** returns world position to follow; false when target no longer exists */
  get(out: THREE.Vector3, outQuat?: THREE.Quaternion): boolean;
  firstPerson?: boolean;
  label?: string;
}

export class CameraController {
  target = new THREE.Vector3(256, 0, 256);
  yaw = Math.PI * 0.25;
  pitch = 0.75; // radians above horizon
  dist = 140;
  private sTarget = new THREE.Vector3(256, 0, 256);
  private sYaw = this.yaw;
  private sPitch = this.pitch;
  private sDist = this.dist;
  minDist = 12;
  maxDist = 520;
  keys = new Set<string>();
  edgeScroll = false;
  mouse = { x: 0, y: 0, inside: false };
  follow: FollowTarget | null = null;
  private fpPos = new THREE.Vector3();
  private fpQuat = new THREE.Quaternion();
  private fpLook = new THREE.Quaternion();
  fpYaw = 0;
  fpPitch = 0;
  bounds = { minX: -60, minZ: -60, maxX: 572, maxZ: 572 };
  groundAt: (x: number, z: number) => number = () => 0;
  private drag: { button: number; x: number; y: number } | null = null;
  enabled = true;
  /** cinematic slow orbit (main menu) */
  autoOrbit = 0;
  onUserMove?: () => void;

  constructor(private cam: THREE.PerspectiveCamera, private dom: HTMLElement) {
    dom.addEventListener('pointerdown', (e) => {
      if (e.button === 1 || e.button === 2) {
        this.drag = { button: e.button, x: e.clientX, y: e.clientY };
        dom.setPointerCapture(e.pointerId);
        e.preventDefault();
      }
    });
    dom.addEventListener('pointermove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.mouse.inside = true;
      if (!this.drag || !this.enabled) return;
      const dx = e.clientX - this.drag.x;
      const dy = e.clientY - this.drag.y;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      if (this.follow?.firstPerson) {
        this.fpYaw -= dx * 0.004;
        this.fpPitch = clamp(this.fpPitch - dy * 0.004, -1.2, 1.2);
        return;
      }
      if (this.drag.button === 1 || (this.drag.button === 2 && e.ctrlKey)) {
        this.yaw -= dx * 0.006;
        this.pitch = clamp(this.pitch + dy * 0.005, 0.12, 1.45);
      } else {
        // pan: move target in camera-relative ground plane
        const s = this.dist * 0.0022;
        this.pan(-dx * s, -dy * s);
        this.breakFollow();
      }
      this.onUserMove?.();
    });
    dom.addEventListener('pointerup', (e) => {
      if (this.drag && (e.button === this.drag.button)) this.drag = null;
    });
    dom.addEventListener('pointerleave', () => (this.mouse.inside = false));
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener(
      'wheel',
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        const f = Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) * 0.0018);
        this.dist = clamp(this.dist * f, this.minDist, this.maxDist);
        this.onUserMove?.();
      },
      { passive: false },
    );
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  breakFollow() {
    if (this.follow) {
      this.follow = null;
    }
  }

  pan(right: number, forward: number) {
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    // camera looks toward -offset; forward on ground = -(sin yaw, cos yaw)
    this.target.x += cy * right - sy * forward;
    this.target.z += -sy * right - cy * forward;
    this.clampTarget();
  }

  clampTarget() {
    const b = this.bounds;
    this.target.x = clamp(this.target.x, b.minX, b.maxX);
    this.target.z = clamp(this.target.z, b.minZ, b.maxZ);
  }

  jumpTo(x: number, z: number, dist?: number) {
    this.target.set(x, this.groundAt(x, z), z);
    if (dist) this.dist = dist;
    this.breakFollow();
  }

  snap() {
    this.sTarget.copy(this.target);
    this.sYaw = this.yaw;
    this.sPitch = this.pitch;
    this.sDist = this.dist;
  }

  update(dt: number) {
    const k = this.keys;
    if (this.enabled && !this.follow?.firstPerson) {
      const sp = this.dist * 0.9 * dt * (k.has('ShiftLeft') || k.has('ShiftRight') ? 2.5 : 1);
      let moved = false;
      if (k.has('KeyW') || k.has('ArrowUp')) { this.pan(0, sp); moved = true; }
      if (k.has('KeyS') || k.has('ArrowDown')) { this.pan(0, -sp); moved = true; }
      if (k.has('KeyA') || k.has('ArrowLeft')) { this.pan(-sp, 0); moved = true; }
      if (k.has('KeyD') || k.has('ArrowRight')) { this.pan(sp, 0); moved = true; }
      if (k.has('KeyQ')) { this.yaw += dt * 1.6; moved = true; }
      if (k.has('KeyE')) { this.yaw -= dt * 1.6; moved = true; }
      if (k.has('PageUp') || k.has('Equal') || k.has('NumpadAdd')) this.dist = clamp(this.dist * (1 - dt * 1.5), this.minDist, this.maxDist);
      if (k.has('PageDown') || k.has('Minus') || k.has('NumpadSubtract')) this.dist = clamp(this.dist * (1 + dt * 1.5), this.minDist, this.maxDist);
      if (this.edgeScroll && this.mouse.inside && !this.drag) {
        const m = 6;
        const W = window.innerWidth;
        const H = window.innerHeight;
        if (this.mouse.x < m) { this.pan(-sp, 0); moved = true; }
        if (this.mouse.x > W - m) { this.pan(sp, 0); moved = true; }
        if (this.mouse.y < m) { this.pan(0, sp); moved = true; }
        if (this.mouse.y > H - m) { this.pan(0, -sp); moved = true; }
      }
      if (moved) {
        if (k.has('KeyW') || k.has('KeyA') || k.has('KeyS') || k.has('KeyD') || k.has('ArrowUp') || k.has('ArrowDown') || k.has('ArrowLeft') || k.has('ArrowRight')) this.breakFollow();
        this.onUserMove?.();
      }
    }
    if (this.autoOrbit) this.yaw += dt * this.autoOrbit;

    const tmp = new THREE.Vector3();
    if (this.follow) {
      const ok = this.follow.get(tmp, this.fpQuat);
      if (!ok) this.follow = null;
      else if (this.follow.firstPerson) {
        // first person: rigidly attached, with look offset
        this.fpPos.lerp(tmp, 1 - Math.exp(-dt * 30));
        if (this.fpPos.distanceToSquared(tmp) > 25) this.fpPos.copy(tmp);
        this.fpLook.setFromEuler(new THREE.Euler(this.fpPitch, this.fpYaw, 0, 'YXZ'));
        this.cam.position.copy(this.fpPos);
        this.cam.quaternion.copy(this.fpQuat).multiply(this.fpLook);
        this.cam.fov = 70;
        this.cam.updateProjectionMatrix();
        this.sTarget.copy(tmp);
        return;
      } else {
        this.target.copy(tmp);
      }
    }
    if (this.cam.fov !== 42) {
      this.cam.fov = 42;
      this.cam.updateProjectionMatrix();
    }
    // never let a bad number stick: one NaN here would leave the view black for good
    if (!isFinite(this.target.x + this.target.y + this.target.z)) this.target.set(isFinite(this.target.x) ? this.target.x : 256, 0, isFinite(this.target.z) ? this.target.z : 256);
    if (!isFinite(this.sTarget.x + this.sTarget.y + this.sTarget.z)) this.sTarget.copy(this.target);
    if (!isFinite(this.sYaw + this.sPitch + this.sDist)) this.snap();
    const gy = this.follow ? this.target.y : this.groundAt(this.target.x, this.target.z);
    if (isFinite(gy)) this.target.y = lerp(this.target.y, gy, 1 - Math.exp(-dt * 6));
    const a = 1 - Math.exp(-dt * 10);
    this.sTarget.lerp(this.target, this.follow ? 1 - Math.exp(-dt * 8) : a);
    this.sYaw = lerp(this.sYaw, this.yaw, a);
    this.sPitch = lerp(this.sPitch, this.pitch, a);
    this.sDist = lerp(this.sDist, this.dist, 1 - Math.exp(-dt * 8));
    const cp = Math.cos(this.sPitch);
    const off = tmp.set(Math.sin(this.sYaw) * cp, Math.sin(this.sPitch), Math.cos(this.sYaw) * cp).multiplyScalar(this.sDist);
    this.cam.position.copy(this.sTarget).add(off);
    const gh = this.groundAt(this.cam.position.x, this.cam.position.z) + 2.5;
    if (isFinite(gh) && this.cam.position.y < gh) this.cam.position.y = gh;
    this.cam.lookAt(this.sTarget);
  }

  get focus() {
    return this.sTarget;
  }
}
