import * as THREE from 'three';
import './ui/base.css';
import { Graphics } from './render/graphics';
import { loadQuality } from './render/quality';
import { generateTextures } from './render/assets';
import { TILE } from './sim/world';
import { CameraController } from './render/camera';
import { ParkView } from './render/parkview';
import { buildSamplePark } from './devscene';

async function boot() {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const q = loadQuality();
  const params = new URLSearchParams(location.search);
  if (params.get('q')) Object.assign(q, JSON.parse(params.get('q')!));
  await generateTextures(512, () => {});
  const gfx = new Graphics(canvas, q);
  const sim = buildSamplePark(7, (params.get('style') as any) || 'meadow');
  const warm = Number(params.get('warm') || 60);
  for (let i = 0; i < warm * 20; i++) sim.tick(0.05);
  if (params.get('hour')) sim.park.clock.t += ((Number(params.get('hour')) - sim.park.clock.hour + 24) % 24) / 24 * 480;
  const view = new ParkView(sim, gfx);
  view.applyQuality(q);
  gfx.applyQuality(q);
  const cam = new CameraController(gfx.camera, canvas);
  const w = sim.park.world;
  cam.groundAt = (x, z) => w.heightAt(x, z);
  const ent = w.parkEntrance;
  cam.target.set((ent.x + Number(params.get('ox') || 0)) * TILE, 0, (ent.z - 14 + Number(params.get('oz') || 0)) * TILE);
  cam.dist = Number(params.get('dist') || 110);
  cam.pitch = Number(params.get('pitch') || 0.55);
  cam.yaw = Number(params.get('yaw') || 0.5);
  cam.snap();
  let last = performance.now();
  let acc = 0;
  const loop = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt;
    while (acc >= 0.05) {
      sim.tick(0.05);
      acc -= 0.05;
    }
    cam.update(dt);
    gfx.focus.copy(cam.focus);
    gfx.shadowSpan = Math.max(60, cam.dist * 1.2);
    view.update(dt, acc / 0.05);
    gfx.render(dt);
    requestAnimationFrame(loop);
  };
  loop();
  Object.assign(window as any, { __ready: true, gfx, cam, sim, view, THREE });
}
boot().catch((e) => {
  console.error(e);
  const pre = document.createElement('pre');
  pre.style.cssText = 'color:red;white-space:pre-wrap';
  pre.textContent = String(e?.stack || e);
  document.body.replaceChildren(pre);
});
