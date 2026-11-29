export type AAMode = 'off' | 'fxaa' | 'smaa' | 'msaa';
export type PresetName = 'low' | 'medium' | 'high' | 'ultra' | 'custom';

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
  reflections: boolean; // planar water reflections
  drawDistance: number; // meters
  guestDetail: 0 | 1 | 2;
  showFps: boolean;
}

export const PRESETS: Record<Exclude<PresetName, 'custom'>, Omit<QualitySettings, 'preset' | 'showFps'>> = {
  low: {
    renderScale: 0.75,
    maxPixelRatio: 1,
    shadows: 1024,
    softShadows: false,
    ao: false,
    bloom: false,
    aa: 'fxaa',
    grass: 0,
    foliage: 0.35,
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
    foliage: 0.6,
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
    reflections: true,
    drawDistance: 3500,
    guestDetail: 2,
  },
};

const KEY = 'themesim.quality.v1';

export function defaultQuality(): QualitySettings {
  return { preset: 'high', showFps: false, ...PRESETS.high };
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
