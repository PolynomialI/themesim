/**
 * Fireworks shows: booked from the Park window, launched at nightfall from the middle of the
 * park. Guests cheer (happiness, a second wind) and word of mouth brings extra visitors the next day.
 */
import type { Park } from './park';
import type { GuestSystem } from './guests';
import type { Weather } from './weather';
import { DAY_SECONDS } from './clock';
import { TILE } from './world';
import { unlockLevel } from '../data/defs';

export const FIREWORKS_COST = 2500;
/** show length in game seconds */
export const SHOW_LENGTH = 48;
const HOUR = DAY_SECONDS / 24;

export interface FireworksShow {
  start: number;
  seed: number;
  /** launch site (meters) */
  x: number;
  y: number;
  z: number;
}

export class Fireworks {
  /** game time the booked show starts (0 = nothing booked) */
  bookedFor = 0;
  show: FireworksShow | null = null;
  /** day index of the last show (one show per night) */
  lastDay = -1;
  private postponed = 0;
  private cheered = new Set<number>();
  /** called when a show starts (rendering hooks in here) */
  onStart?: (s: FireworksShow) => void;

  constructor(private park: Park, private guests: GuestSystem, private weather: Weather) {}

  get unlocked(): boolean {
    return this.park.isUnlocked('feature_fireworks');
  }

  /** Why a show can't be booked right now, or null */
  blocker(): string | null {
    const p = this.park;
    if (!this.unlocked) return `Fireworks unlock at level ${unlockLevel('feature_fireworks')}.`;
    if (this.show) return 'The show is running now!';
    if (this.bookedFor) return 'A show is already booked for tonight.';
    if (this.lastDay === this.day()) return 'One show per night. Book the next one tomorrow.';
    if (!p.finance.canAfford(FIREWORKS_COST)) return 'Not enough money.';
    return null;
  }

  private day(): number {
    const c = this.park.clock;
    return Math.floor((c.t / DAY_SECONDS) + c.startHour / 24 - 4 / 24);
  }

  /** Book tonight's show (starts at 21:00, or right away if it's already dark) */
  book(): string | null {
    const err = this.blocker();
    if (err) return err;
    const p = this.park;
    const c = p.clock;
    p.finance.spend('marketing', FIREWORKS_COST);
    const h = c.hour;
    const dark = h >= 20.5 || h < 3.5;
    this.bookedFor = dark ? c.t + 2 : c.t + (((21 - h) % 24) + 24) % 24 * HOUR;
    this.postponed = 0;
    p.addNews(dark ? 'Fireworks show starting in a moment!' : 'Fireworks show booked for 21:00 tonight.', 'good');
    return null;
  }

  /** Where shells are launched: the middle of the park's paths */
  private launchSite(): { x: number; y: number; z: number } {
    const w = this.park.world;
    let sx = 0;
    let sz = 0;
    let n = 0;
    for (let i = 0; i < w.pathType.length; i++)
      if (w.pathType[i]) {
        sx += i % w.size;
        sz += Math.floor(i / w.size);
        n++;
      }
    const e = w.parkEntrance;
    const tx = n ? sx / n : e.x;
    const tz = n ? sz / n : e.z - 10;
    const x = (tx + 0.5) * TILE;
    const z = (tz + 0.5) * TILE;
    return { x, y: w.heightAt(x, z), z };
  }

  update(dt: number) {
    const p = this.park;
    const c = p.clock;
    if (this.bookedFor && c.t >= this.bookedFor) {
      if (this.weather.raining || this.weather.kind === 'storm') {
        if (this.postponed < 3) {
          this.postponed++;
          this.bookedFor = c.t + HOUR;
          p.addNews('Too wet for fireworks. The show is postponed by an hour.', 'bad');
        } else {
          this.bookedFor = 0;
          p.finance.earn('refund', FIREWORKS_COST / 2);
          p.addNews('The fireworks were rained off. Half the cost was refunded.', 'bad');
        }
      } else {
        this.bookedFor = 0;
        this.lastDay = this.day();
        this.show = { start: c.t, seed: Math.floor(p.rng.next() * 1e9), ...this.launchSite() };
        this.cheered.clear();
        p.counters.fireworks = (p.counters.fireworks ?? 0) + 1;
        p.addNews('The fireworks show has begun!', 'good', { x: this.show.x, z: this.show.z });
        this.onStart?.(this.show);
      }
    }
    if (this.show) {
      const t = c.t - this.show.start;
      if (t > SHOW_LENGTH) {
        this.show = null;
        this.guests.buzz = 0.3;
        p.addNews(`${this.cheered.size} guests loved the fireworks. Word is spreading!`, 'good');
        return;
      }
      for (const g of this.guests.list) {
        if (!g.inPark) continue;
        g.happiness = Math.min(100, g.happiness + dt * 0.45);
        g.energy = Math.min(100, g.energy + dt * 0.12);
        if (!this.cheered.has(g.id) && p.rng.next() < dt * 0.08) {
          this.cheered.add(g.id);
          this.guests.think(g, 'fireworks', 0);
        }
      }
    }
    // word of mouth fades over about a day
    this.guests.buzz = Math.max(0, this.guests.buzz - dt / DAY_SECONDS * 0.3);
  }

  serialize() {
    return { bookedFor: this.bookedFor, lastDay: this.lastDay, show: this.show };
  }

  load(d: any) {
    if (!d) return;
    this.bookedFor = d.bookedFor ?? 0;
    this.lastDay = d.lastDay ?? -1;
    this.show = d.show ?? null;
  }
}
