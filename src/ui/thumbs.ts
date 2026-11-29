/**
 * 3D thumbnails for build menu cards, rendered with a small offscreen renderer.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildProp } from '../render/models/props';
import { buildShop } from '../render/models/shops';
import { buildRide } from '../render/models/rides';
import { TreeFactory, Species } from '../render/trees';
import { Tex, Leaf } from '../render/assets';
import { buildTrackMeshes } from '../render/coasterview';
import { COASTER } from '../data/defs';
import { TrackSample } from '../sim/track';

const cache = new Map<string, string>();
let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
const factory = new TreeFactory();
const W = 168;
const H = 146;

function init() {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(5, 10, 7);
  scene.add(sun);
  camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 500);
}

function treeObject(sp: Species): THREE.Object3D {
  const v = factory.build(sp)[1];
  const g = new THREE.Group();
  const bark = Tex[sp === 'birch' ? 'birch' : 'bark'];
  g.add(new THREE.Mesh(v.lods[0].trunk, new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, color: sp === 'palm' ? 0xb0a080 : 0xffffff })));
  const leafCol = { oak: 0x6f9a40, maple: 0x6a9440, birch: 0x8aae4a, pine: 0x4f7a48, cypress: 0x44703f, palm: 0x6e9a40, cherry: 0xffd0e0, bush: 0x58803a, flowerbush: 0xffc0d8, hedge: 0x4a7a34 }[sp];
  const leafTex = { oak: 'broad', maple: 'maple', birch: 'small', pine: 'needle', cypress: 'needle', palm: 'broad', cherry: 'blossom', bush: 'broad2', flowerbush: 'blossom', hedge: 'small' }[sp];
  g.add(new THREE.Mesh(v.lods[0].leaves, new THREE.MeshStandardMaterial({ map: Leaf[leafTex], alphaTest: 0.45, side: THREE.DoubleSide, color: leafCol })));
  return g;
}

function coasterObject(styleId: string): THREE.Object3D {
  const style = COASTER.get(styleId)!;
  const smp: TrackSample[] = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const x = (t - 0.5) * 22;
    const y = 4 + Math.sin(t * Math.PI * 1.6) * 3.5 + (styleId === 'steel' ? 0 : 0);
    const p = new THREE.Vector3(x, y, Math.sin(t * Math.PI) * 2);
    smp.push({ p, t: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0), s: t * 22, piece: 0, chain: false });
  }
  for (let i = 0; i < smp.length; i++) {
    const a = smp[Math.max(0, i - 1)].p;
    const b = smp[Math.min(smp.length - 1, i + 1)].p;
    smp[i].t.subVectors(b, a).normalize();
    smp[i].up.set(0, 1, 0).sub(smp[i].t.clone().multiplyScalar(smp[i].t.y)).normalize();
  }
  return buildTrackMeshes(style, { a: 0, b: 0, c: 0 }, smp, () => 0, true);
}

/** Texture swatch from a generated PBR texture (for path cards) */
export function swatch(texName: string): string {
  const key = 'swatch:' + texName;
  const c0 = cache.get(key);
  if (c0) return c0;
  const set = Tex[texName];
  if (!set) return '';
  const img = set.map.image as { data: Uint8Array; width: number; height: number };
  const S = 96;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const out = g.createImageData(S, S);
  const step = img.width / S / 2; // show half a tile so detail is visible
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const sx = Math.floor(x * step) % img.width;
      const sy = Math.floor(y * step) % img.height;
      const si = (sy * img.width + sx) * 4;
      const di = (y * S + x) * 4;
      out.data[di] = img.data[si];
      out.data[di + 1] = img.data[si + 1];
      out.data[di + 2] = img.data[si + 2];
      out.data[di + 3] = 255;
    }
  g.putImageData(out, 0, 0);
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}

export function thumbnail(kind: string, id: string): string {
  const key = kind + ':' + id;
  const c = cache.get(key);
  if (c) return c;
  if (!renderer) init();
  let obj: THREE.Object3D;
  try {
    if (kind === 'shop') obj = buildShop(id).root;
    else if (kind === 'ride') obj = buildRide(id).root;
    else if (kind === 'tree') obj = treeObject(id as Species);
    else if (kind === 'coaster') obj = coasterObject(id);
    else obj = buildProp(id, 3).root;
  } catch {
    return '';
  }
  const holder = new THREE.Group();
  holder.add(obj);
  holder.rotation.y = -0.6;
  scene.add(holder);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const r = Math.max(size.x, size.y * 1.15, size.z) * 0.62;
  const dist = r / Math.tan((camera.fov * Math.PI) / 360) * 1.05;
  camera.position.set(center.x + dist * 0.62, center.y + dist * 0.42, center.z + dist * 0.66);
  camera.lookAt(center);
  camera.near = dist / 50;
  camera.far = dist * 5;
  camera.updateProjectionMatrix();
  renderer!.setClearColor(0x000000, 0);
  renderer!.render(scene, camera);
  const url = renderer!.domElement.toDataURL('image/png');
  scene.remove(holder);
  holder.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
  });
  cache.set(key, url);
  return url;
}
