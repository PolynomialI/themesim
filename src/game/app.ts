/**
 * App shell: loading screen, main menu with live park backdrop, new game / load flows.
 */
import * as THREE from 'three';
import { Graphics } from '../render/graphics';
import { loadQuality, applyPreset, saveQuality } from '../render/quality';
import { generateTextures } from '../render/assets';
import { GameSim, NewGameOptions } from '../sim/game';
import { ParkView } from '../render/parkview';
import { Session } from './session';
import { buildSamplePark } from '../devscene';
import { TILE } from '../sim/world';
import { h, btn, ic, toggle, loadUiZoom } from '../ui/dom';
import { icon } from '../ui/icons';
import { SCENARIOS } from '../data/scenarios';
import { listSaves, loadGame, importSave, loadLatestAutosave } from './saves';
import { audio } from '../audio/audio';
import { formatNum } from '../util/math';
import { MapStyle } from '../sim/mapgen';
import '../ui/ui.css';

export class App {
  gfx!: Graphics;
  session: Session | null = null;
  private menuSim: GameSim | null = null;
  private menuView: ParkView | null = null;
  private menuEl: HTMLElement | null = null;
  private menuT = 0;
  private last = performance.now();
  private orbit = 0;

  constructor(private canvas: HTMLCanvasElement, private ui: HTMLElement) {
    (window as any).__app = this;
  }

  /** in-page error message (alert() is not available everywhere) */
  private notice(title: string, text: string) {
    const body = h('div', { cls: 'mb', style: 'text-align:center;font-weight:600', text });
    const o = this.modal(title, '#ff5a7a', body, [btn('OK', () => o.remove(), 'ghost')]);
  }

  async boot() {
    loadUiZoom();
    const load = h('div', { cls: 'loading' });
    const barI = h('i');
    const lbl = h('div', { cls: 'loadlbl', text: 'Warming up...' });
    load.append(h('div', { cls: 'box' }, h('div', { cls: 'logo', html: 'Theme<span>Sim</span>' }), h('div', { cls: 'tagline', text: 'Build the theme park of your dreams' }), h('div', { cls: 'loadbar' }, barI), lbl));
    this.ui.append(load);
    const q = loadQuality();
    const params = new URLSearchParams(location.search);
    if (params.get('q')) Object.assign(q, JSON.parse(params.get('q')!));
    await generateTextures(512, (p, l) => {
      barI.style.width = Math.round(p * 85) + '%';
      lbl.textContent = l + '...';
    });
    lbl.textContent = 'Building the park...';
    await new Promise((r) => setTimeout(r, 0));
    this.gfx = new Graphics(this.canvas, q);
    barI.style.width = '100%';
    if (params.get('demo')) {
      load.remove();
      const sim = buildSamplePark(7, 'meadow');
      for (let i = 0; i < 20 * Number(params.get('warm') || 90); i++) sim.tick(0.05);
      if (params.get('hour')) {
        const c = sim.park.clock;
        c.t += (((Number(params.get('hour')) - c.hour + 24) % 24) / 24) * 480;
      }
      this.beginSession(sim);
    } else if (params.get('autostart')) {
      load.remove();
      this.startGame({ mode: (params.get('autostart') as any) || 'story', style: (params.get('style') as MapStyle) || undefined, seed: Number(params.get('seed') || 0) || undefined, scenarioId: params.get('scenario') || undefined, allUnlocked: params.has('unlocked'), unlimitedMoney: params.has('unlimited') });
    } else {
      // reopening the game drops the player back into the park they were playing
      let resumed = false;
      if (wantsResume()) {
        try {
          this.loadFromData(await loadLatestAutosave());
          resumed = !!this.session;
        } catch (e) {
          console.warn('could not resume', e);
        }
      }
      if (!resumed) this.showMenu();
      load.style.transition = 'opacity .5s';
      load.style.opacity = '0';
      setTimeout(() => load.remove(), 500);
    }
    this.loop();
    (window as any).__ready = true;
  }

  private loop = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.session) this.session.update(dt);
    else if (this.menuSim && this.menuView) {
      this.menuT += dt;
      while (this.menuT > 0.05) {
        this.menuSim.tick(0.05);
        this.menuT -= 0.05;
      }
      this.orbit += dt * 0.04;
      const w = this.menuSim.park.world;
      const ent = w.parkEntrance;
      const cx = (ent.x + 0.5) * TILE;
      const cz = (ent.z - 15) * TILE;
      const cam = this.gfx.camera;
      cam.position.set(cx + Math.sin(this.orbit) * 95, w.heightAt(cx, cz) + 42, cz + Math.cos(this.orbit) * 95);
      cam.lookAt(cx, w.heightAt(cx, cz) + 6, cz);
      this.gfx.focus.set(cx, w.heightAt(cx, cz), cz);
      this.gfx.shadowSpan = 130;
      this.menuView.update(dt, 1);
      audio.update(dt, 0.4, 1 - this.gfx.sky.nightFactor, 0, 0.2, null, true);
    }
    this.gfx.render(dt);
    requestAnimationFrame(this.loop);
  };

  // ------------------------------------------------------------------ menu
  showMenu() {
    if (!this.menuSim) {
      this.menuSim = buildSamplePark(7, 'meadow');
      for (let i = 0; i < 20 * 120; i++) this.menuSim.tick(0.05);
      // golden hour
      const c = this.menuSim.park.clock;
      c.t += (((16.2 - c.hour + 24) % 24) / 24) * 480;
      this.menuSim.weather.kind = 'partly';
      this.menuView = new ParkView(this.menuSim, this.gfx);
      this.menuView.applyQuality(this.gfx.q);
    }
    this.renderMenu();
  }

  private renderMenu() {
    this.menuEl?.remove();
    const m = h('div', { cls: 'mainmenu' });
    const col = h('div', { cls: 'col' });
    m.append(h('div', { cls: 'logo', html: 'Theme<span>Sim</span>' }), h('div', { cls: 'tagline', text: 'Build the theme park of your dreams' }), col);
    const start = () => audio.start();
    listSaves().then((saves) => {
      if (saves.length) {
        const s = saves[0];
        const b = btn(`Continue: ${s.name}`, async () => {
          start();
          try {
            this.loadFromData(await loadGame(s.slot));
          } catch (e) {
            this.notice('Could not load', (e as Error).message);
          }
        }, 'green big', 'play');
        b.title = `${s.date} · ${formatNum(s.guests)} guests`;
        col.prepend(b);
      }
    });
    col.append(
      btn('Story Mode', () => { start(); this.startGame({ mode: 'story' }); }, 'purple big', 'heart'),
      btn('Sandbox', () => { start(); this.sandboxDialog(); }, 'big', 'terrain'),
      btn('Challenges', () => { start(); this.scenarioDialog(); }, 'orange big', 'flag'),
      btn('Load Game', () => { start(); this.loadDialog(); }, 'ghost big', 'folder'),
      btn('Settings', () => { start(); this.settingsDialog(); }, 'ghost big', 'gear'),
    );
    m.append(h('div', { cls: 'foot', text: 'All graphics, models and sounds are generated by code in real time.' }));
    this.ui.append(m);
    this.menuEl = m;
  }

  private modal(title: string, color: string, body: HTMLElement, foot: HTMLElement[], wide = false): HTMLElement {
    const o = h('div', { cls: 'overlay' });
    const mm = h('div', { cls: 'modal' }, h('div', { cls: 'mh', style: `--hb:${color}`, text: title }), body, h('div', { cls: 'mf' }, ...foot));
    if (wide) mm.style.width = 'min(820px, calc(100vw - 32px))';
    o.append(mm);
    o.addEventListener('click', (e) => {
      if (e.target === o) o.remove();
    });
    this.ui.append(o);
    return o;
  }

  private sandboxDialog() {
    const opts: NewGameOptions = { mode: 'sandbox', style: 'meadow', seed: Math.floor(Math.random() * 99999), unlimitedMoney: false, allUnlocked: true };
    const styles: [MapStyle, string, string][] = [['meadow', 'Meadow', '#6aae4a'], ['lake', 'Lake', '#3a8ae8'], ['forest', 'Forest', '#3f7a45'], ['canyon', 'Canyon', '#c87a4a'], ['island', 'Island', '#2ab8c8'], ['flat', 'Flatland', '#8aaa5a']];
    const body = h('div', { cls: 'mb' });
    const styleRow = h('div', { cls: 'scn-grid', style: 'grid-template-columns:repeat(3,1fr)' });
    const render = () => {
      styleRow.replaceChildren(
        ...styles.map(([id, label, col]) => {
          const c = h('div', { cls: 'scn', style: opts.style === id ? 'border-color:var(--c-sun)' : '' }, h('div', { cls: 'sh', style: `background:${col};height:56px`, text: label }));
          c.addEventListener('click', () => { opts.style = id; render(); });
          return c;
        }),
      );
    };
    render();
    const name = h('input', { type: 'text', value: 'My Dream Park', maxlength: '32', style: 'width:100%' }) as HTMLInputElement;
    const seed = h('input', { type: 'number', value: String(opts.seed), style: 'width:120px' }) as HTMLInputElement;
    body.append(
      h('div', { style: 'font:700 15px var(--display);margin-bottom:6px', text: 'Park name' }), name,
      h('div', { style: 'font:700 15px var(--display);margin:12px 0 6px', text: 'Landscape' }), styleRow,
      h('div', { cls: 'kv', style: 'margin-top:10px' }, h('span', { cls: 'k', text: 'Map seed' }), seed),
      h('div', { cls: 'kv' }, h('span', { cls: 'k', text: 'Unlimited money' }), toggle(false, (v) => (opts.unlimitedMoney = v))),
      h('div', { cls: 'kv' }, h('span', { cls: 'k', text: 'Everything unlocked' }), toggle(true, (v) => (opts.allUnlocked = v))),
    );
    const o = this.modal('New Sandbox Park', '#3aa8ff', body, [btn('Cancel', () => o.remove(), 'ghost'), btn('Build!', () => { o.remove(); opts.name = name.value.trim() || 'My Dream Park'; opts.seed = Number(seed.value) || 1; this.startGame(opts); }, 'green', 'play')]);
  }

  private scenarioDialog() {
    const body = h('div', { cls: 'mb' });
    const grid = h('div', { cls: 'scn-grid' });
    const colors: Record<string, string> = { meadow: 'linear-gradient(135deg,#7ad06a,#3a9a4a)', lake: 'linear-gradient(135deg,#5ab8f0,#2a6ad8)', canyon: 'linear-gradient(135deg,#e89a5a,#a8502a)', forest: 'linear-gradient(135deg,#5a9a5a,#2a5a3a)', island: 'linear-gradient(135deg,#5ae0d8,#2a8ab8)' };
    for (const s of SCENARIOS) {
      const c = h('div', { cls: 'scn' }, h('div', { cls: 'sh', style: `background:${colors[s.style] ?? '#888'}`, text: s.name }), h('div', { cls: 'sb' }, h('b', { text: s.objectives.map((o) => o.label).join(' · ') }), s.blurb, h('div', {}, h('span', { cls: 'diff ' + s.difficulty, text: s.difficulty }), h('span', { style: 'margin-left:8px;font:700 11px var(--display)', text: `${s.months} months · starts at level ${s.startLevel}` }))));
      c.addEventListener('click', () => { o.remove(); this.startGame({ mode: 'scenario', scenarioId: s.id }); });
      grid.append(c);
    }
    body.append(grid);
    const o = this.modal('Challenges', '#ff9a3a', body, [btn('Back', () => o.remove(), 'ghost')], true);
  }

  private loadDialog() {
    const body = h('div', { cls: 'mb' });
    const list = h('div', { cls: 'list' });
    body.append(list);
    listSaves().then((saves) => {
      if (!saves.length) list.append(h('div', { cls: 'li', text: 'No saved games yet.' }));
      for (const s of saves) {
        const li = h('div', { cls: 'li' }, ic(s.slot === 'autosave' ? 'rotate' : 'save', 22), h('div', { cls: 'main' }, h('div', { cls: 'a', text: s.slot === 'autosave' ? `Autosave: ${s.name}` : s.slot }), h('div', { cls: 'b', text: `${s.date} · ${formatNum(s.guests)} guests · Lv ${s.level}` })));
        li.addEventListener('click', async () => {
          o.remove();
          try {
            this.loadFromData(await loadGame(s.slot));
          } catch (e) {
            this.notice('Could not load', (e as Error).message);
          }
        });
        list.append(li);
      }
    });
    const file = h('input', { type: 'file', accept: '.themesim,.json', style: 'display:none' }) as HTMLInputElement;
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      if (!f) return;
      try {
        const data = await importSave(f);
        o.remove();
        this.loadFromData(data);
      } catch (e) {
        this.notice('Import failed', (e as Error).message);
      }
    });
    const o = this.modal('Load Game', '#5a6684', body, [btn('Back', () => o.remove(), 'ghost'), btn('Import file', () => file.click(), 'small', 'folder'), file]);
  }

  private settingsDialog() {
    const body = h('div', { cls: 'mb' });
    const q = this.gfx.q;
    const row = h('div', { cls: 'row' });
    const render = () => {
      row.replaceChildren(...(['verylow', 'low', 'medium', 'high', 'ultra'] as const).map((p) => btn({ verylow: 'Very Low', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' }[p], () => {
        const nq = applyPreset(this.gfx.q, p);
        saveQuality(nq);
        this.gfx.applyQuality(nq);
        this.menuView?.applyQuality(nq);
        render();
      }, this.gfx.q.preset === p ? 'small' : 'ghost small')));
    };
    render();
    const vol = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(audio.settings.master) }) as HTMLInputElement;
    vol.addEventListener('input', () => {
      audio.settings.master = Number(vol.value);
      audio.applySettings();
    });
    body.append(h('div', { style: 'font:700 15px var(--display);margin-bottom:6px', text: 'Graphics quality' }), row, h('div', { style: 'font-size:13.5px;color:var(--c-ink-2);font-weight:600;margin:6px 0 14px', text: 'More options (tree detail, shadows, reflections...) are in the in-game settings.' }), h('div', { style: 'font:700 15px var(--display);margin-bottom:6px', text: 'Volume' }), vol);
    void q;
    const o = this.modal('Settings', '#5a6684', body, [btn('Done', () => o.remove(), 'green')]);
  }

  // ------------------------------------------------------------------ sessions
  private clearMenu() {
    this.menuEl?.remove();
    this.menuEl = null;
    this.menuView?.dispose();
    this.menuView = null;
    this.menuSim = null;
    for (const o of this.ui.querySelectorAll('.overlay')) o.remove();
  }

  private beginSession(sim: GameSim) {
    this.clearMenu();
    this.session?.dispose();
    const ui = h('div', { cls: 'session-ui' });
    this.ui.append(ui);
    const s = new Session(this.gfx, sim, this.canvas, ui);
    setResume(true);
    s.onExit = () => {
      // quitting saves too; the menu's Continue button picks the park up again
      void s.autosave(true);
      setResume(false);
      s.dispose();
      ui.remove();
      this.session = null;
      this.showMenu();
    };
    this.session = s;
    (window as any).session = s;
  }

  startGame(opts: NewGameOptions) {
    const sim = new GameSim(opts.seed ?? Math.floor(Math.random() * 1e6));
    sim.newGame(opts);
    this.beginSession(sim);
  }

  loadFromData(data: any) {
    try {
      const sim = GameSim.deserialize(data);
      this.beginSession(sim);
      this.session?.ui.toasts.show(`Welcome back to ${sim.park.name}!`, 'good', 'heart');
    } catch (e) {
      console.error(e);
      this.notice('This save could not be loaded', (e as Error).message);
    }
  }
}

/** whether a park was open when the game was last closed (cleared by quitting to the menu) */
const RESUME_KEY = 'themesim.resume';
function wantsResume(): boolean {
  try {
    return localStorage.getItem(RESUME_KEY) === '1';
  } catch {
    return false;
  }
}
function setResume(on: boolean) {
  try {
    if (on) localStorage.setItem(RESUME_KEY, '1');
    else localStorage.removeItem(RESUME_KEY);
  } catch {
    /* storage blocked: the menu's Continue button still works */
  }
}

export { THREE, icon };
