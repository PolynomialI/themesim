/**
 * Scenery props, fences, park entrance gate and ride entrance/exit arches.
 */
import * as THREE from 'three';
import { ModelBuilder, T, V3, bulbs, bulbRing, signBoard, flagPole, coneRoof, hipRoof } from './kit';
import { M, Leaf, WaterNormal } from '../assets';
import { Rng } from '../../util/rng';
import { TILE } from '../../sim/world';

export interface ModelInstance {
  root: THREE.Object3D;
  update?(t: number, dt: number, ctx: any): void;
  seats?: THREE.Object3D[];
}

const FLOWER_COLORS: Record<string, number[]> = {
  red: [0xd8283a, 0xe8384a, 0xc01f30],
  yellow: [0xf5d42a, 0xffe25a, 0xf0b81a],
  mixed: [0xd8283a, 0xf5d42a, 0x9b5ad8, 0xffffff, 0xff8ac0, 0x3a8ae8],
};

function flowers(mb: ModelBuilder, cx: number, cz: number, w: number, d: number, y: number, palette: number[], n: number, rng: Rng) {
  const stem = M.plastic(0x3f7a2a, 0.8);
  const leaf = M.plastic(0x4f8a34, 0.8);
  for (let i = 0; i < n; i++) {
    const x = cx + rng.range(-w / 2, w / 2);
    const z = cz + rng.range(-d / 2, d / 2);
    const h = rng.range(0.3, 0.55);
    mb.rod(stem, V3(x, y, z), V3(x, y + h, z), 0.018, 4);
    mb.sphere(leaf, 0.11, T(x + 0.04, y + 0.08, z, 0, rng.range(0, 6), 0, 1.2, 0.5, 0.7), 6, 4);
    const col = M.plastic(palette[i % palette.length], 0.6);
    // petal cluster: tulip cup or star
    if (rng.chance(0.5)) mb.lathe(col, [[0, 0], [0.07, 0.015], [0.095, 0.1], [0.07, 0.16], [0.0, 0.12]], T(x, y + h, z), 7);
    else {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        mb.sphere(col, 0.055, T(x + Math.cos(a) * 0.06, y + h, z + Math.sin(a) * 0.06, 0, 0, 0, 1, 0.4, 1), 6, 4);
      }
      mb.sphere(M.plastic(0xf8d04a), 0.03, T(x, y + h + 0.015, z), 5, 4);
    }
  }
}

function rockGeo(seed: number, r: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 3);
  const rng = new Rng(seed);
  const pos = g.getAttribute('position');
  const v = new THREE.Vector3();
  const k1 = rng.range(1.5, 3);
  const k2 = rng.range(4, 7);
  const sq = rng.range(0.55, 0.8);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = Math.sin(v.x * k1 + seed) * Math.cos(v.z * k1) * 0.18 + Math.sin(v.y * k2 + v.x * k2) * 0.06;
    v.multiplyScalar(1 + n);
    v.y *= sq;
    if (v.y < -r * 0.2) v.y = -r * 0.2;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Water jets (animated) as a small particle-like mesh group */
function fountainJets(root: THREE.Object3D, center: THREE.Vector3, ring: number, n: number, height: number) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xcfe8ff, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.55, depthWrite: false });
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 6, 4), mat, n * 14);
  drops.frustumCulled = false;
  root.add(drops);
  const m = new THREE.Matrix4();
  return (t: number) => {
    let k = 0;
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2;
      const ox = Math.cos(a) * ring;
      const oz = Math.sin(a) * ring;
      for (let s = 0; s < 14; s++) {
        const ph = ((t * 0.9 + s / 14 + j * 0.13) % 1);
        const outward = ring > 0 ? -0.55 : 0.0;
        const x = center.x + ox + Math.cos(a) * outward * ph * 2;
        const z = center.z + oz + Math.sin(a) * outward * ph * 2;
        const y = center.y + 4 * height * ph * (1 - ph);
        const sc = 1 + ph * 0.8;
        m.makeScale(sc, sc * 1.6, sc).setPosition(x, y, z);
        drops.setMatrixAt(k++, m);
      }
    }
    drops.instanceMatrix.needsUpdate = true;
  };
}

export function buildProp(defId: string, seed: number): ModelInstance {
  const mb = new ModelBuilder();
  const rng = new Rng(seed * 31 + 7);
  const root = new THREE.Group();
  let update: ModelInstance['update'];
  const stone = M.stone(0xe8e2d6, 1, 1);
  const darkStone = M.stone(0xa8a094, 1, 1);
  const soil = M.tex('dirt', 0x8a6a4a, 0.5, 0.5);
  switch (defId) {
    case 'flowerbed_red':
    case 'flowerbed_yellow':
    case 'flowerbed_mixed': {
      // raised bed with stone edging
      const pal = FLOWER_COLORS[defId.split('_')[1]];
      const s = 3.2;
      for (const [x, z, w, d] of [[0, -s / 2, s + 0.3, 0.3], [0, s / 2, s + 0.3, 0.3], [-s / 2, 0, 0.3, s], [s / 2, 0, 0.3, s]] as number[][])
        mb.box(darkStone, w, 0.32, d, T(x, 0.16, z), 0.04);
      mb.box(soil, s, 0.26, s, T(0, 0.13, 0));
      // leafy ground cover
      for (let i = 0; i < 26; i++) mb.sphere(M.plastic(0x3f7030, 0.9), rng.range(0.25, 0.4), T(rng.range(-1.3, 1.3), 0.3, rng.range(-1.3, 1.3), 0, rng.range(0, 6), 0, 1, 0.45, 1), 7, 5);
      flowers(mb, 0, 0, s - 0.4, s - 0.4, 0.3, pal, 110, rng);
      break;
    }
    case 'planter': {
      mb.lathe(stone, [[0, 0], [0.38, 0], [0.4, 0.08], [0.28, 0.18], [0.24, 0.45], [0.42, 0.75], [0.5, 0.85], [0.48, 0.9], [0, 0.9]], T(), 20);
      mb.cyl(soil, 0.44, 0.44, 0.02, T(0, 0.9, 0), 16);
      flowers(mb, 0, 0, 0.6, 0.6, 0.9, FLOWER_COLORS.mixed, 18, rng);
      // trailing ivy
      for (let i = 0; i < 10; i++) {
        const a = rng.range(0, 6.28);
        mb.sphere(M.plastic(0x3e7a2e, 0.8), 0.08, T(Math.cos(a) * 0.48, 0.75 - rng.next() * 0.3, Math.sin(a) * 0.48, 0, 0, 0, 1, 1.3, 1), 6, 4);
      }
      break;
    }
    case 'rock_small':
    case 'rock_large': {
      const rmat = M.tex('rock', 0xb8b0a4, 0.6, 0.6);
      const n = defId === 'rock_large' ? 4 : 1;
      for (let i = 0; i < n; i++) {
        const r = defId === 'rock_large' ? rng.range(0.7, 1.4) : rng.range(0.45, 0.75);
        const x = n > 1 ? rng.range(-0.9, 0.9) : 0;
        const z = n > 1 ? rng.range(-0.9, 0.9) : 0;
        mb.geo(rmat, rockGeo(seed + i * 13, r), T(x, r * 0.25, z, 0, rng.range(0, 6), 0));
      }
      break;
    }
    case 'fountain': {
      // tiered fountain: basin, column, upper bowl
      mb.lathe(stone, [[0, 0], [3.4, 0], [3.5, 0.15], [3.5, 0.55], [3.3, 0.6], [3.2, 0.25], [0, 0.25]], T(), 40);
      const water = M.water();
      const pool = new THREE.Mesh(new THREE.CircleGeometry(3.22, 40), water);
      pool.rotation.x = -Math.PI / 2;
      pool.position.y = 0.48;
      root.add(pool);
      mb.lathe(stone, [[0, 0], [0.5, 0], [0.4, 0.3], [0.3, 1.2], [0.45, 1.4], [0.5, 1.5], [0, 1.5]], T(0, 0.25, 0), 24);
      mb.lathe(stone, [[0, 0], [0.3, 0], [1.4, 0.3], [1.5, 0.45], [1.35, 0.42], [0, 0.2]], T(0, 1.7, 0), 32);
      mb.lathe(stone, [[0, 0], [0.2, 0], [0.15, 0.6], [0.6, 0.85], [0.65, 0.95], [0, 0.88]], T(0, 2.05, 0), 24);
      const upper = new THREE.Mesh(new THREE.CircleGeometry(1.32, 32), water);
      upper.rotation.x = -Math.PI / 2;
      upper.position.y = 2.1;
      root.add(upper);
      const jetA = fountainJets(root, V3(0, 2.95, 0), 0, 1, 1.6);
      const jetB = fountainJets(root, V3(0, 0.5, 0), 2.4, 10, 1.2);
      update = (t) => {
        jetA(t);
        jetB(t * 0.8);
      };
      break;
    }
    case 'birdbath': {
      mb.lathe(stone, [[0, 0], [0.9, 0], [0.95, 0.1], [0.95, 0.35], [0.85, 0.38], [0.8, 0.15], [0, 0.15]], T(), 28);
      mb.lathe(stone, [[0, 0], [0.18, 0], [0.12, 0.6], [0.5, 0.75], [0.55, 0.82], [0, 0.78]], T(0, 0.15, 0), 20);
      const water = new THREE.Mesh(new THREE.CircleGeometry(0.5, 20), M.water());
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.95;
      root.add(water);
      const jet = fountainJets(root, V3(0, 0.98, 0), 0, 1, 0.6);
      update = (t) => jet(t);
      break;
    }
    case 'statue_hero':
    case 'goldstatue': {
      const gold = defId === 'goldstatue';
      const metal = gold ? M.paint(0xf2c14a, 0.25, 1) : M.paint(0x7a5a3a, 0.45, 0.9);
      mb.box(M.stone(0xf0ece4), 1.6, 0.3, 1.6, T(0, 0.15, 0), 0.04);
      mb.box(M.stone(0xe6e0d4), 1.1, 1.3, 1.1, T(0, 0.95, 0), 0.03);
      mb.box(M.stone(0xf0ece4), 1.3, 0.15, 1.3, T(0, 1.65, 0), 0.03);
      // figure: legs, torso, arm raised, head, hat
      const y0 = 1.72;
      mb.cyl(metal, 0.13, 0.11, 0.9, T(-0.14, y0 + 0.45, 0), 10);
      mb.cyl(metal, 0.13, 0.11, 0.9, T(0.14, y0 + 0.45, 0.05, -0.12, 0, 0), 10);
      mb.lathe(metal, [[0, 0], [0.3, 0], [0.34, 0.4], [0.28, 0.8], [0.1, 0.9], [0, 0.9]], T(0, y0 + 0.9, 0), 14);
      mb.sphere(metal, 0.2, T(0, y0 + 2.0, 0), 14, 10);
      mb.cyl(metal, 0.07, 0.08, 0.7, T(-0.35, y0 + 1.5, 0, 0, 0, 0.35), 8);
      mb.cyl(metal, 0.07, 0.08, 0.75, T(0.42, y0 + 1.95, 0, 0, 0, -2.6), 8);
      if (gold) {
        mb.torus(metal, 0.3, 0.05, T(0.75, y0 + 2.4, 0, Math.PI / 2, 0, 0), 8, 18);
        mb.add(signBoard('OUR STAR', 1.0, 0.25, { bg: '#3a2a10', fg: '#ffe08a' }));
        root.add(mb.extra.pop()!.translateY(1.0).translateZ(0.58));
      } else mb.cyl(metal, 0.28, 0.3, 0.08, T(0, y0 + 2.18, 0), 14);
      break;
    }
    case 'statue_spiral': {
      mb.box(M.stone(0x5a5e66), 1.2, 0.4, 1.2, T(0, 0.2, 0), 0.05);
      const chrome = M.chrome();
      const g = mb.g(chrome);
      let prev = V3(0, 0.4, 0);
      for (let i = 1; i <= 60; i++) {
        const t = i / 60;
        const a = t * Math.PI * 5;
        const r = 0.45 * (1 - t * 0.6);
        const p = V3(Math.cos(a) * r, 0.4 + t * 3.2, Math.sin(a) * r);
        g.cylinder(prev, p, 0.09 * (1 - t * 0.5), 8, false);
        prev = p;
      }
      mb.sphere(chrome, 0.16, T(prev.x, prev.y, prev.z), 12, 8);
      break;
    }
    case 'statue_globe': {
      mb.lathe(M.stone(0xdad4c8), [[0, 0], [0.8, 0], [0.8, 0.2], [0.5, 0.3], [0.35, 1.0], [0.5, 1.1], [0, 1.1]], T(), 24);
      const globe = new ModelBuilder();
      const steel = M.brushed(0xc0c8d0);
      globe.torus(steel, 1.2, 0.05, T(0, 0, 0, Math.PI / 2, 0, 0), 8, 48);
      for (let i = 0; i < 6; i++) globe.torus(steel, 1.2, 0.035, T(0, 0, 0, 0, (i / 6) * Math.PI, 0), 6, 40);
      for (let i = 1; i < 4; i++) {
        const y = 1.2 * Math.sin((i / 4) * Math.PI - Math.PI / 2 + Math.PI / 8);
        globe.torus(steel, Math.sqrt(Math.max(0.01, 1.44 - y * y)), 0.03, T(0, y, 0, Math.PI / 2, 0, 0), 6, 36);
      }
      globe.sphere(M.paint(0x2f7ad0, 0.4, 0.3), 0.9, T(), 24, 16);
      const gg = globe.build();
      gg.position.y = 2.4;
      gg.rotation.z = 0.4;
      root.add(gg);
      update = (t) => (gg.rotation.y = t * 0.3);
      break;
    }
    case 'clocktower': {
      const brick = M.tex('brick', 0xffffff, 0.6, 2);
      mb.box(stone, 2.2, 0.5, 2.2, T(0, 0.25, 0), 0.05);
      mb.box(brick, 1.6, 6, 1.6, T(0, 3.5, 0));
      mb.box(stone, 1.9, 0.25, 1.9, T(0, 6.55, 0), 0.03);
      mb.box(M.paint(0xe8e0c8, 0.6, 0.1), 1.8, 1.8, 1.8, T(0, 7.6, 0));
      hipRoof(mb, M.tex('slate', 0xffffff, 1, 1), 1.9, 1.9, 8.5, 2.2, 0.2);
      mb.sphere(M.paint(0xe8c050, 0.3, 0.9), 0.12, T(0, 10.75, 0), 10, 8);
      const hands: THREE.Object3D[] = [];
      for (let s = 0; s < 4; s++) {
        const face = new THREE.Group();
        face.rotation.y = (s * Math.PI) / 2;
        const dial = new THREE.Mesh(new THREE.CircleGeometry(0.75, 32), M.neon(0xfff8e0, 0.8));
        dial.position.set(0, 7.6, 0.905);
        face.add(dial);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.05, 8, 32), M.paint(0x2a2a2a, 0.5, 0.6));
        ring.position.copy(dial.position);
        face.add(ring);
        for (let k = 0; k < 12; k++) {
          const tick = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.01), M.paint(0x202020));
          const a = (k / 12) * Math.PI * 2;
          tick.position.set(Math.sin(a) * 0.62, 7.6 + Math.cos(a) * 0.62, 0.915);
          tick.rotation.z = -a;
          face.add(tick);
        }
        const hh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 0.02), M.paint(0x111111));
        hh.geometry.translate(0, 0.18, 0);
        hh.position.set(0, 7.6, 0.93);
        const mh = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.6, 0.02), M.paint(0x111111));
        mh.geometry.translate(0, 0.27, 0);
        mh.position.set(0, 7.6, 0.94);
        face.add(hh, mh);
        hands.push(hh, mh);
        root.add(face);
      }
      update = (_t, _dt, ctx) => {
        const hour = ctx?.hour ?? 12;
        for (let i = 0; i < hands.length; i += 2) {
          hands[i].rotation.z = -((hour % 12) / 12) * Math.PI * 2;
          hands[i + 1].rotation.z = -((hour % 1)) * Math.PI * 2;
        }
      };
      break;
    }
    case 'gazebo': {
      const white = M.paint(0xf6f2ea, 0.5, 0.1);
      mb.cyl(stone, 3.4, 3.5, 0.5, T(0, 0.25, 0), 8);
      mb.cyl(M.planks(0xffffff, 2, 2), 3.3, 3.3, 0.06, T(0, 0.52, 0), 8);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const x = Math.cos(a) * 3;
        const z = Math.sin(a) * 3;
        mb.cyl(white, 0.1, 0.12, 3.2, T(x, 2.1, z), 10);
        // railing between posts except front
        if (i !== 1) {
          const b = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8;
          mb.rod(white, V3(x, 1.4, z), V3(Math.cos(b) * 3, 1.4, Math.sin(b) * 3), 0.04, 6);
          for (let k = 1; k < 6; k++) {
            const t = k / 6;
            const px = x + (Math.cos(b) * 3 - x) * t;
            const pz = z + (Math.sin(b) * 3 - z) * t;
            mb.rod(white, V3(px, 0.55, pz), V3(px, 1.4, pz), 0.025, 5);
          }
        }
      }
      mb.lathe(M.tex('shingles', 0xb84a3a, 2, 2), [[3.7, 0], [3.4, 0.25], [2.2, 1.3], [0.9, 2.2], [0.3, 2.6], [0, 2.7]], T(0, 3.6, 0), 8);
      mb.sphere(M.paint(0xe8c050, 0.3, 0.9), 0.18, T(0, 6.4, 0), 10, 8);
      bulbRing(mb, 0, 3.6, 0, 3.55, 32, 0.06);
      break;
    }
    case 'flagpole':
      mb.cyl(stone, 0.35, 0.4, 0.3, T(0, 0.15, 0), 12);
      flagPole(mb, 0, 0, 7, [0xe74c3c, 0x3498db, 0xf1c40f, 0x2ecc71][seed % 4]);
      break;
    case 'topiary': {
      const hedgeMat = new THREE.MeshStandardMaterial({ map: Leaf.small, alphaTest: 0.45, side: THREE.DoubleSide, color: 0x5a8a3a, roughness: 0.9 });
      mb.cyl(M.tex('brick', 0xffffff, 0.5, 0.3), 0.55, 0.5, 0.5, T(0, 0.25, 0), 14);
      mb.cyl(soil, 0.5, 0.5, 0.02, T(0, 0.5, 0), 12);
      mb.cyl(M.wood(0x6a4a2a), 0.05, 0.06, 0.4, T(0, 0.7, 0), 6);
      for (let i = 0; i < 70; i++) {
        const t = i / 70;
        const a = t * Math.PI * 6;
        const r = 0.55 * (1 - t * 0.75);
        const y = 0.85 + t * 2.4;
        mb.sphere(M.plastic(0x3f7030, 0.9), 0.22 * (1 - t * 0.5), T(Math.cos(a) * r, y, Math.sin(a) * r), 8, 6);
      }
      void hedgeMat;
      break;
    }
    case 'lamppost': {
      const iron = M.paint(0x1c2420, 0.5, 0.7);
      mb.lathe(iron, [[0, 0], [0.2, 0], [0.2, 0.1], [0.12, 0.2], [0.08, 0.5], [0, 0.5]], T(), 14);
      mb.cyl(iron, 0.05, 0.07, 3.4, T(0, 2.1, 0), 10);
      for (const s of [-1, 1]) {
        mb.rod(iron, V3(0, 3.5, 0), V3(s * 0.55, 3.7, 0), 0.03, 6);
        mb.lathe(M.glass(0xfff1cc), [[0, 0], [0.13, 0.04], [0.15, 0.25], [0.11, 0.36], [0, 0.36]], T(s * 0.55, 3.38, 0), 12);
        mb.sphere(M.bulb(0xffd59a, 10), 0.08, T(s * 0.55, 3.55, 0), 8, 6);
        mb.lathe(iron, [[0, 0], [0.18, 0], [0.1, 0.08], [0, 0.18]], T(s * 0.55, 3.74, 0), 10);
      }
      mb.sphere(iron, 0.06, T(0, 3.85, 0), 6, 5);
      break;
    }
    case 'barrels': {
      const wood = M.wood(0x9a6a3a, 1, 1);
      const hoop = M.paint(0x3a3a3a, 0.5, 0.8);
      const bar = (x: number, y: number, z: number, lying = false, rot = 0) => {
        const m = lying ? T(x, y, z, 0, rot, Math.PI / 2) : T(x, y, z, 0, rot, 0);
        mb.lathe(wood, [[0, -0.5], [0.36, -0.5], [0.42, -0.25], [0.44, 0], [0.42, 0.25], [0.36, 0.5], [0, 0.5]], m, 16);
        for (const hy of [-0.35, 0.35]) mb.torus(hoop, 0.41, 0.02, m.clone().multiply(T(0, hy, 0, Math.PI / 2, 0, 0)), 4, 18);
      };
      bar(-0.5, 0.5, 0);
      bar(0.45, 0.5, -0.2);
      bar(0, 1.45, -0.1);
      bar(0.3, 0.42, 0.85, true, 0.3);
      mb.box(M.planks(0xd0a070, 0.5, 0.5), 0.8, 0.6, 0.8, T(-0.9, 0.3, 0.9, 0, 0.4, 0));
      break;
    }
    case 'rocket': {
      const red = M.paint(0xd83a3a, 0.35, 0.5);
      const white = M.paint(0xf2f2f2, 0.35, 0.5);
      mb.box(M.stone(0x6a6e76), 2, 0.3, 2, T(0, 0.15, 0), 0.05);
      mb.lathe(white, [[0, 0], [0.55, 0], [0.62, 0.8], [0.62, 3.6], [0.5, 4.5], [0.25, 5.1], [0, 5.3]], T(0, 0.8, 0), 24);
      mb.lathe(red, [[0, 0], [0.4, 0], [0.55, 0.5], [0.0, 0.7]], T(0, 0.3, 0), 18);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        mb.box(red, 0.08, 1.4, 0.9, T(Math.cos(a) * 0.8, 1.4, Math.sin(a) * 0.8, 0, -a, 0));
      }
      mb.cyl(red, 0.63, 0.63, 0.3, T(0, 3.2, 0), 24);
      mb.sphere(M.glass(0x7fc8ff), 0.22, T(0, 3.9, 0.55), 12, 8);
      mb.torus(M.chrome(), 0.22, 0.04, T(0, 3.9, 0.57), 8, 16);
      break;
    }
    case 'pumpkins': {
      const orange = M.plastic(0xe8761a, 0.55);
      for (let i = 0; i < 4; i++) {
        const s = rng.range(0.35, 0.7);
        const x = rng.range(-1, 1);
        const z = rng.range(-1, 1);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          mb.sphere(orange, s * 0.55, T(x + Math.cos(a) * s * 0.35, s * 0.5, z + Math.sin(a) * s * 0.35, 0, 0, 0, 0.7, 1, 0.7), 10, 8);
        }
        mb.cyl(M.plastic(0x4a6a2a), 0.05, 0.07, 0.25, T(x, s * 1.05, z, 0.2, 0, 0.2), 6);
        if (i === 0) {
          // carved face glows at night
          mb.box(M.neon(0xffa030, 2.5), 0.12, 0.1, 0.02, T(x - 0.15, s * 0.6, z + s * 0.62));
          mb.box(M.neon(0xffa030, 2.5), 0.12, 0.1, 0.02, T(x + 0.15, s * 0.6, z + s * 0.62));
          mb.box(M.neon(0xffa030, 2.5), 0.35, 0.08, 0.02, T(x, s * 0.35, z + s * 0.62));
        }
      }
      break;
    }
    case 'tiki': {
      const wood = M.wood(0x7a5030, 1, 2);
      for (const [x, z] of [[-0.7, -0.5], [0.6, 0.4], [-0.2, 0.9]]) {
        mb.cyl(wood, 0.07, 0.09, 2.2, T(x, 1.1, z), 8);
        mb.lathe(M.plastic(0x3a2a1a), [[0, 0], [0.16, 0.05], [0.2, 0.25], [0, 0.25]], T(x, 2.2, z), 10);
        mb.lathe(M.neon(0xff8a20, 4), [[0, 0], [0.14, 0.05], [0.08, 0.35], [0, 0.5]], T(x, 2.42, z), 8);
      }
      break;
    }
    case 'crystalfountain': {
      const glass = new THREE.MeshPhysicalMaterial({ color: 0xbfe8ff, roughness: 0.05, metalness: 0, transmission: 0.6, thickness: 0.5, transparent: true, opacity: 0.85, emissive: new THREE.Color(0x3a9aff), emissiveIntensity: 0.4 });
      mb.lathe(M.stone(0xf4f0ff), [[0, 0], [3.4, 0], [3.5, 0.6], [3.25, 0.6], [3.2, 0.25], [0, 0.25]], T(), 40);
      const pool = new THREE.Mesh(new THREE.CircleGeometry(3.22, 40), M.water());
      pool.rotation.x = -Math.PI / 2;
      pool.position.y = 0.5;
      root.add(pool);
      const crystals = new THREE.Group();
      for (let i = 0; i < 9; i++) {
        const h = rng.range(1.2, 3.5);
        const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.4, 0), glass);
        c.scale.set(0.6, h, 0.6);
        const a = (i / 9) * Math.PI * 2;
        const r = i === 0 ? 0 : rng.range(0.6, 1.4);
        c.position.set(Math.cos(a) * r, 0.5 + h * 0.3, Math.sin(a) * r);
        c.rotation.set(rng.range(-0.2, 0.2), rng.range(0, 6), rng.range(-0.2, 0.2));
        crystals.add(c);
      }
      root.add(crystals);
      bulbRing(mb, 0, 0.62, 0, 3.4, 40, 0.06, 0x9ad8ff);
      const jet = fountainJets(root, V3(0, 0.5, 0), 2.6, 12, 1.4);
      update = (t) => {
        jet(t);
        glass.emissiveIntensity = 0.4 + Math.sin(t * 1.5) * 0.25;
        crystals.rotation.y = t * 0.1;
      };
      break;
    }
    case 'archway': {
      const iron = M.paint(0x2a3a2a, 0.5, 0.6);
      const g = mb.g(iron);
      for (const s of [-1, 1]) g.cylinder(V3(s * 1.4, 0, 0), V3(s * 1.4, 2.4, 0), 0.06, 8);
      let prev = V3(-1.4, 2.4, 0);
      for (let i = 1; i <= 16; i++) {
        const a = Math.PI - (i / 16) * Math.PI;
        const p = V3(Math.cos(a) * 1.4, 2.4 + Math.sin(a) * 1.0, 0);
        g.cylinder(prev, p, 0.06, 6, false);
        prev = p;
      }
      // roses
      for (let i = 0; i < 70; i++) {
        const t = rng.next();
        let p: THREE.Vector3;
        if (t < 0.35) p = V3(-1.4 + rng.range(-0.15, 0.15), rng.range(0.2, 2.4), rng.range(-0.15, 0.15));
        else if (t < 0.7) p = V3(1.4 + rng.range(-0.15, 0.15), rng.range(0.2, 2.4), rng.range(-0.15, 0.15));
        else {
          const a = rng.range(0, Math.PI);
          p = V3(Math.cos(a) * 1.4, 2.4 + Math.sin(a) * 1.0 + rng.range(-0.1, 0.1), rng.range(-0.15, 0.15));
        }
        if (rng.chance(0.35)) mb.sphere(M.plastic([0xd8283a, 0xff8ac0, 0xffffff][i % 3], 0.6), 0.08, T(p.x, p.y, p.z), 6, 5);
        else mb.sphere(M.plastic(0x3e7a2e, 0.85), 0.12, T(p.x, p.y, p.z, 0, 0, 0, 1, 0.7, 1), 6, 4);
      }
      break;
    }
    default:
      mb.box(M.plastic(0xff00ff), 1, 1, 1, T(0, 0.5, 0));
  }
  const built = mb.build(defId);
  root.add(built);
  return { root, update };
}

// ------------------------------------------------------------------ fences

/** Fence segment along +X from x=0..TILE at the given edge; returns parts */
const SPIKE = new THREE.ConeGeometry(0.032, 0.1, 4, 1, true);

export function fenceSegment(type: number, mb: ModelBuilder, a: THREE.Vector3, b: THREE.Vector3, ga: number, gb: number) {
  const dir = b.clone().sub(a);
  const len = dir.length();
  dir.normalize();
  const nrm = V3(-dir.z, 0, dir.x);
  const yaw = Math.atan2(dir.x, dir.z) - Math.PI / 2;
  const at = (t: number) => a.clone().lerp(b, t);
  const gy = (t: number) => ga + (gb - ga) * t;
  switch (type) {
    case 1: {
      // white picket
      const white = M.paint(0xf4f1ea, 0.6, 0.05);
      for (const t of [0, 0.5, 1]) {
        const p = at(t);
        mb.box(white, 0.1, 1.1, 0.1, T(p.x, gy(t) + 0.55, p.z, 0, yaw, 0));
      }
      for (const h of [0.35, 0.8]) {
        const p = at(0.5);
        mb.box(white, len, 0.07, 0.04, T(p.x, (ga + gb) / 2 + h, p.z + 0, 0, yaw, 0).multiply(T(0, 0, 0.06)));
      }
      const n = Math.round(len / 0.22);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const p = at(t).addScaledVector(nrm, 0.08);
        mb.box(white, 0.09, 0.85, 0.025, T(p.x, gy(t) + 0.45, p.z, 0, yaw, 0));
        mb.box(white, 0.064, 0.064, 0.025, T(p.x, gy(t) + 0.9, p.z, 0, yaw, Math.PI / 4));
      }
      break;
    }
    case 2:
    case 6: {
      // iron railing (6 = park boundary, taller)
      const iron = M.paint(type === 6 ? 0x1f2b26 : 0x22282e, 0.45, 0.8);
      const H = type === 6 ? 1.8 : 1.1;
      for (const t of [0, 1]) {
        const p = at(t);
        mb.box(type === 6 ? M.stone(0xd6d0c4) : iron, 0.16, H + 0.1, 0.16, T(p.x, gy(t) + (H + 0.1) / 2, p.z, 0, yaw, 0));
        if (type === 6) mb.sphere(M.paint(0xd8b050, 0.3, 0.9), 0.1, T(p.x, gy(t) + H + 0.2, p.z), 7, 5);
      }
      for (const h of [0.15, H - 0.1]) mb.rod(iron, V3(a.x, ga + h, a.z), V3(b.x, gb + h, b.z), 0.025, 6);
      // pickets are only ~3 cm thick: a 3-sided bar and 4-sided spike read the same as
      // round ones at any camera distance, for under half the triangles
      const n = Math.round(len / 0.16);
      for (let i = 1; i < n; i++) {
        const t = i / n;
        const p = at(t);
        mb.rod(iron, V3(p.x, gy(t) + 0.05, p.z), V3(p.x, gy(t) + H, p.z), 0.015, 3);
        mb.geo(iron, SPIKE, T(p.x, gy(t) + H + 0.05, p.z, 0, yaw, 0));
      }
      break;
    }
    case 3:
    case 4: {
      const mat = type === 3 ? M.tex('brick', 0xffffff, len / 4, 0.35) : M.tex('rock', 0xc8c0b0, len / 3, 0.3);
      const p = at(0.5);
      const h = type === 3 ? 1.2 : 1.0;
      mb.box(mat, len + 0.3, h, 0.35, T(p.x, (ga + gb) / 2 + h / 2 - 0.1, p.z, 0, yaw, 0));
      mb.box(M.stone(0xd8d2c6), len + 0.4, 0.1, 0.45, T(p.x, (ga + gb) / 2 + h - 0.05, p.z, 0, yaw, 0));
      break;
    }
    case 5: {
      const hedge = M.plastic(0x3a6a2c, 0.95);
      const n = Math.round(len / 0.5);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const p = at(t);
        mb.sphere(hedge, 0.55, T(p.x, gy(t) + 0.55, p.z, 0, 0, 0, 1, 1.15, 0.8), 8, 6);
      }
      break;
    }
  }
  void TILE;
}

// ------------------------------------------------------------------ gates

export function buildParkGate(name: string): THREE.Group {
  const mb = new ModelBuilder();
  const stone = M.stone(0xe8e0d0, 1, 2);
  const brick = M.tex('brick', 0xffffff, 0.5, 1.5);
  for (const s of [-1, 1]) {
    mb.box(stone, 1.4, 0.4, 1.4, T(s * 2.6, 0.2, 0), 0.04);
    mb.box(brick, 1.1, 5.2, 1.1, T(s * 2.6, 3, 0));
    mb.box(stone, 1.35, 0.3, 1.35, T(s * 2.6, 5.7, 0), 0.04);
    mb.lathe(M.paint(0xd8b050, 0.3, 0.9), [[0, 0], [0.5, 0], [0.55, 0.2], [0.2, 0.9], [0.06, 1.3], [0, 1.4]], T(s * 2.6, 5.85, 0), 16);
    // ticket booth windows
    mb.box(M.glass(0x88b8d8), 0.04, 1, 0.7, T(s * 2.6 + s * 0.56, 1.6, 0));
  }
  // arch
  const arch = mb.g(M.paint(0x2a3a5a, 0.45, 0.6));
  let prev = V3(-2.1, 5.2, 0);
  for (let i = 1; i <= 20; i++) {
    const a = Math.PI - (i / 20) * Math.PI;
    const p = V3(Math.cos(a) * 2.1, 5.2 + Math.sin(a) * 1.4, 0);
    arch.cylinder(prev, p, 0.12, 8, false);
    prev = p;
  }
  const curve: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const a = Math.PI - (i / 20) * Math.PI;
    curve.push(V3(Math.cos(a) * 2.1, 5.2 + Math.sin(a) * 1.4 + 0.15, 0.13));
  }
  bulbs(mb, curve, 0.3, 0.07, 0xfff0b0);
  const g = mb.build('gate');
  const sign = signBoard(name.toUpperCase(), 4.4, 0.9, { bg: '#1e3a6a', fg: '#ffe9a8', border: '#e7c66a', bulbs: true });
  sign.position.set(0, 4.7, 0.15);
  g.add(sign);
  // flags
  const fb = new ModelBuilder();
  flagPole(fb, -2.6, 0, 8.6, 0xe74c3c);
  flagPole(fb, 2.6, 0, 8.6, 0x3498db);
  g.add(fb.build());
  return g;
}

export function buildRidePortal(kind: 'entrance' | 'exit', color: number, label: string): THREE.Group {
  const mb = new ModelBuilder();
  const frame = M.paint(color, 0.45, 0.5);
  const dark = M.paint(0x2a2f3a, 0.5, 0.5);
  for (const s of [-1, 1]) {
    mb.box(dark, 0.35, 0.25, 0.35, T(s * 1.5, 0.12, 0), 0.03);
    mb.cyl(frame, 0.12, 0.14, 3.2, T(s * 1.5, 1.85, 0), 12);
    mb.sphere(M.paint(0xf2c94c, 0.3, 0.9), 0.17, T(s * 1.5, 3.55, 0), 10, 8);
  }
  mb.box(frame, 3.4, 0.22, 0.22, T(0, 3.25, 0), 0.04);
  bulbs(mb, [V3(-1.6, 3.4, 0.14), V3(1.6, 3.4, 0.14)], 0.32, 0.06, kind === 'entrance' ? 0xfff0b0 : 0xb0ffd0);
  const g = mb.build(kind);
  const sign = signBoard(label, 2.6, 0.55, { bg: kind === 'entrance' ? '#1d4a2a' : '#4a1d1d', fg: '#ffffff', border: '#f2c94c' });
  sign.position.set(0, 2.75, 0);
  g.add(sign);
  // turnstile for entrance
  if (kind === 'entrance') {
    const tb = new ModelBuilder();
    tb.box(M.brushed(), 0.25, 1, 0.5, T(0.45, 0.5, 0), 0.04);
    for (let i = 0; i < 3; i++) tb.rod(M.chrome(), V3(0.3, 0.9, 0), V3(0.3 - Math.cos((i / 3) * 6.28) * 0.5, 0.9 + Math.sin((i / 3) * 6.28) * 0.3, Math.sin((i / 3) * 6.28) * 0.2), 0.025, 6);
    g.add(tb.build());
  }
  return g;
}

export { coneRoof, WaterNormal };
