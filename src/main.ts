import * as THREE from 'three';
import './ui/base.css';
import { Graphics } from './render/graphics';
import { loadQuality } from './render/quality';
import { generateTextures } from './render/assets';
import { World, TILE } from './sim/world';
import { generateMap, MapStyle } from './sim/mapgen';
import { TerrainView } from './render/terrain';
import { WaterView } from './render/water';
import { CameraController } from './render/camera';
import { TreeSystem, Species } from './render/trees';
import { Rng } from './util/rng';

async function boot() {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const q = loadQuality();
  const params = new URLSearchParams(location.search);
  if (params.get('q')) Object.assign(q, JSON.parse(params.get('q')!));
  await generateTextures(512, (p, l) => console.log('tex', p.toFixed(2), l));
  const gfx = new Graphics(canvas, q);
  const world = new World(128);
  const style = (params.get('style') as MapStyle) || 'lake';
  const gen = generateMap(world, { style, seed: 12345 });
  const terrain = new TerrainView(world);
  terrain.buildAll();
  const hAt = terrain.buildCountryside(12345);
  const trees = new TreeSystem();
  gfx.scene.add(trees.group);
  let tid = 1;
  const rng = new Rng(5);
  for (const t of gen.trees) {
    const wx = t.x * TILE, wz = t.z * TILE;
    trees.add({ id: tid++, species: t.species as Species, variant: rng.int(0, 4), x: wx, y: world.heightAt(wx, wz), z: wz, rot: rng.range(0, 6.28), scale: rng.range(0.85, 1.15), tint: rng.next() });
  }
  for (let i = 0; i < 2500; i++) {
    const cx = rng.range(-80, 128 + 80), cz = rng.range(-80, 128 + 80);
    if (cx > -1 && cz > -1 && cx < 129 && cz < 129) continue;
    const h = hAt(cx, cz);
    if (h < world.waterLevel + 0.7) continue;
    trees.add({ id: tid++, decor: true, species: rng.pick(['oak', 'pine', 'pine', 'birch', 'maple'] as Species[]), variant: rng.int(0, 4), x: cx * TILE, y: h - 0.2, z: cz * TILE, rot: rng.range(0, 6.28), scale: rng.range(0.8, 1.2), tint: rng.next() });
  }
  trees.setSeason(Number(params.get('season') || 0.5));
  gfx.scene.add(terrain.group);
  const water = new WaterView(world.size, terrain.heightTex);
  water.setLevel(world.waterLevel);
  terrain.U.uWater.value = world.waterLevel;
  gfx.scene.add(water.mesh);
  gfx.water = water;
  gfx.applyQuality(q);
  const cam = new CameraController(gfx.camera, canvas);
  cam.groundAt = (x, z) => world.heightAt(x, z);
  cam.target.set(64 * TILE, 0, 70 * TILE);
  cam.dist = Number(params.get('dist') || 220);
  cam.pitch = Number(params.get('pitch') || 0.6);
  cam.yaw = Number(params.get('yaw') || 0.6);
  cam.snap();
  const hour = Number(params.get('hour') || 15);
  let last = performance.now();
  const loop = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    cam.update(dt);
    trees.update(dt, gfx.camera.position, now / 1000);
    gfx.focus.copy(cam.focus);
    water.material.uniforms.uTime.value += dt;
    const sky = gfx.sky;
    gfx.updateEnvironment(hour, 0.45, Number(params.get('cloud') || 0.3), Number(params.get('overcast') || 0), dt, dt);
    water.material.uniforms.uSunDir.value.copy(sky.sunDir.y > 0 ? sky.sunDir : sky.moonDir);
    water.material.uniforms.uSunColor.value.copy(sky.sunColor);
    water.material.uniforms.uSunI.value = sky.sunIntensity;
    water.material.uniforms.uAmbient.value.copy(sky.ambientColor).multiplyScalar(sky.ambientIntensity * 2 + 0.2 * (1 - sky.nightFactor));
    gfx.render(dt);
    requestAnimationFrame(loop);
  };
  loop();
  (window as any).__ready = true;
  (window as any).gfx = gfx;
  (window as any).cam = cam;
  (window as any).THREE = THREE;
}
boot().catch((e) => {
  console.error(e);
  document.body.innerHTML = '<pre style="color:red">' + (e?.stack || e) + '</pre>';
});
