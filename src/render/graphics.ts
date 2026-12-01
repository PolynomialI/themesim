/**
 * Renderer, lighting, environment, post-processing and quality management.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { SkySystem } from './sky';
import { QualitySettings } from './quality';
import { setMaxAnisotropy } from './texgen';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.28 },
    uSat: { value: 1.08 },
    uFlash: { value: 0 },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uContrast: { value: 1 },
    uMono: { value: 0 },
    uGrain: { value: 0 },
    uTime: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uVignette; uniform float uSat; uniform float uFlash;
    uniform vec3 uTint; uniform float uContrast; uniform float uMono; uniform float uGrain; uniform float uTime;
    varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126,0.7152,0.0722));
      c.rgb = mix(vec3(l), c.rgb, uSat);
      c.rgb *= uTint;
      c.rgb = (c.rgb - 0.5) * uContrast + 0.5;
      float lm = dot(c.rgb, vec3(0.2126,0.7152,0.0722));
      c.rgb = mix(c.rgb, vec3(lm) * vec3(1.03, 1.0, 0.95), uMono);
      float n = fract(sin(dot(vUv * 1731.0 + uTime, vec2(12.9898, 78.233))) * 43758.5453);
      c.rgb += (n - 0.5) * uGrain;
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - dot(d,d) * uVignette * 1.6;
      c.rgb += uFlash * vec3(0.85,0.9,1.0);
      gl_FragColor = c;
    }`,
};

export class Graphics {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly skyScene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly sky = new SkySystem();
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  composer!: EffectComposer;
  private renderPass!: RenderPass;
  private aoPass: GTAOPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass!: ShaderPass;
  private bokehPass: BokehPass | null = null;
  /** photo mode: depth of field focused at `focus` metres, `blur` 0..1 */
  photo = { dof: false, focus: 60, blur: 0.5 };
  private grade: Parameters<Graphics['setGrade']>[0] = {};
  private envTimer = 0;
  q: QualitySettings;
  focus = new THREE.Vector3();
  shadowSpan = 120;
  onBeforeRender: ((dt: number) => void)[] = [];
  /** objects hidden during planar reflection rendering */
  reflectionHidden: THREE.Object3D[] = [];
  water: { renderReflection(r: THREE.WebGLRenderer, s: THREE.Scene, c: THREE.PerspectiveCamera): void; updateSkyCube(r: THREE.WebGLRenderer, s: THREE.Scene): void; setPlanarReflections(on: boolean, w: number, h: number): void } | null = null;
  lightning = 0;
  /** returns false when no water is visible, so the reflection pass can be skipped */
  reflectionNeeded: () => boolean = () => true;
  tune = { exposure: 1, sun: 1, env: 1, sky: 1, hemi: 1, fog: 1 };

  constructor(canvas: HTMLCanvasElement, q: QualitySettings) {
    this.q = q;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
      preserveDrawingBuffer: false,
    });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.55;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.localClippingEnabled = false;
    setMaxAnisotropy(Math.min(8, r.capabilities.getMaxAnisotropy()));

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 6000);
    this.camera.position.set(200, 120, 400);

    // sky: one mesh in the main scene, one (sharing the material) in the sky-only scene
    this.scene.add(this.sky.sky);
    const sky2 = new THREE.Mesh(this.sky.sky.geometry, this.sky.sky.material);
    sky2.scale.setScalar(100);
    this.skyScene.add(sky2);

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbcd3ff, 0x50472f, 0.2);
    this.scene.add(this.hemi);

    this.scene.fog = new THREE.FogExp2(0xa0b8d0, 0.0011);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.buildComposer();
    this.applyQuality(q);
    window.addEventListener('resize', () => this.resize());
  }

  private buildComposer() {
    const r = this.renderer;
    const size = r.getSize(new THREE.Vector2());
    const pr = r.getPixelRatio();
    const msaa = this.q.aa === 'msaa' ? 4 : 0;
    const rt = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, { type: THREE.HalfFloatType, samples: msaa });
    this.composer?.dispose();
    this.composer = new EffectComposer(r, rt);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    this.aoPass = null;
    this.bloomPass = null;
    if (this.q.ao) {
      const ao = new GTAOPass(this.scene, this.camera, size.x * pr, size.y * pr);
      ao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.5, thickness: 2.5, scale: 1.0, samples: 12, distanceFallOff: 1 });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      ao.blendIntensity = 0.85;
      this.composer.addPass(ao);
      this.aoPass = ao;
    }
    // depth of field, only switched on in photo mode
    this.bokehPass = new BokehPass(this.scene, this.camera, { focus: 60, aperture: 0.0002, maxblur: 0.01 });
    this.bokehPass.enabled = false;
    this.composer.addPass(this.bokehPass);
    if (this.q.bloom) {
      const b = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.36, 0.5, 0.95);
      this.composer.addPass(b);
      this.bloomPass = b;
    }
    this.composer.addPass(new OutputPass());
    this.gradePass = new ShaderPass(GradeShader);
    this.composer.addPass(this.gradePass);
    this.setGrade(this.grade);
    if (this.q.aa === 'smaa') this.composer.addPass(new SMAAPass());
    else if (this.q.aa === 'fxaa') this.composer.addPass(new FXAAPass());
  }

  applyQuality(q: QualitySettings) {
    this.q = q;
    const pr = Math.min(window.devicePixelRatio || 1, q.maxPixelRatio) * q.renderScale;
    this.renderer.setPixelRatio(pr);
    const s = q.shadows;
    this.renderer.shadowMap.enabled = s > 0;
    if (s > 0) {
      this.sun.shadow.mapSize.set(s, s);
      this.sun.shadow.map?.dispose();
      (this.sun.shadow as any).map = null;
      this.sun.shadow.radius = q.softShadows ? 3 : 1;
      this.sun.castShadow = true;
    } else this.sun.castShadow = false;
    this.camera.far = q.drawDistance + 1500;
    this.camera.updateProjectionMatrix();
    this.resize();
    this.buildComposer();
    this.resize();
    // materials need recompiling when shadow type/enabled changes
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      (Array.isArray(m) ? m : [m]).forEach((mm) => (mm.needsUpdate = true));
    });
    const w = this.renderer.domElement.width;
    const h = this.renderer.domElement.height;
    this.water?.setPlanarReflections(q.reflections, w, h);
  }

  resize() {
    const c = this.renderer.domElement;
    const w = c.parentElement?.clientWidth || window.innerWidth;
    const h = c.parentElement?.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    c.style.width = w + 'px';
    c.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.composer?.setSize(w, h);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    if (this.q.reflections) this.water?.setPlanarReflections(true, w * this.renderer.getPixelRatio(), h * this.renderer.getPixelRatio());
  }

  /** Update sky/lights for the given time; regenerates environment lighting periodically. */
  updateEnvironment(hour: number, dayOfYear: number, cloud: number, overcast: number, dt: number, realDt: number) {
    const sky = this.sky;
    sky.update(hour, dayOfYear, cloud, overcast, realDt);
    const sd = sky.sunDir.y >= 0 ? sky.sunDir : sky.moonDir;
    this.sun.color.copy(sky.sunColor);
    const T = this.tune;
    this.sun.intensity = sky.sunIntensity * T.sun;
    this.hemi.intensity = sky.ambientIntensity * T.hemi;
    sky.uniforms.uSkyScale.value = 0.045 * T.sky;
    this.hemi.color.copy(sky.ambientColor);
    (this.scene.fog as THREE.FogExp2).color.copy(this.horizon).multiplyScalar(0.92);
    const fogDensity = 1.25 / this.q.drawDistance;
    (this.scene.fog as THREE.FogExp2).density = fogDensity * (1 + overcast * 1.8) * this.tune.fog;
    this.renderer.toneMappingExposure = sky.exposure * T.exposure;
    // shadow camera follows the camera focus
    const span = this.shadowSpan;
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    if (sc.right !== span) {
      sc.left = -span;
      sc.right = span;
      sc.top = span;
      sc.bottom = -span;
      sc.near = 1;
      sc.far = 1600;
      sc.updateProjectionMatrix();
    }
    // snap to shadow texels to avoid shimmering
    const texel = (span * 2) / Math.max(1, this.sun.shadow.mapSize.x);
    const fx = Math.round(this.focus.x / texel) * texel;
    const fz = Math.round(this.focus.z / texel) * texel;
    this.sun.target.position.set(fx, this.focus.y, fz);
    this.sun.position.set(fx + sd.x * 700, this.focus.y + Math.max(0.08, sd.y) * 700, fz + sd.z * 700);
    this.sun.target.updateMatrixWorld();

    this.envTimer -= realDt;
    if (this.envTimer <= 0 || !this.envRT) {
      this.envTimer = 1.5;
      const showSun = sky.uniforms.showSunDisc.value;
      sky.uniforms.showSunDisc.value = 0;
      const old = this.envRT;
      this.envRT = this.pmrem.fromScene(this.skyScene, 0.02, 0.1, 1000);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = (THREE.MathUtils.lerp(1.25, 0.3, sky.nightFactor) + sky.twilight * 0.35) * (1 - overcast * 0.3) * T.env;
      this.water?.updateSkyCube(this.renderer, this.skyScene);
      this.sampleHorizon();
      sky.uniforms.showSunDisc.value = showSun;
      old?.dispose();
    }
    void dt;
  }

  /** Average horizon radiance read back from the sky cubemap; drives fog color. */
  readonly horizon = new THREE.Color(0.3, 0.35, 0.42);
  private hbuf = new Uint16Array(4);
  private sampleHorizon() {
    const cube = (this.water as any)?.cubeRT as THREE.WebGLCubeRenderTarget | undefined;
    if (!cube) return;
    let r = 0, g = 0, b = 0;
    const size = cube.width;
    const faces = [0, 1, 4, 5];
    for (const f of faces) {
      this.renderer.readRenderTargetPixels(cube, size >> 1, (size >> 1) + 4, 1, 1, this.hbuf, f);
      r += THREE.DataUtils.fromHalfFloat(this.hbuf[0]);
      g += THREE.DataUtils.fromHalfFloat(this.hbuf[1]);
      b += THREE.DataUtils.fromHalfFloat(this.hbuf[2]);
    }
    if (Number.isFinite(r + g + b)) this.horizon.setRGB(r / 4, g / 4, b / 4);
  }

  private frameNo = 0;
  private lastShadowTarget = new THREE.Vector3(1e9, 0, 0);
  private lastShadowSun = new THREE.Vector3();

  /**
   * On lower presets the shadow map is redrawn every 2nd/3rd frame (moving guests' and
   * rides' shadows update at 30/20 Hz), but always right away when the view pans or the
   * sun has moved enough to matter.
   */
  private throttleShadows() {
    const r = this.renderer;
    const q = this.q;
    const every = !q.shadows ? 1 : q.preset === 'low' || (q.preset === 'custom' && q.shadows <= 1024) ? 3 : q.preset === 'medium' ? 2 : 1;
    if (every === 1) {
      r.shadowMap.autoUpdate = true;
      return;
    }
    r.shadowMap.autoUpdate = false;
    this.frameNo++;
    const tgt = this.sun.target.position;
    const dir = this._sunDir.copy(this.sun.position).sub(tgt).normalize();
    const moved = tgt.distanceToSquared(this.lastShadowTarget) > 0.01 || dir.dot(this.lastShadowSun) < 0.999998;
    if (moved || this.frameNo % every === 0) {
      r.shadowMap.needsUpdate = true;
      this.lastShadowTarget.copy(tgt);
      this.lastShadowSun.copy(dir);
    }
  }
  private _sunDir = new THREE.Vector3();

  /** colour grade: saturation, tint, contrast, black and white, grain, vignette */
  setGrade(g: { sat?: number; tint?: [number, number, number]; contrast?: number; mono?: number; grain?: number; vignette?: number }) {
    this.grade = g;
    const u = this.gradePass.uniforms;
    u.uSat.value = g.sat ?? 1.08;
    u.uTint.value.set(...(g.tint ?? [1, 1, 1]));
    u.uContrast.value = g.contrast ?? 1;
    u.uMono.value = g.mono ?? 0;
    u.uGrain.value = g.grain ?? 0;
    u.uVignette.value = g.vignette ?? 0.28;
  }

  render(dt: number) {
    for (const f of this.onBeforeRender) f(dt);
    this.throttleShadows();
    if (this.q.reflections && this.water && this.reflectionNeeded()) {
      const hidden = this.reflectionHidden.map((o) => o.visible);
      this.reflectionHidden.forEach((o) => (o.visible = false));
      this.water.renderReflection(this.renderer, this.scene, this.camera);
      this.reflectionHidden.forEach((o, i) => (o.visible = hidden[i]));
    }
    this.lightning = Math.max(0, this.lightning - dt * 4);
    this.gradePass.uniforms.uFlash.value = this.lightning * 0.6;
    this.gradePass.uniforms.uTime.value = (this.gradePass.uniforms.uTime.value + 0.618) % 100;
    if (this.bokehPass) {
      const ph = this.photo;
      this.bokehPass.enabled = ph.dof;
      if (ph.dof) {
        const u = (this.bokehPass as any).uniforms;
        u.focus.value = ph.focus;
        u.aperture.value = 0.00003 + ph.blur * ph.blur * 0.0006;
        u.maxblur.value = 0.003 + ph.blur * 0.014;
      }
    }
    this.composer.render(dt);
  }
}
