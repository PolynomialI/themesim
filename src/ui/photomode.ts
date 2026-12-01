/**
 * Photo mode: hides the interface, lets the player frame a shot (left-drag orbits, right-drag
 * pans, wheel zooms), adds depth of field focused on what the camera looks at, colour filters,
 * freeze-time and hide-guests switches, and saves the picture as a PNG.
 */
import type { Session } from '../game/session';
import { h, btn, toggle } from './dom';
import { offerFile } from '../game/saves';

type Grade = Parameters<Session['gfx']['setGrade']>[0];

const FILTERS: { id: string; name: string; grade: Grade; swatch: string }[] = [
  { id: 'none', name: 'Natural', grade: {}, swatch: 'linear-gradient(135deg,#7ac45a,#3aa8ff)' },
  { id: 'vivid', name: 'Vivid', grade: { sat: 1.4, contrast: 1.1, vignette: 0.32 }, swatch: 'linear-gradient(135deg,#ff3a7a,#ffd23a,#3ad0ff)' },
  { id: 'warm', name: 'Golden', grade: { sat: 1.15, tint: [1.1, 1.0, 0.84], vignette: 0.36 }, swatch: 'linear-gradient(135deg,#ffb84a,#ff7a3a)' },
  { id: 'cool', name: 'Crisp', grade: { sat: 1.05, tint: [0.9, 1.0, 1.12], contrast: 1.06 }, swatch: 'linear-gradient(135deg,#8ad0ff,#3a6ad8)' },
  { id: 'dreamy', name: 'Dreamy', grade: { sat: 1.2, tint: [1.08, 0.97, 1.08], contrast: 0.9, vignette: 0.45 }, swatch: 'linear-gradient(135deg,#ffb8e8,#b89aff)' },
  { id: 'vintage', name: 'Vintage', grade: { sat: 0.72, tint: [1.1, 1.0, 0.8], contrast: 0.9, grain: 0.07, vignette: 0.7 }, swatch: 'linear-gradient(135deg,#d8b87a,#8a6a3a)' },
  { id: 'noir', name: 'Noir', grade: { mono: 1, contrast: 1.3, grain: 0.05, vignette: 0.65 }, swatch: 'linear-gradient(135deg,#f2f2f2,#1a1a1a)' },
];

export class PhotoMode {
  active = false;
  private bar: HTMLElement;
  private flash: HTMLElement;
  private filter = 'none';
  private freeze = true;
  private dof = true;
  private guests = true;
  private wasPaused = false;
  private chips = new Map<string, HTMLElement>();

  constructor(private s: Session, private uiRoot: HTMLElement) {
    const g = s.gfx;
    const blur = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(g.photo.blur), 'data-tip': 'How strong the background blur is' }) as HTMLInputElement;
    blur.addEventListener('input', () => (g.photo.blur = Number(blur.value)));
    const filters = h('div', { cls: 'ph-filters' });
    for (const f of FILTERS) {
      const c = h('button', { cls: 'ph-filter', 'data-tip': f.name + ' filter' }, h('i', { style: `background:${f.swatch}` }), f.name);
      c.addEventListener('click', () => this.setFilter(f.id));
      this.chips.set(f.id, c);
      filters.append(c);
    }
    const sw = (label: string, get: () => boolean, set: (v: boolean) => void, tip: string) => h('label', { cls: 'ph-sw', 'data-tip': tip }, toggle(get(), set), label);
    this.bar = h('div', { cls: 'photo-bar' },
      h('div', { cls: 'ph-row' },
        h('div', { cls: 'ph-title' }, 'Photo mode', h('span', { text: 'Left-drag to orbit, right-drag to pan, scroll to zoom' })),
        btn('Take photo', () => this.capture(), 'yellow', 'camera', 'Save this view as a picture'),
        btn('', () => this.exit(), 'ghost round', 'close', 'Leave photo mode (Esc)'),
      ),
      h('div', { cls: 'ph-row' },
        sw('Depth of field', () => this.dof, (v) => { this.dof = v; if (this.active) g.photo.dof = v; }, 'Blur what is nearer or further than the point you are looking at'),
        h('label', { cls: 'ph-sw ph-blur' }, 'Blur', blur),
        sw('Freeze time', () => this.freeze, (v) => this.setFreeze(v), 'Pause the park while you frame your shot'),
        sw('Guests', () => this.guests, (v) => this.setGuests(v), 'Show or hide the guests'),
      ),
      filters,
    );
    this.flash = h('div', { cls: 'photo-flash' });
    this.bar.hidden = true;
    uiRoot.append(this.bar, this.flash);
    this.setFilter('none');
  }

  toggle() {
    if (this.active) this.exit();
    else this.enter();
  }

  enter() {
    if (this.active) return;
    this.active = true;
    this.s.setTool(null);
    this.s.ui.closeDrawer();
    this.uiRoot.classList.add('photo-mode');
    this.bar.hidden = false;
    this.wasPaused = this.s.paused;
    if (this.freeze) this.s.paused = true;
    this.s.gfx.photo.dof = this.dof;
    this.s.view.showThoughts = false;
    this.s.audio.play('open');
  }

  exit() {
    if (!this.active) return;
    this.active = false;
    this.uiRoot.classList.remove('photo-mode');
    this.bar.hidden = true;
    this.s.paused = this.wasPaused;
    this.s.ui.speedChanged();
    this.s.gfx.photo.dof = false;
    this.s.view.showThoughts = true;
    this.s.gfx.setGrade({});
    this.setGuests(true);
    this.filter = 'none';
    for (const [id, c] of this.chips) c.classList.toggle('on', id === 'none');
  }

  private setFilter(id: string) {
    this.filter = id;
    const f = FILTERS.find((x) => x.id === id)!;
    if (this.active || id === 'none') this.s.gfx.setGrade(f.grade);
    for (const [k, c] of this.chips) c.classList.toggle('on', k === id);
  }

  private setFreeze(v: boolean) {
    this.freeze = v;
    if (this.active) this.s.paused = v ? true : this.wasPaused;
  }

  private setGuests(v: boolean) {
    this.guests = v;
    this.s.view.people.group.visible = v;
  }

  /** keep the focus on what the camera is looking at */
  update() {
    if (!this.active) return;
    const cam = this.s.gfx.camera.position;
    this.s.gfx.photo.focus = cam.distanceTo(this.s.cam.target);
  }

  async capture() {
    const g = this.s.gfx;
    g.render(0);
    const canvas = g.renderer.domElement;
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    this.flash.classList.remove('go');
    void this.flash.offsetWidth;
    this.flash.classList.add('go');
    this.s.audio.play('shutter');
    if (!blob) return this.s.ui.toasts.show('Could not capture the picture.', 'bad');
    const p = this.s.sim.park;
    const name = `${p.name} ${p.clock.dateString()}`.replace(/[^\w\- ]+/g, '').trim() || 'ThemeSim';
    const r = await offerFile(name + '.png', blob);
    if (r === 'saved') this.s.ui.toasts.show('Photo saved', 'good', 'camera');
    else if (r === 'unavailable') this.s.ui.toasts.show('Saving pictures is not available here.', 'bad');
  }
}
