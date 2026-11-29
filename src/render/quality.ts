export type AAMode = 'off' | 'fxaa' | 'smaa' | 'msaa';
export type PresetName = 'verylow' | 'low' | 'medium' | 'high' | 'ultra' | 'custom';

export interface QualitySettings {
  preset: PresetName;
  renderScale: number; // multiplier on devicePixelRatio-capped resolution
  maxPixelRatio: number;
  shadows: 0 | 1024 | 2048 | 4096;
  softShadows: boolean;
  ao: boolean;
  bloom: boolean;
  aa: AAMode;
  grass: 0 | 1 | 2; // off / low / high
  foliage: number; // 0.25..1 density of decorative trees in the countryside
  trees: 0 | 1 | 2 | 3 | 4; // off / low / medium / high / ultra tree detail
  reflections: boolean; // planar water reflections
  drawDistance: number; // meters
  guestDetail: 0 | 1 | 2;
  showFps: boolean;
}

export const PRESETS: Record<Exclude<PresetName, 'custom'>, Omit<QualitySettings, 'preset' | 'showFps'>> = {
  verylow: {
    renderScale: 0.6,
    maxPixelRatio: 1,
    shadows: 0,
    softShadows: false,
    ao: false,
    bloom: false,
    aa: 'off',
    grass: 0,
    foliage: 0,
    trees: 0,
    reflections: false,
    drawDistance: 700,
    guestDetail: 0,
  },
  low: {
    renderScale: 0.75,
    maxPixelRatio: 1,
    shadows: 1024,
    softShadows: false,
    ao: false,
    bloom: false,
    aa: 'fxaa',
    grass: 0,
    foliage: 0,
    trees: 1,
    reflections: false,
    drawDistance: 900,
    guestDetail: 0,
  },
  medium: {
    renderScale: 1,
    maxPixelRatio: 1,
    shadows: 2048,
    softShadows: true,
    ao: false,
    bloom: true,
    aa: 'smaa',
    grass: 1,
    foliage: 0.55,
    trees: 2,
    reflections: false,
    drawDistance: 1400,
    guestDetail: 1,
  },
  high: {
    renderScale: 1,
    maxPixelRatio: 1.5,
    shadows: 2048,
    softShadows: true,
    ao: true,
    bloom: true,
    aa: 'msaa',
    grass: 2,
    foliage: 0.85,
    trees: 3,
    reflections: true,
    drawDistance: 2200,
    guestDetail: 2,
  },
  ultra: {
    renderScale: 1,
    maxPixelRatio: 2,
    shadows: 4096,
    softShadows: true,
    ao: true,
    bloom: true,
    aa: 'msaa',
    grass: 2,
    foliage: 1,
    trees: 4,
    reflections: true,
    drawDistance: 3500,
    guestDetail: 2,
  },
};

const KEY = 'themesim.quality.v1';

/** Pick a starting preset from the GPU: integrated / mobile graphics start on Medium. */
function detectPreset(): Exclude<PresetName, 'custom'> {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') as WebGL2RenderingContext | null;
    if (!gl) return 'low';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).toLowerCase();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const mobile = /android|iphone|ipad|mobile/i.test(navigator.userAgent);
    if (mobile || /mali|adreno|powervr|swiftshader|llvmpipe|software/.test(name)) return 'low';
    if (/intel|uhd|iris|apple m1|apple gpu/.test(name)) return 'medium';
    return 'high';
  } catch {
    return 'medium';
  }
}

export function defaultQuality(): QualitySettings {
  const p = detectPreset();
  return { preset: p, showFps: false, ...PRESETS[p] };
}

export function loadQuality(): QualitySettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...defaultQuality(), ...JSON.parse(raw) };
  } catch {
    /* storage unavailable */
  }
  return defaultQuality();
}

export function saveQuality(q: QualitySettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(q));
  } catch {
    /* ignore */
  }
}

export function applyPreset(q: QualitySettings, p: Exclude<PresetName, 'custom'>): QualitySettings {
  return { ...q, ...PRESETS[p], preset: p };
}
