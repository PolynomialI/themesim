/**
 * Synthesized audio: UI/build sound effects, ambience (crowd, birds, crickets, rain, wind),
 * positional ride sounds and generative background music. No audio files.
 */
export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  ambience: number;
  muted: boolean;
}

const KEY = 'themesim.audio.v1';

export function loadAudioSettings(): AudioSettings {
  const d: AudioSettings = { master: 0.8, music: 0.45, sfx: 0.8, ambience: 0.7, muted: false };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...d, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return d;
}

export function saveAudioSettings(s: AudioSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private ambBus!: GainNode;
  private noise!: AudioBuffer;
  private crowd!: GainNode;
  private crowdFilter!: BiquadFilterNode;
  private rainGain!: GainNode;
  private windGain!: GainNode;
  private rumble!: GainNode;
  private rumbleFilter!: BiquadFilterNode;
  settings = loadAudioSettings();
  private birdT = 0;
  private cricketT = 0;
  private musicT = 0;
  private step = 0;
  private musicOn = true;
  private lastSfx = new Map<string, number>();
  private clackT = 0;

  /** must be called from a user gesture */
  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    comp.connect(this.master);
    this.sfxBus = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.ambBus = ctx.createGain();
    for (const b of [this.sfxBus, this.musicBus, this.ambBus]) b.connect(comp);
    // noise buffer
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b0 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.97 * b0 + 0.03 * w;
      d[i] = w * 0.6 + b0 * 2;
    }
    // crowd murmur: band-passed noise with slow modulation
    const crowdSrc = this.loopNoise();
    this.crowdFilter = ctx.createBiquadFilter();
    this.crowdFilter.type = 'bandpass';
    this.crowdFilter.frequency.value = 520;
    this.crowdFilter.Q.value = 0.7;
    const crowdF2 = ctx.createBiquadFilter();
    crowdF2.type = 'peaking';
    crowdF2.frequency.value = 1100;
    crowdF2.gain.value = 6;
    this.crowd = ctx.createGain();
    this.crowd.gain.value = 0;
    crowdSrc.connect(this.crowdFilter).connect(crowdF2).connect(this.crowd).connect(this.ambBus);
    // rain
    const rainSrc = this.loopNoise();
    const rf = ctx.createBiquadFilter();
    rf.type = 'highpass';
    rf.frequency.value = 900;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(rf).connect(this.rainGain).connect(this.ambBus);
    // wind
    const windSrc = this.loopNoise();
    const wf = ctx.createBiquadFilter();
    wf.type = 'lowpass';
    wf.frequency.value = 400;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(wf).connect(this.windGain).connect(this.ambBus);
    // coaster rumble
    const rs = this.loopNoise();
    this.rumbleFilter = ctx.createBiquadFilter();
    this.rumbleFilter.type = 'lowpass';
    this.rumbleFilter.frequency.value = 180;
    this.rumble = ctx.createGain();
    this.rumble.gain.value = 0;
    rs.connect(this.rumbleFilter).connect(this.rumble).connect(this.sfxBus);
    this.applySettings();
  }

  private loopNoise(): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.loopStart = Math.random();
    s.start(0, Math.random() * 1.5);
    return s;
  }

  applySettings() {
    if (!this.ctx) return;
    const s = this.settings;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.muted ? 0 : s.master, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(s.sfx, t, 0.05);
    this.musicBus.gain.setTargetAtTime(s.music * 0.5, t, 0.05);
    this.ambBus.gain.setTargetAtTime(s.ambience, t, 0.05);
    saveAudioSettings(s);
  }

  // ------------------------------------------------------------------ primitives
  private tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.2, when = 0, slideTo?: number, bus?: AudioNode) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus ?? this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noiseBurst(dur: number, freq: number, vol = 0.3, type: BiquadFilterType = 'lowpass', when = 0, q = 1, bus?: AudioNode) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + when;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(bus ?? this.sfxBus);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  /** sound effects by id */
  play(id: string, vol = 1) {
    if (!this.ctx) return;
    const now = performance.now();
    const last = this.lastSfx.get(id) ?? 0;
    const minGap = id === 'cash' ? 90 : id === 'click' ? 30 : id.startsWith('fw_') ? 45 : 60;
    if (now - last < minGap) return;
    this.lastSfx.set(id, now);
    switch (id) {
      case 'click':
        this.tone(880, 0.06, 'triangle', 0.12 * vol, 0, 660);
        break;
      case 'tab':
        this.tone(660, 0.05, 'triangle', 0.08 * vol);
        break;
      case 'hover':
        this.tone(1200, 0.03, 'sine', 0.03 * vol);
        break;
      case 'open':
        this.tone(520, 0.08, 'triangle', 0.1, 0, 780);
        this.tone(780, 0.1, 'triangle', 0.08, 0.06, 1040);
        break;
      case 'close':
        this.tone(700, 0.08, 'triangle', 0.08, 0, 460);
        break;
      case 'place_small':
        this.noiseBurst(0.12, 900, 0.25 * vol);
        this.tone(220, 0.12, 'sine', 0.2 * vol, 0, 140);
        break;
      case 'place_big':
        this.noiseBurst(0.3, 500, 0.4 * vol);
        this.tone(140, 0.3, 'sine', 0.35 * vol, 0, 70);
        this.tone(420, 0.15, 'triangle', 0.1 * vol, 0.08, 520);
        break;
      case 'path':
        this.noiseBurst(0.08, 1800, 0.15 * vol, 'bandpass', 0, 2);
        break;
      case 'dig':
        this.noiseBurst(0.25, 300, 0.4 * vol);
        this.tone(90, 0.2, 'sine', 0.2 * vol, 0, 60);
        break;
      case 'demolish':
        for (let i = 0; i < 4; i++) this.noiseBurst(0.25, 400 + i * 300, 0.25 * vol, 'lowpass', i * 0.05);
        this.tone(80, 0.4, 'sawtooth', 0.12 * vol, 0, 40);
        break;
      case 'track':
        this.tone(320, 0.06, 'square', 0.06 * vol);
        this.noiseBurst(0.08, 2500, 0.12 * vol, 'bandpass', 0.02, 3);
        break;
      case 'error':
        this.tone(180, 0.18, 'sawtooth', 0.12 * vol);
        this.tone(150, 0.2, 'sawtooth', 0.1 * vol, 0.08);
        break;
      case 'cash':
        this.tone(1568, 0.08, 'square', 0.05 * vol);
        this.tone(2093, 0.18, 'square', 0.05 * vol, 0.06);
        this.noiseBurst(0.08, 6000, 0.06 * vol, 'highpass', 0.04);
        break;
      case 'hire':
        this.tone(523, 0.1, 'triangle', 0.15);
        this.tone(659, 0.1, 'triangle', 0.15, 0.08);
        this.tone(784, 0.18, 'triangle', 0.15, 0.16);
        break;
      case 'quest':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.16, i * 0.09));
        break;
      case 'levelup':
        [392, 523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.35, 'square', 0.07, i * 0.08));
        [1047, 1319, 1568].forEach((f, i) => this.tone(f, 0.6, 'triangle', 0.12, 0.5 + i * 0.02));
        break;
      case 'achievement':
        [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.14, i * 0.07));
        break;
      case 'boost':
        this.tone(400, 0.4, 'sine', 0.15, 0, 1600);
        this.noiseBurst(0.4, 3000, 0.08, 'highpass');
        break;
      case 'breakdown':
        this.tone(200, 0.35, 'sawtooth', 0.15, 0, 60);
        this.noiseBurst(0.3, 700, 0.3, 'lowpass', 0.1);
        break;
      case 'thunder': {
        const d = 0.3 + Math.random() * 0.8;
        this.noiseBurst(2.8, 140, 0.9, 'lowpass', d, 0.7, this.ambBus);
        this.noiseBurst(0.5, 900, 0.35, 'lowpass', d, 1, this.ambBus);
        break;
      }
      case 'scream':
        this.screams(vol);
        break;
      case 'dialog':
        this.tone(600 + Math.random() * 200, 0.04, 'triangle', 0.05);
        break;
      case 'coin':
        this.tone(1319, 0.06, 'square', 0.05);
        this.tone(1760, 0.14, 'square', 0.05, 0.05);
        break;
      case 'fw_launch':
        // mortar thump and a rising whistle
        this.noiseBurst(0.18, 260, 0.35 * vol, 'lowpass', 0, 0.8, this.ambBus);
        if (Math.random() < 0.5) this.tone(500 + Math.random() * 200, 1.1, 'sine', 0.035 * vol, 0.05, 1900 + Math.random() * 500, this.ambBus);
        break;
      case 'fw_boom':
        this.noiseBurst(1.8, 150, 0.85 * vol, 'lowpass', 0, 0.7, this.ambBus);
        this.noiseBurst(0.35, 1100, 0.3 * vol, 'lowpass', 0, 1, this.ambBus);
        // crackle as the stars burn
        for (let k = 0; k < 7; k++) this.noiseBurst(0.035, 3500 + Math.random() * 2500, 0.07 * vol, 'bandpass', 0.35 + Math.random() * 1.3, 3, this.ambBus);
        break;
      case 'shutter':
        this.noiseBurst(0.04, 3200, 0.35 * vol, 'highpass', 0, 0.7);
        this.noiseBurst(0.06, 1800, 0.25 * vol, 'bandpass', 0.07, 1.2);
        break;
      case 'splash':
        // a boat hitting the run-out: low thump, then a hiss of falling spray
        this.noiseBurst(0.25, 220, 0.6 * vol, 'lowpass', 0, 0.8);
        this.noiseBurst(1.4, 2600, 0.32 * vol, 'highpass', 0.03, 0.6);
        this.noiseBurst(0.9, 900, 0.22 * vol, 'bandpass', 0.15, 0.9);
        break;
      case 'fw_salute':
        this.noiseBurst(0.9, 600, 0.9 * vol, 'lowpass', 0, 0.6, this.ambBus);
        this.noiseBurst(2.2, 110, 0.7 * vol, 'lowpass', 0.02, 0.7, this.ambBus);
        break;
    }
  }

  private screams(vol: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    for (let k = 0; k < 3; k++) {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 8;
      const base = 900 + Math.random() * 900;
      f.frequency.setValueAtTime(base, t + k * 0.08);
      f.frequency.linearRampToValueAtTime(base * 1.4, t + 0.6 + k * 0.08);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.25 * vol, t + 0.1 + k * 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2 + k * 0.08);
      s.connect(f).connect(g).connect(this.sfxBus);
      s.start(t, Math.random());
      s.stop(t + 1.4);
    }
  }

  // ------------------------------------------------------------------ continuous
  /**
   * @param crowd 0..1 density of guests near camera
   * @param day 0..1 (1 = full daylight)
   * @param rain 0..1
   * @param wind 0..1
   * @param coaster nearest running coaster: { dist, speed, chain }
   */
  update(dt: number, crowd: number, day: number, rain: number, wind: number, coaster: { dist: number; speed: number; chain: boolean } | null, music: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.crowd.gain.setTargetAtTime(0.06 * Math.min(1, crowd) ** 0.7, t, 0.5);
    this.crowdFilter.frequency.setTargetAtTime(480 + Math.sin(t * 0.7) * 80, t, 0.3);
    this.rainGain.gain.setTargetAtTime(rain * 0.12, t, 0.8);
    this.windGain.gain.setTargetAtTime(wind * 0.06, t, 1.0);
    // birds by day
    this.birdT -= dt;
    if (day > 0.4 && rain < 0.3 && this.birdT <= 0) {
      this.birdT = 1.5 + Math.random() * 5;
      const f = 2200 + Math.random() * 1800;
      const n = 2 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) this.tone(f * (1 + Math.random() * 0.15), 0.07 + Math.random() * 0.05, 'sine', 0.025 * day, i * 0.11, f * (0.75 + Math.random() * 0.5), this.ambBus);
    }
    // crickets at night
    this.cricketT -= dt;
    if (day < 0.3 && rain < 0.3 && this.cricketT <= 0) {
      this.cricketT = 0.4 + Math.random() * 0.9;
      const f = 4200 + Math.random() * 600;
      for (let i = 0; i < 3; i++) this.tone(f, 0.03, 'sine', 0.012 * (1 - day), i * 0.05, undefined, this.ambBus);
    }
    // coaster
    if (coaster && coaster.dist < 120) {
      const near = 1 - coaster.dist / 120;
      this.rumble.gain.setTargetAtTime(Math.min(0.25, (coaster.speed / 25) * 0.25) * near * near, t, 0.15);
      this.rumbleFilter.frequency.setTargetAtTime(90 + coaster.speed * 9, t, 0.1);
      if (coaster.chain) {
        this.clackT -= dt;
        if (this.clackT <= 0) {
          this.clackT = 0.12;
          this.noiseBurst(0.03, 2400, 0.14 * near, 'bandpass', 0, 4);
        }
      }
      if (coaster.speed > 17 && Math.random() < dt * 0.25 * near) this.play('scream', near);
    } else this.rumble.gain.setTargetAtTime(0, t, 0.3);
    // music
    this.musicOn = music;
    if (music) this.musicTick(dt);
  }

  // ------------------------------------------------------------------ band organ (carousel)
  private organT = 0;
  private organStep = 0;
  organ(dt: number, vol: number) {
    if (!this.ctx || vol <= 0.01) {
      this.organStep = 0;
      return;
    }
    this.organT -= dt;
    if (this.organT > 0) return;
    const beat = 60 / 150; // waltz
    this.organT += beat;
    if (this.organT < -0.5) this.organT = beat;
    const s = this.organStep++;
    const mtf = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
    const v = vol * vol;
    const bar = Math.floor(s / 3) % 8;
    const chords = [[0, 4, 7], [0, 4, 7], [5, 9, 12], [5, 9, 12], [7, 11, 14], [7, 11, 14], [0, 4, 7], [7, 11, 14]];
    const ch = chords[bar];
    const root = 53; // F3
    const b = s % 3;
    if (b === 0) this.tone(mtf(root - 12 + ch[0]), 0.35, 'triangle', 0.18 * v);
    else {
      this.tone(mtf(root + ch[1]), 0.18, 'square', 0.035 * v);
      this.tone(mtf(root + ch[2]), 0.18, 'square', 0.035 * v);
    }
    const mel = [12, 16, 19, 21, 19, 16, 17, 21, 24, 23, 19, 16, 14, 17, 21, 19, 16, 12, 11, 14, 19, 16, 12, 7];
    const note = root + 12 + mel[s % mel.length];
    this.tone(mtf(note), beat * 0.9, 'square', 0.03 * v);
    this.tone(mtf(note) * 2.003, beat * 0.8, 'sine', 0.035 * v);
    this.tone(mtf(note) * 0.5, beat * 0.9, 'sine', 0.02 * v);
  }

  // ------------------------------------------------------------------ generative music
  private musicTick(dt: number) {
    const bpm = 112;
    const stepDur = 60 / bpm / 2; // eighth notes
    this.musicT -= dt;
    if (this.musicT > 0) return;
    this.musicT += stepDur;
    if (this.musicT < -0.5) this.musicT = stepDur;
    const s = this.step++;
    // chord progression I - V - vi - IV in C major, 8 steps each
    const prog = [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]];
    const bar = Math.floor(s / 8) % 4;
    const ch = prog[bar];
    const root = 48; // C3
    const mtf = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
    const bus = this.musicBus;
    const beat = s % 8;
    // bass on 1 and 5 (oom-pah)
    if (beat === 0 || beat === 4) this.tone(mtf(root - 12 + ch[0]), 0.3, 'triangle', 0.22, 0, undefined, bus);
    if (beat === 2 || beat === 6) this.tone(mtf(root + ch[1]), 0.12, 'square', 0.035, 0, undefined, bus), this.tone(mtf(root + ch[2]), 0.12, 'square', 0.035, 0, undefined, bus);
    // calliope-like melody: pentatonic walk over chord tones
    const scale = [0, 2, 4, 7, 9, 12, 14, 16];
    const phrase = Math.floor(s / 32) % 3;
    const pattern = [
      [0, -1, 2, -1, 4, 3, 2, -1],
      [4, -1, 5, 4, 2, -1, 1, 0],
      [5, 6, 7, -1, 6, 4, 2, -1],
    ][phrase];
    const ni = pattern[beat];
    if (ni >= 0) {
      const note = root + 12 + scale[(ni + bar * 2) % scale.length];
      this.tone(mtf(note), 0.22, 'sine', 0.06, 0, undefined, bus);
      this.tone(mtf(note) * 2.01, 0.16, 'sine', 0.02, 0, undefined, bus);
    }
    // glockenspiel sparkle
    if (beat === 7 && bar === 3) this.tone(mtf(root + 36 + ch[2]), 0.5, 'sine', 0.03, 0, undefined, bus);
    // soft shaker
    if (beat % 2 === 1) this.noiseBurst(0.04, 7000, 0.015, 'highpass', 0, 1, bus);
  }
}

export const audio = new AudioEngine();
(window as any).__sfx = (id: string) => audio.play(id);
