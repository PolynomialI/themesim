/**
 * Shop & facility models. All face +Z (counter side) at rotation 0; origin at footprint center.
 */
import * as THREE from 'three';
import { ModelBuilder, T, V3, awning, signBoard, bulbs, hipRoof } from './kit';
import { M } from '../assets';
import type { ModelInstance } from './props';

interface StallOpts {
  wall: number;
  trim: number;
  awningA: string;
  awningB: string;
  sign: string;
  signBg: string;
  prop?: (mb: ModelBuilder, y: number) => void;
  counter?: (mb: ModelBuilder) => void;
  round?: boolean;
}

function stall(o: StallOpts): THREE.Group {
  const mb = new ModelBuilder();
  const wall = M.paint(o.wall, 0.6, 0.1);
  const trim = M.paint(o.trim, 0.45, 0.3);
  const planks = M.planks(new THREE.Color(o.wall).lerp(new THREE.Color(0xffffff), 0.5).getHex(), 1, 1);
  // base platform
  mb.box(M.stone(0xcfc8bc), 3.3, 0.25, 3.0, T(0, 0.125, -0.2), 0.04);
  // back and side walls (wood paneled)
  mb.box(planks, 3.0, 2.6, 0.12, T(0, 1.55, -1.6));
  mb.box(planks, 0.12, 2.6, 2.7, T(-1.45, 1.55, -0.3));
  mb.box(planks, 0.12, 2.6, 2.7, T(1.45, 1.55, -0.3));
  // corner posts
  for (const x of [-1.45, 1.45]) for (const z of [-1.6, 1.0]) mb.box(trim, 0.2, 2.9, 0.2, T(x, 1.45, z), 0.03);
  // counter
  mb.box(wall, 2.8, 1.05, 0.5, T(0, 0.775, 0.85), 0.03);
  mb.box(M.stone(0xf2efe8), 3.0, 0.08, 0.7, T(0, 1.34, 0.9), 0.02);
  // inside: shelves and back counter
  mb.box(M.brushed(0xc8ccd0), 2.6, 0.9, 0.5, T(0, 0.7, -1.25));
  mb.box(planks, 2.6, 0.05, 0.35, T(0, 2.05, -1.42));
  mb.box(planks, 2.6, 0.05, 0.35, T(0, 2.45, -1.42));
  for (let i = 0; i < 8; i++) mb.box(M.plastic([0xe74c3c, 0xf1c40f, 0x3498db, 0x2ecc71][i % 4], 0.4), 0.18, 0.28, 0.18, T(-1.1 + i * 0.31, 2.22, -1.42));
  // roof
  mb.box(trim, 3.3, 0.18, 3.0, T(0, 2.95, -0.3), 0.04);
  mb.box(wall, 3.1, 0.25, 2.8, T(0, 3.15, -0.3));
  // awning over the counter
  awning(mb, M.fabric(o.awningA, o.awningB, 8), 3.4, 1.3, 2.85, 2.35, 1.0, 7);
  // menu boards
  mb.box(M.paint(0x24302a, 0.8, 0), 0.9, 0.6, 0.04, T(-0.75, 2.2, -1.52));
  o.counter?.(mb);
  // bulbs along roof edge
  bulbs(mb, [V3(-1.6, 3.05, 1.12), V3(1.6, 3.05, 1.12)], 0.32, 0.05);
  const g = mb.build('stall');
  const sign = signBoard(o.sign, 2.8, 0.7, { bg: o.signBg, fg: '#fff7de', border: '#f6d36a', bulbs: true });
  sign.position.set(0, 3.75, 0.95);
  g.add(sign);
  if (o.prop) {
    const pb = new ModelBuilder();
    o.prop(pb, 3.3);
    g.add(pb.build('prop'));
  }
  return g;
}

// ------------------------------------------------------------------ roof props

function burgerProp(mb: ModelBuilder, y: number) {
  const y0 = y + 0.1;
  mb.lathe(M.plastic(0xd8963a, 0.5), [[0, 0], [0.8, 0], [0.85, 0.12], [0, 0.18]], T(0, y0, -0.6), 24);
  mb.cyl(M.plastic(0x5a3018, 0.6), 0.88, 0.88, 0.22, T(0, y0 + 0.28, -0.6), 24);
  mb.cyl(M.plastic(0xf2c430, 0.4), 0.95, 0.9, 0.05, T(0, y0 + 0.42, -0.6), 8);
  mb.cyl(M.plastic(0x5fae3a, 0.6), 0.97, 0.97, 0.06, T(0, y0 + 0.47, -0.6), 16);
  mb.cyl(M.plastic(0xd83a2a, 0.5), 0.8, 0.8, 0.07, T(0, y0 + 0.53, -0.6), 16);
  mb.lathe(M.plastic(0xe0a040, 0.45), [[0.85, 0], [0.85, 0.15], [0.7, 0.5], [0.4, 0.7], [0, 0.76]], T(0, y0 + 0.57, -0.6), 24);
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4;
    const r = 0.25 + (i % 3) * 0.17;
    mb.sphere(M.plastic(0xfff2c0, 0.5), 0.04, T(Math.cos(a) * r, y0 + 1.15 + (0.6 - r) * 0.2, -0.6 + Math.sin(a) * r, 0, 0, 0, 1, 0.5, 1.6), 5, 4);
  }
}

function pizzaProp(mb: ModelBuilder, y: number) {
  const g = new THREE.CylinderGeometry(1.1, 1.1, 0.12, 3, 1, false, 0, Math.PI / 3);
  mb.geo(M.plastic(0xf0b43a, 0.6), g, T(0, y + 0.9, -0.4, Math.PI / 2 - 0.4, 0, 0));
  for (let i = 0; i < 5; i++) mb.cyl(M.plastic(0xc0301a, 0.5), 0.1, 0.1, 0.04, T(-0.15 + (i % 2) * 0.3, y + 0.6 + i * 0.12, -0.25 + i * 0.03, Math.PI / 2 - 0.4, 0, 0), 12);
  mb.box(M.paint(0x6a4a2a), 0.12, 0.9, 0.12, T(0, y + 0.45, -0.5));
}

function hotdogProp(mb: ModelBuilder, y: number) {
  mb.geo(M.plastic(0xe0a050, 0.5), new THREE.CapsuleGeometry(0.4, 1.6, 6, 14), T(0, y + 0.55, -0.6, 0, 0, Math.PI / 2, 1, 1, 0.8));
  mb.geo(M.plastic(0xb04020, 0.45), new THREE.CapsuleGeometry(0.22, 1.9, 6, 12), T(0, y + 0.85, -0.6, 0, 0, Math.PI / 2));
  const g = mb.g(M.plastic(0xf0d020, 0.4));
  let prev = V3(-0.9, y + 1.08, -0.6);
  for (let i = 1; i <= 24; i++) {
    const t = i / 24;
    const p = V3(-0.9 + t * 1.8, y + 1.08 + Math.sin(t * Math.PI * 6) * 0.04, -0.6 + Math.sin(t * Math.PI * 8) * 0.08);
    g.cylinder(prev, p, 0.035, 5, false);
    prev = p;
  }
}

function friesProp(mb: ModelBuilder, y: number) {
  mb.lathe(M.plastic(0xd8283a, 0.5), [[0, 0], [0.5, 0], [0.7, 1.0], [0, 1.0]], T(0, y, -0.6), 4);
  for (let i = 0; i < 16; i++) {
    const x = ((i * 37) % 10) / 10 - 0.5;
    const z = ((i * 53) % 10) / 10 - 0.5;
    mb.box(M.plastic(0xf5cc4a, 0.6), 0.1, 0.7 + (i % 4) * 0.12, 0.1, T(x * 0.8, y + 1.0, -0.6 + z * 0.6, x * 0.3, 0, z * 0.3));
  }
}

function iceCreamProp(mb: ModelBuilder, y: number) {
  mb.geo(M.plastic(0xd8a050, 0.6), new THREE.ConeGeometry(0.45, 1.3, 20), T(0, y + 0.65, -0.6, Math.PI, 0, 0));
  mb.sphere(M.plastic(0xffc8de, 0.4), 0.52, T(0, y + 1.45, -0.6), 18, 14);
  mb.sphere(M.plastic(0xfff3d6, 0.4), 0.42, T(0, y + 1.9, -0.6), 16, 12);
  mb.sphere(M.plastic(0xd8283a, 0.3), 0.12, T(0, y + 2.35, -0.6), 10, 8);
}

function candyProp(mb: ModelBuilder, y: number) {
  mb.cyl(M.paint(0xf2f2f2), 0.05, 0.05, 1.4, T(0, y + 0.7, -0.6), 8);
  for (let i = 0; i < 10; i++) mb.sphere(M.plastic(0xff9ad0, 0.9), 0.4 + (i % 3) * 0.08, T(((i * 7) % 5) / 5 - 0.4, y + 1.6 + ((i * 3) % 4) * 0.12, -0.6 + ((i * 11) % 5) / 8 - 0.3), 10, 8);
}

function drinkProp(mb: ModelBuilder, y: number) {
  mb.lathe(M.plastic(0xd83a3a, 0.35), [[0, 0], [0.45, 0], [0.6, 1.4], [0.62, 1.45], [0, 1.45]], T(0, y, -0.6), 24);
  mb.lathe(M.plastic(0xf2f2f2, 0.35), [[0, 0], [0.64, 0], [0.64, 0.12], [0, 0.18]], T(0, y + 1.45, -0.6), 24);
  mb.rod(M.plastic(0xf2c94c), V3(0.1, y + 1.5, -0.6), V3(0.35, y + 2.3, -0.5), 0.05, 8);
  mb.box(M.plastic(0xffffff, 0.3), 1.0, 0.25, 0.02, T(0, y + 0.8, -0.04, 0, 0, 0.1));
}

function coffeeProp(mb: ModelBuilder, y: number) {
  mb.lathe(M.plastic(0xf4efe6, 0.3), [[0, 0], [0.5, 0], [0.62, 0.9], [0, 0.9]], T(0, y, -0.6), 24);
  mb.torus(M.plastic(0xf4efe6, 0.3), 0.25, 0.06, T(0.6, y + 0.5, -0.6, 0, 0, Math.PI / 2), 8, 16);
  mb.cyl(M.plastic(0x5a3420, 0.2), 0.58, 0.58, 0.02, T(0, y + 0.86, -0.6), 20);
  for (let i = 0; i < 3; i++) mb.sphere(M.glass(0xffffff), 0.12 + i * 0.03, T(-0.1 + i * 0.1, y + 1.2 + i * 0.25, -0.6), 8, 6);
}

function balloonProp(mb: ModelBuilder, y: number) {
  const cols = [0xe74c3c, 0x3498db, 0xf1c40f, 0x2ecc71, 0x9b59b6, 0xff7eb6, 0xe67e22];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = i === 0 ? 0 : 0.6;
    const top = V3(Math.cos(a) * r, y + 1.7 + (i % 3) * 0.25, -0.6 + Math.sin(a) * r);
    mb.rod(M.plastic(0xffffff), V3(0, y + 0.1, -0.6), top, 0.008, 3);
    mb.sphere(M.plastic(cols[i % cols.length], 0.2), 0.32, T(top.x, top.y + 0.3, top.z, 0, 0, 0, 1, 1.2, 1), 14, 10);
  }
}

function hatProp(mb: ModelBuilder, y: number) {
  mb.cyl(M.plastic(0xf0e0a0, 0.7), 1.1, 1.1, 0.06, T(0, y + 0.1, -0.6), 28);
  mb.lathe(M.plastic(0xf0e0a0, 0.7), [[0, 0], [0.6, 0], [0.62, 0.35], [0.5, 0.55], [0, 0.58]], T(0, y + 0.12, -0.6), 24);
  mb.cyl(M.plastic(0xd8283a, 0.5), 0.625, 0.625, 0.12, T(0, y + 0.22, -0.6), 24);
}

// ------------------------------------------------------------------ buildings

function restroom(): THREE.Group {
  const mb = new ModelBuilder();
  const wall = M.paint(0x7ab0d8, 0.6, 0.1);
  mb.box(M.stone(0xcfc8bc), 3.4, 0.25, 3.4, T(0, 0.125, 0), 0.04);
  mb.box(M.tex('brick', 0xdde8f0, 1, 1), 3.0, 2.8, 3.0, T(0, 1.65, 0));
  hipRoof(mb, M.tex('slate', 0xffffff, 1, 1), 3.0, 3.0, 3.05, 1.3, 0.3);
  for (const s of [-1, 1]) {
    mb.box(M.paint(s < 0 ? 0x3a6ad8 : 0xd83a7a, 0.5, 0.2), 0.9, 2.0, 0.08, T(s * 0.75, 1.25, 1.52));
    mb.box(M.brushed(), 0.08, 0.08, 0.1, T(s * 0.75 + s * -0.3, 1.25, 1.58));
  }
  mb.box(wall, 3.1, 0.2, 3.1, T(0, 3.0, 0));
  const g = mb.build('restroom');
  const sign = signBoard('RESTROOMS', 2.2, 0.45, { bg: '#2a5a8a', fg: '#ffffff', border: '#d8e8f8' });
  sign.position.set(0, 2.62, 1.56);
  g.add(sign);
  return g;
}

function firstAid(): THREE.Group {
  const mb = new ModelBuilder();
  mb.box(M.stone(0xcfc8bc), 3.4, 0.25, 3.4, T(0, 0.125, 0), 0.04);
  mb.box(M.paint(0xf4f4f4, 0.6, 0.05), 3.0, 2.9, 3.0, T(0, 1.7, 0));
  mb.box(M.paint(0xd83a3a, 0.5, 0.1), 3.1, 0.3, 3.1, T(0, 3.25, 0));
  mb.box(M.paint(0xf4f4f4), 2.0, 0.25, 2.0, T(0, 3.5, 0));
  mb.box(M.glass(0x9fc8e0), 1.2, 1.8, 0.06, T(0, 1.2, 1.52));
  // cross
  mb.box(M.neon(0xff3030, 2.5), 0.9, 0.28, 0.06, T(0, 2.55, 1.53));
  mb.box(M.neon(0xff3030, 2.5), 0.28, 0.9, 0.06, T(0, 2.55, 1.53));
  mb.box(M.neon(0xff3030, 2.5), 0.7, 0.2, 0.7, T(0, 3.8, 0));
  mb.box(M.neon(0xff3030, 2.5), 0.2, 0.7, 0.7, T(0, 3.8, 0));
  return mb.build('firstaid');
}

function atm(): THREE.Group {
  const mb = new ModelBuilder();
  mb.box(M.stone(0xcfc8bc), 2.0, 0.2, 2.0, T(0, 0.1, 0), 0.04);
  mb.box(M.paint(0x2a4a7a, 0.4, 0.5), 1.2, 2.1, 0.8, T(0, 1.25, 0), 0.05);
  mb.box(M.paint(0x1a1f2a, 0.3, 0.3), 1.0, 0.7, 0.05, T(0, 1.6, 0.41));
  mb.box(M.neon(0x6ad0ff, 1.5), 0.7, 0.45, 0.02, T(0, 1.65, 0.44));
  mb.box(M.brushed(), 0.8, 0.25, 0.25, T(0, 1.1, 0.48));
  mb.box(M.paint(0xf2c94c, 0.4, 0.5), 1.4, 0.35, 1.0, T(0, 2.45, 0.05), 0.05);
  const g = mb.build('atm');
  const sign = signBoard('ATM', 1.0, 0.28, { bg: '#f2c94c', fg: '#1a2a4a', border: '#1a2a4a' });
  sign.position.set(0, 2.45, 0.56);
  g.add(sign);
  return g;
}

function infoKiosk(): THREE.Group {
  const mb = new ModelBuilder();
  mb.cyl(M.stone(0xcfc8bc), 1.7, 1.75, 0.25, T(0, 0.125, 0), 24);
  mb.cyl(M.paint(0x2f7a5a, 0.6, 0.1), 1.3, 1.3, 1.1, T(0, 0.8, 0), 24);
  mb.cyl(M.stone(0xf2efe8), 1.42, 1.42, 0.08, T(0, 1.38, 0), 24);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    mb.cyl(M.paint(0xf2f2f2), 0.06, 0.06, 1.5, T(Math.cos(a) * 1.25, 2.15, Math.sin(a) * 1.25), 8);
  }
  mb.lathe(M.fabric('#2f7a5a', '#f2f2ea', 12), [[1.8, 0], [1.2, 0.5], [0.3, 1.1], [0, 1.2]], T(0, 2.9, 0), 12);
  // umbrellas on display
  for (let i = 0; i < 3; i++) {
    const x = -0.6 + i * 0.6;
    mb.rod(M.paint(0x333333), V3(x, 1.4, 0.9), V3(x, 2.3, 0.9), 0.02, 4);
    mb.geo(M.plastic([0x3060c0, 0xd83a3a, 0xf1c40f][i], 0.5), new THREE.ConeGeometry(0.4, 0.25, 8, 1, true), T(x, 2.4, 0.9));
  }
  // map rack
  mb.box(M.paint(0xf0f0e0), 0.6, 0.4, 0.05, T(0, 1.7, 1.33, -0.3, 0, 0));
  const g = mb.build('info');
  const sign = signBoard('INFO', 1.4, 0.4, { bg: '#2f7a5a', fg: '#ffffff', border: '#f2f2ea' });
  sign.position.set(0, 3.0, 1.35);
  g.add(sign);
  return g;
}

function souvenir(): THREE.Group {
  const mb = new ModelBuilder();
  const S = 7.4;
  mb.box(M.stone(0xcfc8bc), S, 0.3, S, T(0, 0.15, 0), 0.05);
  mb.box(M.tex('brick', 0xf0e0d0, 2, 1), S - 1, 3.6, S - 1.6, T(0, 2.1, -0.5));
  // shop windows
  for (const x of [-2.2, 2.2]) {
    mb.box(M.glass(0xa8d0e8), 1.6, 1.8, 0.06, T(x, 1.7, 2.32));
    mb.box(M.paint(0x6a2a4a, 0.5, 0.3), 1.75, 0.12, 0.2, T(x, 2.66, 2.3));
    for (let k = 0; k < 4; k++) mb.sphere(M.plastic([0xc08050, 0xe8e0d0, 0x9a6a4a, 0xd8a8c0][k], 0.8), 0.18, T(x - 0.5 + k * 0.33, 1.0, 2.0), 10, 8);
  }
  mb.box(M.paint(0x6a2a4a, 0.5, 0.3), 1.4, 2.4, 0.1, T(0, 1.5, 2.33));
  mb.box(M.glass(0xa8d0e8), 1.1, 2.0, 0.06, T(0, 1.4, 2.4));
  hipRoof(mb, M.tex('shingles', 0x8a3a5a, 2, 2), S - 1, S - 1.6, 3.9, 2.0, 0.45);
  awning(mb, M.fabric('#8a3a6a', '#f6eee0', 10), S - 0.6, 1.1, 3.4, 2.9, 2.35, 10);
  bulbs(mb, [V3(-3.3, 3.6, 2.4), V3(3.3, 3.6, 2.4)], 0.35, 0.06);
  const g = mb.build('souvenir');
  const sign = signBoard('SOUVENIRS', 4, 0.8, { bg: '#5a1d3e', fg: '#ffe9c8', border: '#f6d36a', bulbs: true });
  sign.position.set(0, 4.35, 2.2);
  g.add(sign);
  // giant plush bear on roof
  const pb = new ModelBuilder();
  const fur = M.plastic(0xb07848, 0.95);
  pb.sphere(fur, 0.9, T(0, 6.6, -1.2), 16, 12);
  pb.sphere(fur, 0.65, T(0, 7.75, -1.2), 16, 12);
  for (const s of [-1, 1]) {
    pb.sphere(fur, 0.25, T(s * 0.5, 8.3, -1.2), 10, 8);
    pb.sphere(fur, 0.3, T(s * 0.85, 6.8, -0.9), 10, 8);
    pb.sphere(M.plastic(0x1a1a1a, 0.2), 0.06, T(s * 0.22, 7.85, -0.6), 6, 5);
  }
  pb.sphere(M.plastic(0xe8c8a0, 0.9), 0.25, T(0, 7.6, -0.65), 10, 8);
  pb.sphere(M.plastic(0x2a1a1a, 0.3), 0.08, T(0, 7.68, -0.42), 6, 5);
  g.add(pb.build());
  return g;
}

export function buildShop(defId: string): ModelInstance {
  let g: THREE.Group;
  switch (defId) {
    case 'burger':
      g = stall({ wall: 0xc8452e, trim: 0x5a2a18, awningA: '#d83a2a', awningB: '#f6efe0', sign: 'BURGERS', signBg: '#8a2a14', prop: burgerProp });
      break;
    case 'pizza':
      g = stall({ wall: 0x2f8a4a, trim: 0x1a4a2a, awningA: '#2f8a4a', awningB: '#f6efe0', sign: 'PIZZA', signBg: '#a8281e', prop: pizzaProp });
      break;
    case 'hotdog':
      g = stall({ wall: 0xe8a020, trim: 0x6a3a10, awningA: '#e8a020', awningB: '#d83a2a', sign: 'HOT DOGS', signBg: '#6a3a10', prop: hotdogProp });
      break;
    case 'fries':
      g = stall({ wall: 0xd8283a, trim: 0x7a1a20, awningA: '#f5cc4a', awningB: '#d8283a', sign: 'FRIES', signBg: '#7a1a20', prop: friesProp });
      break;
    case 'popcorn':
      g = stall({ wall: 0xd83a3a, trim: 0x3a1a1a, awningA: '#d83a3a', awningB: '#fff2c0', sign: 'POPCORN', signBg: '#3a1a1a', prop: (mb, y) => {
        mb.lathe(M.fabric('#d83a3a', '#ffffff', 8), [[0, 0], [0.5, 0], [0.7, 1.2], [0, 1.2]], T(0, y, -0.6), 16);
        for (let i = 0; i < 24; i++) mb.sphere(M.plastic(0xfff2c0, 0.8), 0.14, T(((i * 7) % 11) / 11 - 0.5, y + 1.25 + ((i * 3) % 5) * 0.06, -0.6 + ((i * 13) % 9) / 9 - 0.45), 6, 5);
      } });
      break;
    case 'icecream':
      g = stall({ wall: 0xf5c8de, trim: 0x8a4a6a, awningA: '#ff8ac0', awningB: '#ffffff', sign: 'ICE CREAM', signBg: '#a83a72', prop: iceCreamProp });
      break;
    case 'cottoncandy':
      g = stall({ wall: 0xb88ae8, trim: 0x4a2a6a, awningA: '#ff9ad0', awningB: '#b88ae8', sign: 'CANDY', signBg: '#5a2a8a', prop: candyProp });
      break;
    case 'drinks':
      g = stall({ wall: 0x2f6ad8, trim: 0x1a2a5a, awningA: '#2f6ad8', awningB: '#ffffff', sign: 'DRINKS', signBg: '#1a2a6a', prop: drinkProp });
      break;
    case 'coffee':
      g = stall({ wall: 0x6a4030, trim: 0x2a1a10, awningA: '#6a4030', awningB: '#e8d8c0', sign: 'COFFEE', signBg: '#2a1a10', prop: coffeeProp });
      break;
    case 'balloons':
      g = stall({ wall: 0xf2c94c, trim: 0x6a4a10, awningA: '#3a8ae8', awningB: '#f2c94c', sign: 'BALLOONS', signBg: '#2a4a8a', prop: balloonProp });
      break;
    case 'hats':
      g = stall({ wall: 0x3fa89a, trim: 0x1a4a44, awningA: '#3fa89a', awningB: '#f0e0a0', sign: 'HATS', signBg: '#1a4a44', prop: hatProp });
      break;
    case 'souvenir':
      g = souvenir();
      break;
    case 'info':
      g = infoKiosk();
      break;
    case 'restroom':
      g = restroom();
      break;
    case 'firstaid':
      g = firstAid();
      break;
    case 'atm':
      g = atm();
      break;
    default:
      g = stall({ wall: 0x888888, trim: 0x444444, awningA: '#888888', awningB: '#ffffff', sign: defId.toUpperCase(), signBg: '#333333' });
  }
  return { root: g };
}
