/**
 * Physical sky (Preetham scattering) extended with stars, moon, night gradient and weather-driven
 * cloud cover. Also computes sun/moon directions and light colors for a given time of day.
 */
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { clamp, lerp, smoothstep } from '../util/math';

const NIGHT_GLSL = /* glsl */ `
  uniform vec3 moonDir;
  uniform float nightFactor;
  uniform float overcast;
  uniform float uSkyScale;
  float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
  }
`;

const NIGHT_APPLY = /* glsl */ `
  // overcast: desaturate and darken the sky dome
  float lum = dot(texColor, vec3(0.2126, 0.7152, 0.0722));
  texColor = mix(texColor, vec3(lum) * vec3(0.95, 0.97, 1.0) * 0.8, overcast * 0.85);
  texColor *= uSkyScale;
  // night gradient (absolute radiance)
  float up = max(direction.y, 0.0);
  vec3 nightCol = mix(vec3(0.016, 0.022, 0.04), vec3(0.004, 0.007, 0.018), sqrt(up));
  texColor += nightCol * nightFactor * (1.0 - overcast * 0.5);
  float starVis = nightFactor * (1.0 - cloudA) * (1.0 - overcast);
  if (direction.y > 0.0 && starVis > 0.01) {
    vec3 sp = direction * 420.0;
    vec3 cell = floor(sp);
    float h = hash13(cell);
    if (h > 0.9965) {
      vec3 c = cell + 0.5 + (vec3(hash13(cell + 1.7), hash13(cell + 3.1), hash13(cell + 5.3)) - 0.5) * 0.6;
      float d = length(sp - c);
      float tw = 0.65 + 0.35 * sin(time * (2.0 + h * 40.0) + h * 300.0);
      float b = smoothstep(0.42, 0.0, d) * (h - 0.9965) / 0.0035;
      vec3 sc = mix(vec3(0.8, 0.85, 1.0), vec3(1.0, 0.9, 0.75), hash13(cell + 9.0));
      texColor += sc * b * tw * 1.4 * starVis * smoothstep(0.0, 0.15, direction.y);
    }
    float band = exp(-pow(dot(direction, normalize(vec3(0.3, 0.2, 1.0))) * 3.0, 2.0));
    texColor += vec3(0.012, 0.013, 0.02) * band * starVis;
  }
  float md = dot(direction, moonDir);
  float moon = smoothstep(0.99955, 0.99965, md);
  vec3 mp = direction - moonDir * md;
  float crat = 0.75 + 0.25 * hash13(floor(mp * 3000.0));
  texColor += vec3(0.9, 0.92, 1.0) * moon * 3.0 * crat * (1.0 - cloudA * 0.9) * smoothstep(-0.05, 0.05, moonDir.y);
  texColor += vec3(0.6, 0.7, 1.0) * pow(max(md, 0.0), 400.0) * 0.08 * nightFactor * (1.0 - cloudA * 0.7);
`;

const _blueHour = new THREE.Color(0.55, 0.62, 0.95);

export class SkySystem {
  readonly sky: Sky;
  readonly sunDir = new THREE.Vector3(0, 1, 0);
  readonly moonDir = new THREE.Vector3(0, -1, 0);
  readonly sunColor = new THREE.Color();
  sunIntensity = 1;
  /** 0 = day, 1 = full night */
  nightFactor = 0;
  /** 0..1, whether artificial lights should be on */
  lightsOn = 0;
  readonly fogColor = new THREE.Color();
  readonly ambientColor = new THREE.Color();
  ambientIntensity = 0.3;
  /** 0..1, peaks while the sun is just below or above the horizon */
  twilight = 0;
  exposure = 0.55;
  private t = 0;

  constructor() {
    const sky = new Sky();
    const mat = sky.material as THREE.ShaderMaterial;
    let fs = mat.fragmentShader;
    fs = fs.replace('uniform float time;', 'uniform float time;\n' + NIGHT_GLSL);
    fs = fs.replace('// Clouds', 'float cloudA = 0.0;\n\t\t\t// Clouds');
    fs = fs.replace(
      'float alpha = ( 1.0 - exp( depth * cloudDensity * -12.0 ) ) * horizonFade;',
      'float alpha = ( 1.0 - exp( depth * cloudDensity * -12.0 ) ) * horizonFade;\n\t\t\t\tcloudA = alpha;',
    );
    fs = fs.replace(
      'cloudColor *= max( dayFactor, 0.03 );',
      'cloudColor *= max( dayFactor, 0.03 );\n\t\t\t\tcloudColor *= mix(1.0, 0.42, overcast);',
    );
    fs = fs.replace('gl_FragColor = vec4( texColor, 1.0 );', NIGHT_APPLY + '\n\t\t\tgl_FragColor = vec4( texColor, 1.0 );');
    mat.fragmentShader = fs;
    mat.uniforms.moonDir = { value: this.moonDir };
    mat.uniforms.nightFactor = { value: 0 };
    mat.uniforms.overcast = { value: 0 };
    mat.uniforms.uSkyScale = { value: 0.045 };
    mat.uniforms.turbidity.value = 3.5;
    mat.uniforms.rayleigh.value = 1.6;
    mat.uniforms.mieCoefficient.value = 0.004;
    mat.uniforms.mieDirectionalG.value = 0.8;
    mat.uniforms.cloudCoverage.value = 0.35;
    mat.uniforms.cloudDensity.value = 0.5;
    mat.uniforms.cloudScale.value = 0.00022;
    mat.uniforms.cloudSpeed.value = 0.00003;
    mat.uniforms.cloudElevation.value = 0.55;
    sky.scale.setScalar(20000);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.sky = sky;
  }

  get uniforms() {
    return (this.sky.material as THREE.ShaderMaterial).uniforms;
  }

  /**
   * @param hour 0..24
   * @param dayOfYear 0..1 (affects sun height)
   * @param cloud cloud coverage 0..1
   * @param overcast 0..1 (storm darkness)
   */
  update(hour: number, dayOfYear: number, cloud: number, overcast: number, dt: number) {
    this.t += dt;
    // Seasonal day length: summer ~ 5:30-21:00, winter ~ 7:30-18:00
    const season = Math.cos((dayOfYear - 0.5) * Math.PI * 2); // +1 midsummer (mid-year)
    const sunrise = 6.5 - season * 1.0;
    const sunset = 19.5 + season * 1.4;
    const dayLen = sunset - sunrise;
    const maxElev = (48 + season * 16) * (Math.PI / 180);
    // phase: 0 at sunrise, 1 at sunset
    let elev: number;
    let az: number;
    if (hour >= sunrise && hour <= sunset) {
      const p = (hour - sunrise) / dayLen;
      elev = Math.sin(p * Math.PI) * maxElev;
      az = lerp(-1.9, 1.9, p);
    } else {
      // below horizon: continue arc downward
      const nightLen = 24 - dayLen;
      let q = hour > sunset ? hour - sunset : hour + 24 - sunset;
      const p = q / nightLen;
      elev = -Math.sin(p * Math.PI) * 0.6;
      az = lerp(1.9, 2 * Math.PI - 1.9, p);
    }
    // slight lift so dawn/dusk light reads nicely
    this.sunDir.set(Math.sin(az) * Math.cos(elev), Math.sin(elev), -Math.cos(az) * Math.cos(elev)).normalize();
    // moon roughly opposite the sun, offset
    this.moonDir.set(-this.sunDir.x * 0.8 + 0.2, Math.max(-this.sunDir.y, -0.3) * 0.9 + 0.12, -this.sunDir.z * 0.8 + 0.3).normalize();

    const u = this.uniforms;
    u.sunPosition.value.copy(this.sunDir).multiplyScalar(450000);
    u.time.value = this.t;
    u.cloudCoverage.value = lerp(0.12, 0.95, cloud);
    u.cloudDensity.value = lerp(0.35, 0.9, Math.max(cloud, overcast));
    u.overcast.value = overcast;
    u.turbidity.value = lerp(3.5, 10, overcast);

    const sy = this.sunDir.y;
    this.nightFactor = 1 - smoothstep(-0.18, 0.02, sy);
    u.nightFactor.value = this.nightFactor;
    this.lightsOn = 1 - smoothstep(-0.02, 0.12, sy);

    // sun color: warm near horizon
    const warm = 1 - smoothstep(0.0, 0.45, sy);
    this.sunColor.setRGB(1, lerp(0.97, 0.62, warm), lerp(0.92, 0.38, warm));
    // the sun is bright as soon as it clears the horizon (golden hour), not only once it's high
    const sunUp = smoothstep(-0.05, 0.07, sy);
    this.sunIntensity = sunUp * lerp(3.2, 1.0, overcast) * lerp(1, 0.6, warm);
    // moonlight takes over at night
    if (sy < 0) {
      this.sunColor.setRGB(0.55, 0.65, 1.0);
      this.sunIntensity = 0.32 * this.nightFactor * (1 - overcast * 0.7) * smoothstep(-0.05, 0.15, this.moonDir.y);
    }
    // ambient fill (in addition to environment map). Around sunrise and sunset the sky itself
    // is still bright: a soft blue "blue hour" fill keeps the park readable in twilight.
    this.twilight = smoothstep(-0.22, -0.03, sy) * (1 - smoothstep(0.02, 0.18, sy));
    this.ambientColor.setRGB(lerp(0.75, 0.35, this.nightFactor), lerp(0.82, 0.42, this.nightFactor), lerp(0.95, 0.7, this.nightFactor));
    this.ambientColor.lerp(_blueHour, this.twilight * 0.7);
    this.ambientIntensity = lerp(0.3, 0.32, this.nightFactor) + overcast * 0.3 + this.twilight * 0.6;
    // fog: matches horizon tone
    const day = new THREE.Color(0.62, 0.72, 0.84);
    const dusk = new THREE.Color(0.78, 0.6, 0.5);
    const night = new THREE.Color(0.035, 0.045, 0.075);
    const storm = new THREE.Color(0.42, 0.45, 0.5);
    this.fogColor.copy(day).lerp(dusk, warm * sunUp * 0.8).lerp(night, this.nightFactor).lerp(storm.multiplyScalar(1 - this.nightFactor * 0.85), overcast * 0.8);
    // eye adaptation
    this.exposure = lerp(1.25, 1.9, this.nightFactor) * lerp(1, 1.2, overcast) * lerp(1.18, 1, smoothstep(0.05, 0.4, this.sunDir.y)) * (1 + this.twilight * 0.22);
    void clamp;
  }
}
