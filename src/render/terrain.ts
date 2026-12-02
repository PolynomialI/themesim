/**
 * Terrain rendering: chunked heightfield meshes with a custom splat shader injected into
 * MeshStandardMaterial (grass / dirt / sand / rock with triplanar cliffs, wetness, seasons,
 * build grid and selection overlays). Also builds the surrounding countryside.
 */
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import { World, TILE, Own } from '../sim/world';
import { Tex, MacroNoise } from './assets';
import { Noise2D } from '../util/noise';
import { smoothstep, lerp, clamp } from '../util/math';

const SUB = 2; // subdivisions per tile

export interface TerrainUniforms {
  uWater: { value: number };
  uWet: { value: number };
  uSeason: { value: THREE.Vector3 };
  uGrid: { value: number };
  uSel: { value: THREE.Vector4 };
  uSelColor: { value: THREE.Color };
  uSelOn: { value: number };
  uOwnOverlay: { value: number };
  uMapSize: { value: number };
  uTime: { value: number };
  uSnow: { value: number };
}

export function makeTerrainUniforms(mapSize: number): TerrainUniforms {
  return {
    uWater: { value: 2.5 },
    uWet: { value: 0 },
    uSeason: { value: new THREE.Vector3(1, 1, 1) },
    uGrid: { value: 0 },
    uSel: { value: new THREE.Vector4(0, 0, 0, 0) },
    uSelColor: { value: new THREE.Color(0.4, 0.8, 1) },
    uSelOn: { value: 0 },
    uOwnOverlay: { value: 0 },
    uMapSize: { value: mapSize * TILE },
    uTime: { value: 0 },
    uSnow: { value: 0 },
  };
}

export function makeTerrainMaterial(
  U: TerrainUniforms,
  tileTex: THREE.DataTexture,
  ownTex: THREE.DataTexture,
  outside: boolean,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, {
      tGrassA: { value: Tex.grass.map },
      tGrassN: { value: Tex.grass.normalMap },
      tDirtA: { value: Tex.dirt.map },
      tDirtN: { value: Tex.dirt.normalMap },
      tSandA: { value: Tex.sand.map },
      tSandN: { value: Tex.sand.normalMap },
      tRockA: { value: Tex.rock.map },
      tRockN: { value: Tex.rock.normalMap },
      tMacro: { value: MacroNoise },
      tTile: { value: tileTex },
      tOwn: { value: ownTex },
      uOutside: { value: outside ? 1 : 0 },
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNormal;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNormal = normalize(mat3(modelMatrix) * objectNormal);',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
varying vec3 vWPos;
varying vec3 vWNormal;
uniform sampler2D tGrassA, tGrassN, tDirtA, tDirtN, tSandA, tSandN, tRockA, tRockN, tMacro, tTile, tOwn;
uniform float uWater, uWet, uGrid, uSelOn, uOwnOverlay, uMapSize, uTime, uOutside, uSnow;
uniform vec3 uSeason;
uniform vec4 uSel;
uniform vec3 uSelColor;
vec3 tAlb; float tRough; vec3 tNw;
vec3 unpackN(vec4 t) { return t.xyz * 2.0 - 1.0; }
void terrainSplat() {
  vec3 N = normalize(vWNormal);
  vec2 p = vWPos.xz;
  vec4 mac = texture2D(tMacro, p / 220.0);
  vec4 mac2 = texture2D(tMacro, p / 47.0);
  vec2 tuv = p / uMapSize;
  vec4 tile = uOutside > 0.5 ? vec4(0.0) : texture2D(tTile, tuv);
  // --- grass (two scales to hide tiling)
  vec2 g1 = p / 6.0;
  vec2 g2 = p / 23.0 + 0.37;
  vec3 ga = mix(texture2D(tGrassA, g1).rgb, texture2D(tGrassA, g2).rgb, 0.35 + 0.3 * mac.g);
  vec3 gn = normalize(mix(unpackN(texture2D(tGrassN, g1)), unpackN(texture2D(tGrassN, g2)), 0.35));
  ga *= mix(vec3(0.78, 0.86, 0.8), vec3(1.16, 1.08, 0.88), mac.r);
  ga *= mix(vec3(1.06, 0.98, 0.92), vec3(0.92, 1.02, 1.04), mac2.r);
  ga *= uSeason;
  float forest = tile.a;
  // --- dirt
  vec3 da = texture2D(tDirtA, p / 5.0).rgb;
  vec3 dn = unpackN(texture2D(tDirtN, p / 5.0));
  // --- sand
  vec3 sa = texture2D(tSandA, p / 7.0).rgb;
  vec3 sn = unpackN(texture2D(tSandN, p / 7.0));
  // --- rock triplanar
  vec3 w = pow(abs(N), vec3(4.0));
  w /= (w.x + w.y + w.z);
  vec2 rx = vWPos.zy / 9.0, ry = vWPos.xz / 9.0, rz = vWPos.xy / 9.0;
  vec3 ra = texture2D(tRockA, rx).rgb * w.x + texture2D(tRockA, ry).rgb * w.y + texture2D(tRockA, rz).rgb * w.z;
  vec3 tnx = unpackN(texture2D(tRockN, rx));
  vec3 tny = unpackN(texture2D(tRockN, ry));
  vec3 tnz = unpackN(texture2D(tRockN, rz));
  tnx = vec3(tnx.xy + N.zy, abs(tnx.z) * N.x);
  tny = vec3(tny.xy + N.xz, abs(tny.z) * N.y);
  tnz = vec3(tnz.xy + N.xy, abs(tnz.z) * N.z);
  vec3 rockN = normalize(tnx.zyx * w.x + tny.xzy * w.y + tnz.xyz * w.z);

  // weights
  float slope = 1.0 - N.y;
  float hn = mac2.b;
  float rockW = smoothstep(0.24, 0.4, slope + (hn - 0.5) * 0.12);
  rockW = max(rockW, tile.b);
  float shore = 1.0 - smoothstep(uWater + 0.05, uWater + 0.4 + mac2.g * 0.35, vWPos.y);
  float sandW = max(tile.g, shore);
  float dirtW = clamp(tile.r + smoothstep(0.7, 0.85, mac.b) * 0.5 + forest * 0.35, 0.0, 1.0);
  // height-aware blending using albedo luminance as a height proxy
  float gh = dot(ga, vec3(0.33));
  float dh = dot(da, vec3(0.33));
  dirtW = smoothstep(0.0, 1.0, clamp((dirtW * 1.6 - 0.3) + (dh - gh) * 1.5, 0.0, 1.0));
  vec3 alb = mix(ga, da * vec3(0.95, 0.92, 0.85), dirtW);
  vec3 tn = normalize(mix(gn, dn, dirtW));
  // forest floor: darker, leaf-littered
  alb = mix(alb, alb * vec3(0.72, 0.68, 0.55), forest * 0.6);
  alb = mix(alb, sa, sandW);
  tn = normalize(mix(tn, sn, sandW));
  float rough = mix(0.92, 0.95, sandW);
  // convert tangent normal (top projection: x->X, y->-Z?) to world: for Y-up plane, use whiteout with N
  vec3 topN = normalize(vec3(tn.x + N.x, abs(tn.z) * N.y, tn.y + N.z));
  vec3 nw = topN;
  alb = mix(alb, ra, rockW);
  nw = normalize(mix(nw, rockN, rockW));
  rough = mix(rough, 0.82, rockW);
  // underwater tint
  float under = smoothstep(uWater + 0.05, uWater - 1.5, vWPos.y);
  alb = mix(alb, alb * vec3(0.55, 0.6, 0.5), under);
  // snow
  float snowW = uSnow * smoothstep(0.35, 0.05, slope) * (1.0 - under);
  alb = mix(alb, vec3(0.92, 0.94, 0.98), snowW);
  rough = mix(rough, 0.6, snowW);
  // wetness
  float puddle = smoothstep(0.62, 0.72, mac2.b) * smoothstep(0.08, 0.0, slope);
  float wet = uWet * (0.6 + 0.4 * puddle) * (1.0 - snowW);
  alb *= mix(1.0, 0.62, wet);
  rough = mix(rough, mix(0.38, 0.06, puddle), wet);
  nw = normalize(mix(nw, N, wet * puddle));

  if (uOutside < 0.5) {
    // grid
    vec2 gp = vWPos.xz / ${TILE.toFixed(1)};
    vec2 gd = abs(fract(gp) - 0.5);
    vec2 fw = fwidth(gp);
    vec2 gl = smoothstep(vec2(0.5) - fw * 1.2, vec2(0.5), gd);
    float line = max(gl.x, gl.y);
    alb = mix(alb, vec3(1.0), line * uGrid * 0.22);
    // selection
    if (uSelOn > 0.5) {
      vec2 q = vWPos.xz;
      float inside = step(uSel.x, q.x) * step(q.x, uSel.z) * step(uSel.y, q.y) * step(q.y, uSel.w);
      vec2 dd = min(abs(q - uSel.xy), abs(q - uSel.zw));
      float edge = inside * (1.0 - smoothstep(0.08, 0.28, min(dd.x, dd.y)));
      alb = mix(alb, uSelColor, inside * 0.3 + edge * 0.6);
    }
    // ownership overlay
    if (uOwnOverlay > 0.5) {
      float own = texture2D(tOwn, tuv).r;
      vec3 oc = own > 0.75 ? vec3(0.0) : own > 0.25 ? vec3(1.0, 0.85, 0.2) : vec3(0.8, 0.15, 0.1);
      float oa = own > 0.75 ? 0.0 : 0.35;
      alb = mix(alb, oc, oa);
    }
  } else {
    // countryside: slightly desaturated to suggest it's outside the park
    float l = dot(alb, vec3(0.3, 0.59, 0.11));
    alb = mix(alb, vec3(l) * vec3(0.95, 1.0, 0.9), 0.12);
  }
  tAlb = alb;
  tRough = rough;
  tNw = nw;
}
`,
      )
      .replace('#include <map_fragment>', 'terrainSplat();\ndiffuseColor.rgb *= tAlb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * tRough;')
      .replace(
        '#include <normal_fragment_maps>',
        'normal = normalize((viewMatrix * vec4(tNw, 0.0)).xyz);',
      )
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectSpecular *= 0.3;');
  };
  mat.customProgramCacheKey = () => 'terrain' + (outside ? 'o' : 'i');
  return mat;
}

export class TerrainView {
  readonly group = new THREE.Group();
  readonly U: TerrainUniforms;
  readonly tileTex: THREE.DataTexture;
  readonly ownTex: THREE.DataTexture;
  readonly heightTex: THREE.DataTexture;
  private heightData: Uint16Array;
  private material: THREE.MeshStandardMaterial;
  private chunks: THREE.Mesh[] = [];
  countryside?: THREE.Group;

  constructor(private world: World) {
    const S = world.size;
    this.U = makeTerrainUniforms(S);
    this.tileTex = new THREE.DataTexture(new Uint8Array(S * S * 4), S, S, THREE.RGBAFormat);
    this.tileTex.magFilter = THREE.LinearFilter;
    this.tileTex.minFilter = THREE.LinearFilter;
    this.ownTex = new THREE.DataTexture(new Uint8Array(S * S * 4), S, S, THREE.RGBAFormat);
    this.ownTex.magFilter = THREE.NearestFilter;
    this.ownTex.minFilter = THREE.NearestFilter;
    const C = world.csize;
    this.heightData = new Uint16Array(C * C);
    this.heightTex = new THREE.DataTexture(this.heightData, C, C, THREE.RedFormat, THREE.HalfFloatType);
    this.heightTex.magFilter = THREE.LinearFilter;
    this.heightTex.minFilter = THREE.LinearFilter;
    this.material = makeTerrainMaterial(this.U, this.tileTex, this.ownTex, false);
    this.group.name = 'terrain';
  }

  buildAll() {
    for (const c of this.chunks) {
      c.geometry.dispose();
      this.group.remove(c);
    }
    this.chunks = [];
    const per = this.world.chunksPerSide;
    for (let cz = 0; cz < per; cz++)
      for (let cx = 0; cx < per; cx++) {
        const m = new THREE.Mesh(this.buildChunk(cx, cz), this.material);
        m.receiveShadow = true;
        m.castShadow = true;
        m.userData.chunk = cz * per + cx;
        this.chunks.push(m);
        this.group.add(m);
      }
    this.updateTileTex();
    this.updateOwnTex();
    this.updateHeightTex();
    this.world.dirtyTerrain.clear();
  }

  update() {
    const w = this.world;
    if (w.dirtyTerrain.size === 0) return;
    for (const id of w.dirtyTerrain) {
      const m = this.chunks[id];
      if (!m) continue;
      const per = w.chunksPerSide;
      const g = this.buildChunk(id % per, Math.floor(id / per));
      m.geometry.dispose();
      m.geometry = g;
    }
    w.dirtyTerrain.clear();
    this.updateHeightTex();
    this.updateTileTex();
  }

  updateHeightTex() {
    const w = this.world;
    for (let i = 0; i < w.hv.length; i++) this.heightData[i] = THREE.DataUtils.toHalfFloat(w.hv[i]);
    this.heightTex.needsUpdate = true;
  }

  updateTileTex() {
    const w = this.world;
    const d = this.tileTex.image.data as Uint8Array;
    for (let i = 0; i < w.size * w.size; i++) {
      const s = w.surface[i];
      d[i * 4] = s === 1 ? 255 : 0;
      d[i * 4 + 1] = s === 2 ? 255 : 0;
      d[i * 4 + 2] = s === 3 ? 255 : 0;
      d[i * 4 + 3] = s === 4 ? 255 : 0;
    }
    this.tileTex.needsUpdate = true;
  }

  updateOwnTex() {
    const w = this.world;
    const d = this.ownTex.image.data as Uint8Array;
    for (let i = 0; i < w.size * w.size; i++) {
      const o = w.own[i];
      d[i * 4] = o === Own.Owned ? 255 : o === Own.ForSale ? 128 : 0;
      d[i * 4 + 3] = 255;
    }
    this.ownTex.needsUpdate = true;
  }

  private buildChunk(cx: number, cz: number): THREE.BufferGeometry {
    const w = this.world;
    const C = World.CHUNK;
    const x0 = cx * C;
    const z0 = cz * C;
    const tw = Math.min(C, w.size - x0);
    const th = Math.min(C, w.size - z0);
    const nx = tw * SUB + 1;
    const nz = th * SUB + 1;
    const pos = new Float32Array(nx * nz * 3);
    const nor = new Float32Array(nx * nz * 3);
    const step = TILE / SUB;
    const n = new THREE.Vector3();
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const wx = x0 * TILE + i * step;
        const wz = z0 * TILE + j * step;
        const h = w.heightAt(wx, wz);
        const k = (j * nx + i) * 3;
        pos[k] = wx;
        pos[k + 1] = h;
        pos[k + 2] = wz;
        const e = 1.6;
        const hl = w.heightAt(wx - e, wz) + w.heightAt(wx - e, wz - e) * 0.5 + w.heightAt(wx - e, wz + e) * 0.5;
        const hr = w.heightAt(wx + e, wz) + w.heightAt(wx + e, wz - e) * 0.5 + w.heightAt(wx + e, wz + e) * 0.5;
        const hd = w.heightAt(wx, wz - e) + w.heightAt(wx - e, wz - e) * 0.5 + w.heightAt(wx + e, wz - e) * 0.5;
        const hu = w.heightAt(wx, wz + e) + w.heightAt(wx - e, wz + e) * 0.5 + w.heightAt(wx + e, wz + e) * 0.5;
        n.set((hl - hr) / 2, 2 * e, (hd - hu) / 2).normalize();
        nor[k] = n.x;
        nor[k + 1] = n.y;
        nor[k + 2] = n.z;
      }
    const idx: number[] = [];
    for (let j = 0; j < nz - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i;
        const b = a + 1;
        const c = a + nx;
        const d = c + 1;
        // choose diagonal following the surface better
        const ha = pos[a * 3 + 1], hb = pos[b * 3 + 1], hc = pos[c * 3 + 1], hd = pos[d * 3 + 1];
        if (Math.abs(ha - hd) < Math.abs(hb - hc)) idx.push(a, c, d, a, d, b);
        else idx.push(a, c, b, b, c, d);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }

  /** Surrounding countryside so the world doesn't end at the map edge. */
  buildCountryside(seed: number, ext = 96) {
    if (this.countryside) {
      this.countryside.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.group.remove(this.countryside);
    }
    const w = this.world;
    const S = w.size;
    const grp = new THREE.Group();
    const mat = makeTerrainMaterial(this.U, this.tileTex, this.ownTex, true);
    const noise = new Noise2D(seed + 17);
    const total = S + ext * 2;
    const edgeH = (cx: number, cz: number) => {
      // bilinear: callers pass fractional corner coordinates (camera, decor trees)
      const x = clamp(cx, 0, S);
      const z = clamp(cz, 0, S);
      const x0 = Math.min(Math.floor(x), S - 1);
      const z0 = Math.min(Math.floor(z), S - 1);
      const fx = x - x0;
      const fz = z - z0;
      const a = lerp(w.ch(x0, z0), w.ch(x0 + 1, z0), fx);
      const b = lerp(w.ch(x0, z0 + 1), w.ch(x0 + 1, z0 + 1), fx);
      return lerp(a, b, fz);
    };
    const hAt = (cx: number, cz: number) => {
      // cx, cz in corner coordinates relative to map (can be negative)
      const dx = cx < 0 ? -cx : cx > S ? cx - S : 0;
      const dz = cz < 0 ? -cz : cz > S ? cz - S : 0;
      const d = Math.sqrt(dx * dx + dz * dz) * TILE;
      if (d === 0) return edgeH(cx, cz);
      const base = edgeH(cx, cz);
      const hills = 4 + noise.fbm(cx / 40, cz / 40, 5) * 14 + noise.ridged(cx / 70, cz / 70, 4) * smoothstep(150, 380, d) * 45;
      const t = smoothstep(0, 90, d);
      const hh = Math.max(w.waterLevel + 0.6 + noise.perlin(cx / 9, cz / 9) * 0.3, lerp(base, hills, t));
      const cheb = Math.max(dx, dz) * TILE;
      return lerp(hh, w.waterLevel + 0.5, smoothstep(ext * TILE - 140, ext * TILE, cheb));
    };
    const CH = 32;
    const sides = new Map<string, THREE.BufferGeometry[]>();
    for (let bz = -ext; bz < S + ext; bz += CH)
      for (let bx = -ext; bx < S + ext; bx += CH) {
        // skip blocks fully inside the map
        if (bx >= 0 && bz >= 0 && bx + CH <= S && bz + CH <= S) continue;
        const pos: number[] = [];
        const nor: number[] = [];
        const idx: number[] = [];
        const N1 = CH + 1;
        const v = new THREE.Vector3();
        for (let j = 0; j <= CH; j++)
          for (let i = 0; i <= CH; i++) {
            const cx = bx + i;
            const cz = bz + j;
            const h = hAt(cx, cz);
            pos.push(cx * TILE, h, cz * TILE);
            const hl = hAt(cx - 1, cz), hr = hAt(cx + 1, cz), hd = hAt(cx, cz - 1), hu = hAt(cx, cz + 1);
            v.set(hl - hr, 2 * TILE, hd - hu).normalize();
            nor.push(v.x, v.y, v.z);
          }
        for (let j = 0; j < CH; j++)
          for (let i = 0; i < CH; i++) {
            const tx = bx + i;
            const tz = bz + j;
            if (tx >= 0 && tz >= 0 && tx < S && tz < S) continue; // inside map
            const a = j * N1 + i;
            idx.push(a, a + N1, a + 1, a + 1, a + N1, a + N1 + 1);
          }
        if (!idx.length) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setIndex(idx);
        // the countryside never changes: merge its blocks into one mesh per side and corner
        const ew = bx < 0 ? 'w' : bx + CH > S ? 'e' : '';
        const ns = bz < 0 ? 'n' : bz + CH > S ? 's' : '';
        // long sides split in thirds so the camera can still cull most of the ring
        const side = `${ew}${ns}:${ew && !ns ? Math.floor((bz + ext) / 96) : !ew && ns ? Math.floor((bx + ext) / 96) : 0}`;
        let list = sides.get(side);
        if (!list) sides.set(side, (list = []));
        list.push(g);
      }
    for (const geos of sides.values()) {
      const g = geos.length === 1 ? geos[0] : mergeGeometries(geos, false)!;
      if (geos.length > 1) for (const x of geos) x.dispose();
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      grp.add(m);
    }
    // far ground ring under the fog
    const far = new THREE.Mesh(
      new THREE.RingGeometry(total * TILE * 0.45, 9000, 64, 1),
      new THREE.MeshStandardMaterial({ color: 0x3d5a2c, roughness: 1 }),
    );
    far.rotation.x = -Math.PI / 2;
    far.position.set((S * TILE) / 2, w.waterLevel + 0.45, (S * TILE) / 2);
    grp.add(far);
    this.countryside = grp;
    grp.userData.hAt = hAt;
    this.group.add(grp);
    return hAt;
  }

  raycastTargets(): THREE.Object3D[] {
    return this.chunks;
  }
}
