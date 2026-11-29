/**
 * Weather: seasonal temperature, Markov weather states, rain, storms and lightning.
 */
import type { Park } from './park';
import { clamp, lerp } from '../util/math';

export type WeatherKind = 'sunny' | 'partly' | 'cloudy' | 'rain' | 'storm' | 'snow';

export const WEATHER_LABEL: Record<WeatherKind, string> = {
  sunny: 'Sunny',
  partly: 'Partly cloudy',
  cloudy: 'Overcast',
  rain: 'Rain',
  storm: 'Thunderstorm',
  snow: 'Snow',
};

// average temperature (°C) per month
const MONTH_TEMP = [3, 4, 8, 12, 16, 20, 23, 22, 18, 13, 8, 4];

export class Weather {
  kind: WeatherKind = 'sunny';
  next: WeatherKind = 'sunny';
  /** 0..1 smooth transition values used by rendering */
  cloud = 0.2;
  overcast = 0;
  rain = 0;
  snow = 0;
  wind = 0.3;
  temperature = 18;
  private timer = 60;
  lightningT = 0;
  /** set when a lightning strike should flash */
  onLightning?: () => void;
  /** forced sunny days remaining (Golden Ticket boost) */
  forcedSun = 0;
  /** rainy scenario modifier */
  rainBias = 0;

  constructor(private park: Park) {}

  get raining() {
    return this.rain > 0.3;
  }

  arrivalFactor(): number {
    const t = this.temperature;
    let f = 1;
    if (this.kind === 'rain') f *= 0.6;
    if (this.kind === 'storm') f *= 0.35;
    if (this.kind === 'snow') f *= 0.5;
    if (t < 5) f *= 0.55;
    else if (t < 10) f *= 0.8;
    else if (t > 30) f *= 0.85;
    return f;
  }

  private transition() {
    const m = this.park.clock.month;
    const summer = m >= 5 && m <= 7;
    const winter = m === 11 || m <= 1;
    const r = Math.random();
    const rb = this.rainBias;
    if (this.forcedSun > 0) {
      this.next = r < 0.7 ? 'sunny' : 'partly';
      return;
    }
    switch (this.kind) {
      case 'sunny':
        this.next = r < 0.55 ? 'sunny' : r < 0.85 ? 'partly' : 'cloudy';
        break;
      case 'partly':
        this.next = r < 0.35 ? 'sunny' : r < 0.7 - rb * 0.2 ? 'partly' : r < 0.88 - rb * 0.2 ? 'cloudy' : 'rain';
        break;
      case 'cloudy':
        this.next = r < 0.3 - rb * 0.2 ? 'partly' : r < 0.55 - rb * 0.2 ? 'cloudy' : r < 0.9 ? (winter && Math.random() < 0.5 ? 'snow' : 'rain') : summer ? 'storm' : 'rain';
        break;
      case 'rain':
        this.next = r < 0.4 - rb * 0.2 ? 'cloudy' : r < 0.8 ? 'rain' : summer ? 'storm' : 'cloudy';
        break;
      case 'storm':
        this.next = r < 0.6 ? 'rain' : 'cloudy';
        break;
      case 'snow':
        this.next = r < 0.5 ? 'cloudy' : winter ? 'snow' : 'cloudy';
        break;
    }
    if (this.next === 'snow' && !winter) this.next = 'rain';
  }

  update(dt: number) {
    const p = this.park;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 90 + Math.random() * 150;
      this.transition();
      if (this.next !== this.kind) {
        const prev = this.kind;
        this.kind = this.next;
        if (this.kind === 'storm') p.addNews('A thunderstorm is rolling in. Guests will head for cover.', 'bad');
        else if (this.kind === 'rain' && prev !== 'storm') p.addNews('It has started to rain.', 'info');
        else if (this.kind === 'sunny' && (prev === 'rain' || prev === 'storm')) p.addNews('The sun is out again!', 'good');
      }
    }
    // targets
    const tgt = {
      sunny: [0.12, 0, 0, 0.2],
      partly: [0.45, 0.05, 0, 0.35],
      cloudy: [0.85, 0.45, 0, 0.45],
      rain: [0.95, 0.65, 0.75, 0.6],
      storm: [1, 0.9, 1, 0.95],
      snow: [0.95, 0.55, 0, 0.4],
    }[this.kind];
    const k = 1 - Math.exp(-dt / 25);
    this.cloud = lerp(this.cloud, tgt[0], k);
    this.overcast = lerp(this.overcast, tgt[1], k);
    this.rain = lerp(this.rain, tgt[2], k * 1.4);
    this.wind = lerp(this.wind, tgt[3], k);
    this.snow = lerp(this.snow, this.kind === 'snow' ? 1 : 0, k);
    // temperature
    const c = p.clock;
    const mf = c.yearFrac * 12;
    const m0 = Math.floor(mf) % 12;
    const m1 = (m0 + 1) % 12;
    const base = lerp(MONTH_TEMP[m0], MONTH_TEMP[m1], mf - Math.floor(mf));
    const diurnal = Math.sin(((c.hour - 9) / 24) * Math.PI * 2) * 4;
    const wet = this.kind === 'rain' || this.kind === 'storm' ? -3 : this.kind === 'sunny' ? 2 : 0;
    this.temperature = lerp(this.temperature, base + diurnal + wet, 1 - Math.exp(-dt / 30));
    // lightning
    if (this.kind === 'storm') {
      this.lightningT -= dt;
      if (this.lightningT <= 0) {
        this.lightningT = 6 + Math.random() * 18;
        this.onLightning?.();
      }
    }
    this.temperature = clamp(this.temperature, -10, 40);
  }

  daily() {
    if (this.forcedSun > 0) this.forcedSun--;
  }
}
