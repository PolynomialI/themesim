/**
 * Shared texture and material library. Textures are generated once at startup (with progress),
 * materials are created lazily and cached by key.
 */
import * as THREE from 'three';
import * as TG from './texgen';
import { Noise2D } from '../util/noise';

export const Tex: Record<string, TG.PbrSet> = {};
export const Leaf: Record<string, THREE.Texture> = {};
export let GlowTex: THREE.Texture;
export let WaterNormal: THREE.Texture;
export let MacroNoise: THREE.DataTexture;

type Job = [string, () => void];

export async function generateTextures(size: number, onProgress: (p: number, label: string) => void) {
  const S = size;
  const jobs: Job[] = [
    ['Growing grass', () => (Tex.grass = TG.generatePbr(S, TG.grassSampler(), 1.4))],
    ['Digging dirt', () => (Tex.dirt = TG.generatePbr(S, TG.dirtSampler(), 2))],
    ['Sifting sand', () => (Tex.sand = TG.generatePbr(S, TG.sandSampler(), 1.5))],
    ['Carving rock', () => (Tex.rock = TG.generatePbr(S, TG.rockSampler(), 3))],
    ['Pouring concrete', () => (Tex.concrete = TG.generatePbr(S, TG.concreteSampler(), 2))],
    ['Laying bricks', () => (Tex.brick = TG.generatePbr(S, TG.brickSampler(), 3))],
    ['Laying sandstone', () => (Tex.sandbrick = TG.generatePbr(S, TG.brickSampler([0.72, 0.6, 0.42], [0.8, 0.7, 0.52]), 3))],
    ['Setting cobbles', () => (Tex.cobble = TG.generatePbr(S, TG.cobbleSampler(), 4))],
    ['Cutting boards', () => (Tex.boardwalk = TG.generatePbr(S, TG.planksSampler(), 3))],
    ['Paving asphalt', () => (Tex.asphalt = TG.generatePbr(S, TG.asphaltSampler(), 1.5))],
    ['Rubberizing queues', () => (Tex.queue = TG.generatePbr(S, TG.queueSampler(), 1.5))],
    ['Sanding timber', () => (Tex.wood = TG.generatePbr(S, TG.woodSampler(), 1.5))],
    ['Sawing planks', () => (Tex.planks = TG.generatePbr(S, TG.planksSampler([0.55, 0.38, 0.22], 8, 0.04, 0.1), 2))],
    ['Painting steel', () => (Tex.paint = TG.generatePbr(S, TG.paintedMetalSampler(), 0.8))],
    ['Brushing metal', () => (Tex.brushed = TG.generatePbr(S, TG.brushedMetalSampler(), 0.5))],
    ['Tiling roofs', () => (Tex.shingles = TG.generatePbr(S, TG.shinglesSampler(), 3))],
    ['Tiling slate roofs', () => (Tex.slate = TG.generatePbr(S, TG.shinglesSampler([0.28, 0.3, 0.34]), 3))],
    ['Weaving fabric', () => (Tex.fabric = TG.generatePbr(S / 2, TG.fabricSampler(), 1))],
    ['Growing bark', () => (Tex.bark = TG.generatePbr(S / 2, TG.barkSampler(), 3))],
    ['Growing birch bark', () => (Tex.birch = TG.generatePbr(S / 2, TG.barkSampler([0.85, 0.83, 0.78]), 2))],
    ['Polishing marble', () => (Tex.stone = TG.generatePbr(S, TG.stoneSampler(), 1))],
    ['Making ripples', () => {
      const w = TG.generatePbr(S, TG.waterNormalSampler(), 6);
      WaterNormal = w.normalMap;
      w.map.dispose();
      w.roughnessMap.dispose();
    }],
    ['Forging grates', () => (Tex.grating = TG.generatePbr(256, TG.gratingSampler(), 2))],
    ['Painting leaves', () => {
      Leaf.broad = TG.leafCard('broad', 3);
      Leaf.broad2 = TG.leafCard('broad', 8);
      Leaf.maple = TG.leafCard('maple', 5);
      Leaf.needle = TG.leafCard('needle', 11);
      Leaf.blossom = TG.leafCard('blossom', 17);
      Leaf.small = TG.leafCard('small', 23);
      GlowTex = TG.glowTexture();
    }],
    ['Stirring noise', () => (MacroNoise = makeMacroNoise(256))],
  ];
  for (let i = 0; i < jobs.length; i++) {
    onProgress(i / jobs.length, jobs[i][0]);
    await new Promise((r) => setTimeout(r, 0));
    jobs[i][1]();
  }
  onProgress(1, 'Ready');
}

function makeMacroNoise(S: number): THREE.DataTexture {
  // R: low-freq variation, G: mid, B: puddle mask, A: high
  const d = new Uint8Array(S * S * 4);
  const a = new Noise2D(5);
  const b = new Noise2D(6);
  const c = new Noise2D(7);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const v = y / S;
      const i = (y * S + x) * 4;
      d[i] = (a.fbm(u * 4, v * 4, 5, 4) * 0.5 + 0.5) * 255;
      d[i + 1] = (b.fbm(u * 16, v * 16, 4, 16) * 0.5 + 0.5) * 255;
      d[i + 2] = (c.fbm(u * 8, v * 8, 4, 8) * 0.5 + 0.5) * 255;
      d[i + 3] = (a.perlin(u * 64, v * 64, 64) * 0.5 + 0.5) * 255;
    }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------------------ materials

const cache = new Map<string, THREE.Material>();
/** Materials whose emissive intensity follows the day/night "lights on" factor */
export const nightMaterials: { mat: THREE.MeshStandardMaterial; base: number }[] = [];

function cached<T extends THREE.Material>(key: string, make: () => T): T {
  let m = cache.get(key) as T | undefined;
  if (!m) {
    m = make();
    cache.set(key, m);
  }
  return m;
}

function withRepeat(set: TG.PbrSet, rx: number, ry: number): TG.PbrSet {
  if (rx === 1 && ry === 1) return set;
  const clone = (t: THREE.Texture) => {
    const c = t.clone();
    c.repeat.set(rx, ry);
    c.needsUpdate = true;
    return c as THREE.DataTexture;
  };
  return { map: clone(set.map), normalMap: clone(set.normalMap), roughnessMap: clone(set.roughnessMap) };
}

export const M = {
  /** Painted metal in a color */
  paint(color: THREE.ColorRepresentation, rough = 1, metal = 0.35): THREE.MeshStandardMaterial {
    const c = new THREE.Color(color);
    return cached(`paint:${c.getHexString()}:${rough}:${metal}`, () =>
      new THREE.MeshStandardMaterial({
        color: c,
        map: Tex.paint.map,
        normalMap: Tex.paint.normalMap,
        roughnessMap: Tex.paint.roughnessMap,
        roughness: rough,
        metalness: metal,
      }),
    );
  },
  plastic(color: THREE.ColorRepresentation, rough = 0.45): THREE.MeshStandardMaterial {
    const c = new THREE.Color(color);
    return cached(`plastic:${c.getHexString()}:${rough}`, () =>
      new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: 0 }),
    );
  },
  chrome(): THREE.MeshStandardMaterial {
    return cached('chrome', () =>
      new THREE.MeshStandardMaterial({ color: 0xdde3ea, roughness: 0.15, metalness: 1 }),
    );
  },
  brushed(color: THREE.ColorRepresentation = 0xbfc6cc): THREE.MeshStandardMaterial {
    const c = new THREE.Color(color);
    return cached(`brushed:${c.getHexString()}`, () =>
      new THREE.MeshStandardMaterial({
        color: c,
        map: Tex.brushed.map,
        normalMap: Tex.brushed.normalMap,
        roughnessMap: Tex.brushed.roughnessMap,
        roughness: 1,
        metalness: 0.9,
      }),
    );
  },
  wood(tint: THREE.ColorRepresentation = 0xffffff, rx = 1, ry = 1): THREE.MeshStandardMaterial {
    const c = new THREE.Color(tint);
    return cached(`wood:${c.getHexString()}:${rx}:${ry}`, () => {
      const t = withRepeat(Tex.wood, rx, ry);
      return new THREE.MeshStandardMaterial({ color: c, map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1 });
    });
  },
  planks(tint: THREE.ColorRepresentation = 0xffffff, rx = 1, ry = 1): THREE.MeshStandardMaterial {
    const c = new THREE.Color(tint);
    return cached(`planks:${c.getHexString()}:${rx}:${ry}`, () => {
      const t = withRepeat(Tex.planks, rx, ry);
      return new THREE.MeshStandardMaterial({ color: c, map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1 });
    });
  },
  stone(tint: THREE.ColorRepresentation = 0xffffff, rx = 1, ry = 1): THREE.MeshStandardMaterial {
    const c = new THREE.Color(tint);
    return cached(`stone:${c.getHexString()}:${rx}:${ry}`, () => {
      const t = withRepeat(Tex.stone, rx, ry);
      return new THREE.MeshStandardMaterial({ color: c, map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1 });
    });
  },
  tex(name: string, tint: THREE.ColorRepresentation = 0xffffff, rx = 1, ry = 1, metal = 0): THREE.MeshStandardMaterial {
    const c = new THREE.Color(tint);
    return cached(`tex:${name}:${c.getHexString()}:${rx}:${ry}:${metal}`, () => {
      const t = withRepeat(Tex[name], rx, ry);
      return new THREE.MeshStandardMaterial({
        color: c,
        map: t.map,
        normalMap: t.normalMap,
        roughnessMap: t.roughnessMap,
        roughness: 1,
        metalness: metal,
      });
    });
  },
  fabric(a: string, b: string, stripes = 8): THREE.MeshStandardMaterial {
    return cached(`fabric:${a}:${b}:${stripes}`, () =>
      new THREE.MeshStandardMaterial({
        map: TG.stripeTexture(a, b, stripes),
        normalMap: Tex.fabric.normalMap,
        roughness: 0.85,
        side: THREE.DoubleSide,
      }),
    );
  },
  glass(tint: THREE.ColorRepresentation = 0x9fc4d8): THREE.MeshStandardMaterial {
    const c = new THREE.Color(tint);
    return cached(`glass:${c.getHexString()}`, () =>
      new THREE.MeshStandardMaterial({ color: c, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.45 }),
    );
  },
  /** Light bulbs: emissive scaled by night factor (registered in nightMaterials) */
  bulb(color: THREE.ColorRepresentation = 0xfff1c4, intensity = 6): THREE.MeshStandardMaterial {
    const c = new THREE.Color(color);
    return cached(`bulb:${c.getHexString()}:${intensity}`, () => {
      const m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.2, roughness: 0.3 });
      nightMaterials.push({ mat: m, base: intensity });
      return m;
    });
  },
  /** Always-glowing emissive (neon) */
  neon(color: THREE.ColorRepresentation, intensity = 3): THREE.MeshStandardMaterial {
    const c = new THREE.Color(color);
    return cached(`neon:${c.getHexString()}:${intensity}`, () => {
      const m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: intensity * 0.3 });
      nightMaterials.push({ mat: m, base: intensity });
      return m;
    });
  },
  sign(text: string, opts: Parameters<typeof TG.signTexture>[1] = {}): THREE.MeshStandardMaterial {
    return cached(`sign:${text}:${JSON.stringify(opts)}`, () => {
      const m = new THREE.MeshStandardMaterial({
        map: TG.signTexture(text, opts),
        roughness: 0.5,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0,
      });
      m.emissiveMap = m.map;
      nightMaterials.push({ mat: m, base: 0.9 });
      return m;
    });
  },
  rubber(): THREE.MeshStandardMaterial {
    return cached('rubber', () => new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.9 }));
  },
  water(): THREE.MeshStandardMaterial {
    return cached('fountainwater', () =>
      new THREE.MeshStandardMaterial({
        color: 0x4d8fb0,
        roughness: 0.05,
        metalness: 0.1,
        normalMap: WaterNormal,
        transparent: true,
        opacity: 0.8,
      }),
    );
  },
};

export function setNightFactor(f: number) {
  for (const { mat, base } of nightMaterials) mat.emissiveIntensity = base * (0.04 + f * 0.96);
}
