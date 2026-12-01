/**
 * In-game UI: HUD, quest tracker, toolbar, build drawer, news, modals (dialog, level up, quest
 * complete, confirm), cursor tips and floating money.
 */
import { MapDock } from './minimap';
import './ui.css';
import type { Session } from '../game/session';
import { h, ic, btn, bar, WindowManager, Toasts, installTooltips, uiZoom } from './dom';
import { icon } from './icons';
import { portraitSVG } from './portraits';
import { thumbnail, swatch } from './thumbs';
import { formatMoney, formatNum, clamp } from '../util/math';
import { WEATHER_LABEL } from '../sim/weather';
import { MONTHS_SHORT } from '../sim/clock';
import { CHARACTERS, CHAPTERS, DialogLine } from '../data/story';
import { RIDES, SHOPS, SCENERY, COASTERS, FENCES, STAFF, StaffType, unlockLevel, UNLOCK_LEVEL, def, SceneryDef } from '../data/defs';
import { PATH_SURFACES, QUEUE_COST, Addon } from '../sim/world';
import { TerrainTool, PathTool, AddonTool, PlaceTool, LandTool, BulldozeTool, FenceTool, StationTool } from '../game/tools';
import { Entity, RideEntity } from '../sim/entities';
import { ActiveQuest, LevelUpInfo } from '../sim/progression';
import * as W from './windows';

type DrawerId = 'terrain' | 'paths' | 'gentle' | 'thrill' | 'coaster' | 'shops' | 'scenery' | 'staff' | 'land' | 'bulldoze' | 'facilities';

interface Modal {
  el: HTMLElement;
  advance(): void;
}

export class GameUI {
  /** minimap and map overlays */
  map!: MapDock;
  wm: WindowManager;
  toasts: Toasts;
  private hud!: HTMLElement;
  private els: Record<string, HTMLElement> = {};
  private drawer: HTMLElement | null = null;
  private drawerId: DrawerId | null = null;
  private drawerTab = '';
  private compact = false;
  private compactLabel = '';
  private tracker!: HTMLElement;
  private newsEl!: HTMLElement;
  private tipEl!: HTMLElement;
  private fpsEl!: HTMLElement;
  private rideBanner: HTMLElement | null = null;
  private modals: Modal[] = [];
  private t = 0;
  private fpsAcc = 0;
  private fpsN = 0;
  musicOn = true;
  private unsub: (() => void)[] = [];
  private shownNews = new Set<number>();
  private seenUnlocks = new Set<string>();

  constructor(private s: Session, private root: HTMLElement) {
    this.wm = new WindowManager(root);
    this.toasts = new Toasts(root);
    installTooltips(root);
    try {
      this.musicOn = localStorage.getItem('themesim.music') !== '0';
    } catch {
      /* ignore */
    }
    this.buildHud();
    this.buildToolbar();
    this.map = new MapDock(s);
    root.append(this.map.el);
    this.map.onToggle = (open) => (this.wm.rightInset = open && window.innerWidth > 900 ? 176 : 0);
    this.map.onToggle(this.map.isOpen);
    this.tracker = h('div', { cls: 'quest-tracker' });
    this.newsEl = h('div', { cls: 'news' });
    this.tipEl = h('div', { cls: 'cursor-tip' });
    this.tipEl.style.display = 'none';
    this.fpsEl = h('div', { cls: 'fps' });
    root.append(this.tracker, this.newsEl, this.tipEl, this.fpsEl);
    const p = s.sim.park;
    this.unsub.push(p.events.on('toast', (t) => this.toasts.show(t.text, t.kind ?? 'info')));
    this.unsub.push(p.events.on('news', (n) => this.pushNews(n)));
    s.sim.prog.onAchievement = (id) => W.achievementToast(this, id);
    s.sim.prog.onQuestComplete = (q) => this.questComplete(q);
    s.sim.onScenarioEnd = (sc) => this.scenarioEnd(sc.result === 'won');
    this.renderTracker();
  }

  dispose() {
    for (const u of this.unsub) u();
    this.wm.closeAll();
    this.root.replaceChildren();
  }

  get sim() {
    return this.s.sim;
  }

  // ------------------------------------------------------------------ HUD
  private buildHud() {
    const s = this.s;
    const lvl = h('div', { cls: 'level-badge', 'data-tip': 'Your level. Earn XP by building, welcoming guests and completing quests.', onclick: () => W.openProgress(this) });
    const lvlIn = h('div', { cls: 'inner', text: '1' });
    lvl.append(lvlIn, h('div', { cls: 'lbl', text: 'LEVEL' }));
    const name = h('div', { cls: 'name' });
    const stars = h('div', { cls: 'stars', 'data-tip': 'Park rating' });
    const title = h('div', { cls: 'park-title', style: 'cursor:pointer', onclick: () => W.openPark(this) }, name, stars);
    const money = h('div', { cls: 'chip money clickable', 'data-tip': 'Cash. Click for finances (F).', onclick: () => this.openFinances() });
    const tickets = h('div', { cls: 'chip clickable', 'data-tip': 'Golden Tickets. Spend them on exclusive items and boosts.', onclick: () => W.openTicketShop(this) });
    const guests = h('div', { cls: 'chip clickable', 'data-tip': 'Guests in the park', onclick: () => W.openGuestList(this) });
    const rating = h('div', { cls: 'chip clickable', 'data-tip': 'Park rating (0-1000)', onclick: () => W.openPark(this, 'rating') });
    const date = h('div', { cls: 'chip datechip clickable', 'data-tip': 'Date, time and weather', onclick: () => W.openPark(this, 'weather') });
    const speed = h('div', { cls: 'speed' });
    const speeds: [number, string, string][] = [[0, 'pause', 'Pause (Space)'], [1, 'play', 'Normal speed (1)'], [2, 'fast', 'Fast (2)'], [4, 'faster', 'Faster (3)'], [8, 'faster', 'Fastest (4)']];
    for (const [sp, ico, tip] of speeds) {
      const b = h('button', { html: icon(ico, 18), 'data-tip': tip, dataset: { sp: String(sp) } });
      if (sp === 8) b.innerHTML = icon('faster', 18) + '<b style="font:700 9px var(--display);margin-left:-4px">2</b>';
      b.addEventListener('click', () => {
        if (sp === 0) s.paused = !s.paused;
        else {
          s.speed = sp;
          s.paused = false;
        }
        this.speedChanged();
        s.audio.play('click');
      });
      speed.append(b);
    }
    const photo = btn('', () => s.photo.toggle(), 'ghost round', 'camera', 'Photo mode (K)');
    const gear = btn('', () => W.openSettings(this), 'ghost round', 'gear', 'Settings');
    const menu = btn('', () => W.openGameMenu(this), 'ghost round', 'menu', 'Menu');
    this.hud = h('div', { cls: 'hud-top' }, lvl, title, money, tickets, guests, rating, h('div', { cls: 'hud-spacer' }), h('div', { cls: 'hud-right' }, date, speed, photo, gear, menu));
    this.root.append(this.hud);
    Object.assign(this.els, { lvl, lvlIn, name, stars, money, tickets, guests, rating, date, speed });
    this.speedChanged();
    this.updateHud();
  }

  speedChanged() {
    const s = this.s;
    for (const b of this.els.speed.querySelectorAll('button')) {
      const sp = Number((b as HTMLElement).dataset.sp);
      b.classList.toggle('on', sp === 0 ? s.paused : !s.paused && s.speed === sp);
    }
  }

  private updateHud() {
    const sim = this.sim;
    const p = sim.park;
    const pr = sim.prog;
    this.els.lvlIn.textContent = String(pr.level);
    this.els.lvl.style.setProperty('--p', String(pr.level >= 30 ? 100 : (pr.xp / pr.xpToNext) * 100));
    this.els.lvl.dataset.tip = pr.level >= 30 ? 'Max level reached!' : `Level ${pr.level}: ${formatNum(pr.xp)} / ${formatNum(pr.xpToNext)} XP`;
    this.els.name.textContent = p.name;
    const sf = sim.rating.starFrac;
    this.els.stars.innerHTML = [0, 1, 2, 3, 4].map((i) => icon(sf >= i + 0.75 ? 'star' : sf >= i + 0.25 ? 'star' : 'starEmpty', 17)).join('');
    const m = p.finance.unlimited ? '∞' : formatMoney(p.finance.money);
    this.els.money.innerHTML = icon('coin', 26);
    this.els.money.append(m);
    this.els.money.classList.toggle('neg', p.finance.money < 0);
    this.els.tickets.innerHTML = icon('ticket', 26);
    this.els.tickets.append(String(pr.tickets));
    this.els.guests.innerHTML = icon('people', 24);
    this.els.guests.append(formatNum(sim.guests.count));
    const happy = sim.guests.averageHappiness();
    this.els.rating.innerHTML = icon(happy > 70 ? 'smile' : happy > 45 ? 'meh' : 'frown', 24);
    this.els.rating.append(String(sim.rating.value));
    const c = p.clock;
    const wk = sim.weather.kind;
    const night = this.s.gfx.sky.nightFactor > 0.6;
    const wi = wk === 'sunny' ? (night ? 'moon' : 'sun') : wk === 'partly' ? (night ? 'moon' : 'partly') : wk === 'cloudy' ? 'cloud' : wk;
    this.els.date.replaceChildren(
      h('div', { cls: 'row' }, ic(wi, 22), h('span', { cls: 't', text: `${c.timeString()}` }), h('span', { cls: 'd', text: `${Math.round(sim.weather.temperature)}°C` })),
      h('div', { cls: 'd', text: `${MONTHS_SHORT[c.month]} ${c.dayOfMonth} · Year ${c.year}` }),
    );
    this.els.date.dataset.tip = `${WEATHER_LABEL[wk]}, ${Math.round(sim.weather.temperature)}°C`;
  }

  // ------------------------------------------------------------------ tracker
  renderTracker() {
    const pr = this.sim.prog;
    const t = this.tracker;
    t.replaceChildren();
    const sc = this.sim.scenario;
    if (sc) {
      const card = h('div', { cls: 'qcard', onclick: () => W.openScenarioInfo(this) });
      card.append(h('div', { cls: 'qh' }, ic('flag', 30), h('div', {}, h('div', { cls: 'ch', text: `Challenge · ${sc.def.months - this.sim.park.clock.monthsElapsed} months left` }), h('div', { cls: 'tt', text: sc.def.name }))));
      sc.def.objectives.forEach((o, i) => {
        const tgt = this.sim.prog.objectiveTarget(o);
        const v = sc.progress[i] ?? 0;
        const done = v >= tgt;
        card.append(h('div', { cls: 'obj' + (done ? ' done' : '') }, h('div', { cls: 'lab' }, ic(done ? 'check' : 'pin', 14), o.label), bar(clamp(v / tgt, 0, 1), done ? '' : 'blue')));
      });
      t.append(card);
    }
    const q = pr.story;
    if (q) {
      const ch = q.def.chapter ?? 1;
      const card = h('div', { cls: 'qcard', onclick: () => this.openQuests() });
      const por = h('div', { cls: 'portrait', html: portraitSVG(q.def.giver, 'happy') });
      card.append(h('div', { cls: 'qh' }, por, h('div', {}, h('div', { cls: 'ch', text: `Chapter ${ch}: ${CHAPTERS[ch - 1].title}` }), h('div', { cls: 'tt', text: q.def.title }))));
      q.def.objectives.forEach((o, i) => {
        const tgt = pr.objectiveTarget(o);
        const v = q.progress[i] ?? 0;
        const done = v >= tgt;
        const valTxt = o.type === 'loan' || o.type === 'clean' ? '' : ` (${o.type === 'month_income' || o.type === 'cash' || o.type === 'park_value' ? formatMoney(Math.min(v, tgt)) : formatNum(Math.min(v, tgt))}/${o.type === 'month_income' || o.type === 'cash' || o.type === 'park_value' ? formatMoney(tgt) : formatNum(tgt)})`;
        card.append(h('div', { cls: 'obj' + (done ? ' done' : '') }, h('div', { cls: 'lab' }, ic(done ? 'check' : 'pin', 14), o.label + valTxt), bar(clamp(v / tgt, 0, 1), done ? '' : 'purple')));
      });
      if (q.def.hint) card.append(h('div', { cls: 'hint' }, ic('info', 14), q.def.hint));
      t.append(card);
    } else if (pr.storyDone && this.sim.park.mode === 'story') {
      t.append(h('div', { cls: 'qcard', onclick: () => this.openQuests() }, h('div', { cls: 'qh' }, ic('crown', 30), h('div', { cls: 'tt', text: 'Story complete! Keep building your dream park.' }))));
    }
    const dailyDone = pr.dailies.filter((d) => d.done).length;
    const sideReady = pr.side.filter((d) => d.done && !d.claimed).length;
    const claimable = pr.dailies.filter((d) => d.done && !d.claimed).length + sideReady;
    t.append(
      h(
        'div',
        { cls: 'qmini' },
        btn(`Quests${claimable ? ` (${claimable}!)` : ''}`, () => this.openQuests(), claimable ? 'yellow small' : 'ghost small', 'scroll'),
        btn(`Daily ${dailyDone}/${pr.dailies.length}`, () => this.openQuests('daily'), 'ghost small', 'calendar'),
      ),
    );
  }

  // ------------------------------------------------------------------ news
  private pushNews(n: { id: number; text: string; kind: string; at?: { x: number; z: number }; entityId?: number }) {
    if (this.shownNews.has(n.id)) return;
    this.shownNews.add(n.id);
    const iconName = n.kind === 'bad' ? 'warning' : n.kind === 'good' ? 'check' : n.kind === 'award' ? 'trophy' : n.kind === 'quest' ? 'scroll' : n.kind === 'level' ? 'level' : 'info';
    const el = h('div', { cls: 'n ' + n.kind }, ic(iconName, 18), n.text);
    el.addEventListener('click', () => {
      if (n.entityId) {
        const e = this.sim.park.entities.get(n.entityId);
        if (e) {
          this.openEntity(e);
          this.s.cam.jumpTo((e.x + 1) * 4, (e.z + 1) * 4);
        }
      } else if (n.at) this.s.cam.jumpTo(n.at.x, n.at.z);
      el.remove();
    });
    this.newsEl.append(el);
    while (this.newsEl.children.length > 4) this.newsEl.firstElementChild?.remove();
    setTimeout(() => {
      el.style.transition = 'opacity .5s';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 500);
    }, 9000);
  }

  // ------------------------------------------------------------------ toolbar
  private buildToolbar() {
    const tb = h('div', { cls: 'toolbar' });
    const mk = (id: string, label: string, iconName: string, color: string, dark: string, onClick: () => void, tip: string) => {
      const b = h('button', { cls: 'tbtn', 'data-tip': tip, dataset: { id } });
      const bub = h('div', { cls: 'bub', html: icon(iconName, 48) });
      b.style.setProperty('--b', color);
      void dark;
      b.append(bub, h('span', { cls: 'tl', text: label }));
      b.addEventListener('click', () => {
        this.s.audio.play('click');
        onClick();
      });
      return b;
    };
    const D = (id: DrawerId) => () => this.toggleDrawer(id);
    tb.append(
      mk('terrain', 'Land', 'terrain', '#7ac45a', '#4a9a3a', D('terrain'), 'Shape the terrain (T)'),
      mk('paths', 'Paths', 'path', '#c8a070', '#9a7448', D('paths'), 'Build footpaths and queues (P)'),
      mk('gentle', 'Rides', 'ferris', '#3aa8ff', '#1f7fd6', D('gentle'), 'Gentle and thrill rides'),
      mk('coaster', 'Coasters', 'coaster', '#ff5a7a', '#d8365a', D('coaster'), 'Design a roller coaster'),
      mk('shops', 'Shops', 'shop', '#ff9a3a', '#e0701a', D('shops'), 'Food, drinks, souvenirs and facilities'),
      mk('scenery', 'Scenery', 'tree', '#46c46a', '#2a9a4a', D('scenery'), 'Trees, flowers, fences and decorations'),
      mk('staff', 'Staff', 'staff', '#8a5af8', '#6234d8', D('staff'), 'Hire handymen, mechanics, guards and entertainers'),
      mk('land', 'Buy Land', 'land', '#e8b020', '#b8880a', D('land'), 'Buy land to expand the park'),
      mk('bulldoze', 'Demolish', 'bulldoze', '#7a8496', '#5a6476', D('bulldoze'), 'Remove things (B)'),
      h('div', { cls: 'tb-sep' }),
      mk('fin', 'Finance', 'chart', '#2fb8a8', '#1a8a7a', () => this.openFinances(), 'Finances (F)'),
      mk('park', 'Park', 'gate', '#5a6ad8', '#3a4ab0', () => W.openPark(this), 'Park management, marketing and pricing'),
      mk('rides', 'Rides', 'ride', '#3aa8ff', '#1f7fd6', () => W.openRideList(this), 'All rides and shops'),
      mk('quests', 'Quests', 'scroll', '#e8a020', '#c07a10', () => this.openQuests(), 'Quests (M)'),
      mk('trophy', 'Trophies', 'trophy', '#ffb020', '#d88a00', () => W.openAchievements(this), 'Achievements and awards'),
    );
    this.root.append(tb);
    this.els.toolbar = tb;
  }

  toggleDrawer(id: DrawerId) {
    if (this.drawerId === id) return this.closeDrawer();
    this.openDrawer(id);
  }

  closeDrawer() {
    this.drawer?.remove();
    this.drawer = null;
    this.drawerId = null;
    this.s.setTool(null);
    for (const b of this.els.toolbar.querySelectorAll('.tbtn')) b.classList.remove('on');
  }

  openDrawer(id: DrawerId, tab?: string) {
    this.drawer?.remove();
    this.drawerId = id;
    for (const b of this.els.toolbar.querySelectorAll('.tbtn')) b.classList.toggle('on', (b as HTMLElement).dataset.id === (id === 'thrill' ? 'gentle' : id === 'facilities' ? 'shops' : id));
    this.drawerTab = tab ?? '';
    this.compact = false;
    this.renderDrawer();
    this.s.audio.play('open');
  }

  refreshDrawer() {
    if (this.drawerId) this.renderDrawer();
  }

  private renderDrawer() {
    const id = this.drawerId!;
    this.drawer?.remove();
    const d = h('div', { cls: 'drawer' });
    const colors: Record<string, string> = { terrain: '#7ac45a', paths: '#c8a070', gentle: '#3aa8ff', thrill: '#3aa8ff', coaster: '#ff5a7a', shops: '#ff9a3a', facilities: '#ff9a3a', scenery: '#46c46a', staff: '#8a5af8', land: '#e8b020', bulldoze: '#7a8496' };
    d.style.setProperty('--hb', colors[id]);
    const titles: Record<string, string> = { terrain: 'Landscaping', paths: 'Paths', gentle: 'Rides', thrill: 'Rides', coaster: 'Roller Coasters', shops: 'Shops & Stalls', facilities: 'Shops & Stalls', scenery: 'Scenery', staff: 'Hire Staff', land: 'Buy Land', bulldoze: 'Demolish' };
    const tabs = h('div', { cls: 'tabs' });
    const head = h('div', { cls: 'dh' }, h('span', { cls: 't', text: titles[id] }), tabs, h('button', { cls: 'btn ghost small dx', html: icon('close', 14), onclick: () => this.closeDrawer() }));
    const cards = h('div', { cls: 'cards' });
    const opts = h('div', { cls: 'drawer-opts' });
    d.append(head, cards, opts);
    if (this.compact && this.s.tool.name !== 'inspect') {
      d.classList.add('compact');
      head.insertBefore(h('span', { cls: 'sel-label', text: this.compactLabel }), tabs);
      head.insertBefore(btn('Browse', () => { this.compact = false; this.renderDrawer(); }, 'ghost small', 'search'), head.lastChild);
      tabs.remove();
    }
    const tab = (tid: string, label: string) => {
      const b = h('button', { cls: 'tab' + (this.drawerTab === tid ? ' on' : ''), text: label, onclick: () => { this.drawerTab = tid; this.s.setTool(null); this.renderDrawer(); this.s.audio.play('tab'); } });
      tabs.append(b);
    };
    const level = this.sim.prog.level;
    const allU = this.sim.park.allUnlocked;
    const card = (key: string, name: string, price: string, thumb: () => string, onPick: () => void, lockLevel = 1, active = false, tip = '', iconName?: string) => {
      const locked = !allU && level < lockLevel;
      const c = h('div', { cls: 'card' + (locked ? ' locked' : '') + (active ? ' on' : ''), 'data-tip': tip || name });
      const th = h('div', { cls: 'thumb' });
      if (iconName) th.innerHTML = icon(iconName, 48);
      else {
        // defer thumbnail rendering to keep the drawer snappy
        requestAnimationFrame(() => {
          const url = thumb();
          if (url) th.replaceChildren(h('img', { src: url, alt: '' }));
          else th.innerHTML = icon('sparkle', 40);
        });
      }
      c.append(th, h('div', { cls: 'cn', text: name }), h('div', { cls: 'cp', html: price }));
      if (locked) c.append(h('div', { cls: 'lock' }, h('span', { html: icon('lock', 13) + ' Lv ' + lockLevel })));
      else if (lockLevel > 1 && lockLevel === level && !this.seenUnlocks.has(key)) c.append(h('div', { cls: 'new', text: 'NEW' }));
      c.addEventListener('click', () => {
        if (locked) {
          this.toasts.show(`Reach level ${lockLevel} to unlock ${name}`, 'bad', 'lock');
          this.s.audio.play('error');
          return;
        }
        this.seenUnlocks.add(key);
        this.s.audio.play('click');
        onPick();
        for (const x of cards.querySelectorAll('.card')) x.classList.remove('on');
        c.classList.add('on');
        if (this.s.tool.name !== 'inspect') {
          this.compact = true;
          this.compactLabel = name;
          this.renderDrawer();
        }
      });
      cards.append(c);
    };
    const coin = (v: number) => icon('coin', 14) + formatMoney(v);
    const sel = (key: string) => this.s.tool.name !== 'inspect' && (this.s.tool as any).__key === key;
    const use = (key: string, t: any) => {
      t.__key = key;
      this.s.setTool(t);
    };
    switch (id) {
      case 'terrain': {
        for (const [m, label, ico, tip] of [['raise', 'Raise', 'raise', 'Raise the ground'], ['lower', 'Lower', 'lower', 'Lower the ground (below water level makes a lake)'], ['level', 'Level', 'level2', 'Flatten an area'], ['smooth', 'Smooth', 'smooth', 'Smooth bumpy ground']] as const)
          card('t:' + m, label, '$5 / m', () => '', () => use('t:' + m, new TerrainTool(this.s, m)), 1, sel('t:' + m), tip, ico);
        const t = this.s.tool as TerrainTool;
        if (t instanceof TerrainTool) {
          opts.append('Brush size', h('div', { cls: 'stepper' }, h('button', { html: icon('minus', 15), onclick: () => { t.size = Math.max(1, t.size - 1); this.renderDrawer(); } }), h('span', { cls: 'val', text: `${t.size}×${t.size}` }), h('button', { html: icon('plus', 15), onclick: () => { t.size = Math.min(7, t.size + 1); this.renderDrawer(); } })), h('span', { text: '  [ and ] change brush size' }));
        }
        break;
      }
      case 'paths': {
        tab('', 'Footpaths');
        tab('queue', 'Queue Lines');
        tab('furniture', 'Furniture');
        if (this.drawerTab === 'furniture') {
          for (const [a, label, ico, cost, tip] of [[Addon.Bench, 'Bench', 'bench', 50, 'Tired guests rest here'], [Addon.Bin, 'Litter Bin', 'bin', 30, 'Keeps paths clean'], [Addon.Lamp, 'Lamp', 'lamp', 40, 'Lights the path at night'], [Addon.Sign, 'Signpost', 'pin', 20, 'Helps guests find their way: nobody gets lost near a signpost']] as const)
            card('a:' + a, label, coin(cost), () => '', () => use('a:' + a, new AddonTool(this.s, a)), 1, sel('a:' + a), tip, ico);
        } else {
          const q = this.drawerTab === 'queue';
          for (const ps of q ? [PATH_SURFACES[0]] : PATH_SURFACES)
            card('p:' + ps.id + q, q ? 'Queue Line' : ps.name, coin(q ? QUEUE_COST : ps.cost), () => swatch(q ? 'queue' : ps.tex), () => use('p:' + ps.id + q, new PathTool(this.s, ps.id, q)), 1, sel('p:' + ps.id + q), q ? 'Queue lines lead guests to a ride entrance' : `${ps.name} footpath`);
          const t = this.s.tool;
          if (t instanceof PathTool) {
            opts.append(ic('bridge', 18), 'Height', h('div', { cls: 'stepper' }, h('button', { html: icon('minus', 15), onclick: () => { t.height = Math.max(0, t.height - 1); this.renderDrawer(); } }), h('span', { cls: 'val', text: t.height ? `+${t.height}m` : 'Ground' }), h('button', { html: icon('plus', 15), onclick: () => { t.height = Math.min(12, t.height + 1); this.renderDrawer(); } })), h('span', { text: '  Raise paths into bridges. Drag to build lines.' }));
          }
        }
        break;
      }
      case 'gentle':
      case 'thrill': {
        tab('', 'Gentle');
        tab('thrill', 'Thrill');
        const grp = this.drawerTab === 'thrill' ? 'thrill' : 'gentle';
        for (const r of RIDES.filter((x) => x.group === grp))
          card(r.id, r.name, coin(r.cost), () => thumbnail('ride', r.id), () => use(r.id, new PlaceTool(this.s, r.id)), unlockLevel(r.id), sel(r.id), `${r.desc}\nExcitement ${r.excitement} · Intensity ${r.intensity} · Nausea ${r.nausea}`);
        opts.append(ic('rotate', 16), 'Press R to rotate. Entrance and exit gates must touch a path.');
        break;
      }
      case 'coaster': {
        for (const c of COASTERS)
          card('c:' + c.id, c.name, coin(c.stationCost), () => thumbnail('coaster', c.id), () => use('c:' + c.id, new StationTool(this.s, c.id, Math.min(4, c.maxCars))), UNLOCK_LEVEL['coaster_' + c.id] ?? 1, sel('c:' + c.id), c.desc);
        opts.append(ic('info', 16), 'Place the station (R rotates), then build the track piece by piece until the circuit closes.');
        break;
      }
      case 'shops':
      case 'facilities': {
        tab('', 'Food & Drink');
        tab('merch', 'Souvenirs');
        tab('facilities', 'Facilities');
        const t = this.drawerTab;
        const list = SHOPS.filter((x) => (t === 'facilities' ? x.group === 'facilities' || x.id === 'info' : t === 'merch' ? ['balloons', 'hats', 'souvenir'].includes(x.id) : x.group === 'shops' && !['balloons', 'hats', 'souvenir', 'info'].includes(x.id)));
        for (const sd of list) card(sd.id, sd.name, coin(sd.cost), () => thumbnail('shop', sd.id), () => use(sd.id, new PlaceTool(this.s, sd.id)), unlockLevel(sd.id), sel(sd.id), sd.desc);
        opts.append(ic('rotate', 16), 'Press R to rotate. The counter must face a path.');
        break;
      }
      case 'scenery': {
        const groups: [string, string][] = [['trees', 'Trees'], ['plants', 'Plants'], ['ornaments', 'Ornaments'], ['theming', 'Theming'], ['rocks', 'Rocks'], ['fences', 'Fences'], ['premium', '★ Exclusive']];
        for (const [g, label] of groups) tab(g === 'trees' ? '' : g, label);
        const g = this.drawerTab || 'trees';
        if (g === 'fences') {
          for (const f of FENCES) card('f:' + f.id, f.name, coin(f.cost), () => '', () => use('f:' + f.id, new FenceTool(this.s, f.id)), 1, sel('f:' + f.id), 'Click tile edges to place', f.icon);
          opts.append(ic('info', 16), 'Click near a tile edge to place a fence segment. Drag to place several.');
        } else {
          for (const sd of SCENERY.filter((x) => x.group === g)) {
            const tk = (sd as SceneryDef).tickets;
            card(sd.id, sd.name, coin(sd.cost) + (tk ? ' ' + icon('ticket', 14) + tk : ''), () => thumbnail(sd.kind === 'tree' ? 'tree' : 'prop', sd.kind === 'tree' ? sd.species! : sd.id), () => use(sd.id, new PlaceTool(this.s, sd.id)), unlockLevel(sd.id), sel(sd.id), sd.desc);
          }
          opts.append(ic('info', 16), 'Drag to plant several at once. Scenery near rides makes them more exciting.');
        }
        break;
      }
      case 'staff': {
        for (const t of Object.keys(STAFF) as StaffType[]) {
          const st = STAFF[t];
          const n = this.sim.staff.list.filter((x) => x.type === t).length;
          card('s:' + t, `${st.name} (${n})`, coin(st.wage) + '/mo', () => '', () => {
            const hired = this.sim.staff.hire(t);
            if (hired) this.toasts.show(`Hired ${hired.name.split(' (')[0]} the ${st.name.toLowerCase()}`, 'good', st.icon);
            this.renderDrawer();
          }, 1, false, `${st.desc}\nHiring fee ${formatMoney(st.hireCost)}, wage ${formatMoney(st.wage)} per month.`, st.icon);
        }
        opts.append(btn('Manage staff', () => W.openStaffList(this), 'ghost small', 'staff'));
        break;
      }
      case 'land': {
        this.s.setTool(Object.assign(new LandTool(this.s), { __key: 'land' }));
        cards.append(h('div', { style: 'padding:8px 4px;font-weight:600;color:var(--c-ink-2)' }, `Yellow land is for sale at ${formatMoney(this.sim.park.landPrice)} per tile. Red land can't be bought. Drag to select an area.`));
        break;
      }
      case 'bulldoze': {
        this.s.setTool(Object.assign(new BulldozeTool(this.s), { __key: 'bulldoze' }));
        cards.append(h('div', { style: 'padding:8px 4px;font-weight:600;color:var(--c-ink-2)' }, 'Click a ride or shop to demolish it (you get 60% back). Drag over an area to remove paths, scenery, furniture and fences.'));
        break;
      }
    }
    if (d.classList.contains('compact')) cards.remove();
    this.root.append(d);
    this.drawer = d;
  }

  toolChanged() {
    if (this.s.tool.name === 'inspect') {
      this.tipEl.style.display = 'none';
      for (const x of this.drawer?.querySelectorAll('.card') ?? []) x.classList.remove('on');
    }
    if (this.drawerId === 'terrain' || this.drawerId === 'paths') this.renderDrawer();
  }

  // ------------------------------------------------------------------ cursor tip / floaties
  cursorTip(x: number, y: number) {
    const t = this.s.tool;
    if (x < 0 || !t.tip) {
      this.tipEl.style.display = 'none';
      return;
    }
    this.tipEl.style.display = 'block';
    this.tipEl.textContent = t.tip;
    this.tipEl.classList.toggle('bad', t.tipBad);
    this.tipEl.style.left = x / uiZoom + 'px';
    this.tipEl.style.top = y / uiZoom + 'px';
  }

  floaty(text: string, x: number, y: number) {
    const f = h('div', { cls: 'floaty', text });
    f.style.left = x / uiZoom - 20 + 'px';
    f.style.top = y / uiZoom - 20 + 'px';
    this.root.append(f);
    setTimeout(() => f.remove(), 1500);
  }

  private fwBanner: HTMLElement | null = null;
  /** "Watch the show" prompt while fireworks are running */
  private updateFireworksBanner() {
    const show = this.sim.fireworks.show;
    if (show && !this.fwBanner) {
      const close = h('button', { cls: 'fw-x', html: icon('close', 18), title: 'Dismiss', onclick: () => { this.fwBanner?.remove(); this.fwBanner = h('div'); } });
      this.fwBanner = h('div', { cls: 'fw-banner' }, btn('Watch the fireworks', () => this.s.watchFireworks(), 'purple', 'sparkle'), close);
      this.root.append(this.fwBanner);
    } else if (!show && this.fwBanner) {
      this.fwBanner.remove();
      this.fwBanner = null;
    }
  }

  showRideCamBanner(on: boolean) {
    this.rideBanner?.remove();
    this.rideBanner = null;
    if (!on) return;
    this.rideBanner = h('div', { style: 'position:absolute;top:84px;left:50%;transform:translateX(-50%);z-index:60' }, btn('Exit ride camera (Esc)', () => this.s.exitFollow(), 'yellow', 'camera'));
    this.root.append(this.rideBanner);
  }

  // ------------------------------------------------------------------ windows (delegated)
  openEntity(e: Entity) {
    W.openEntity(this, e);
  }
  openGuest(id: number) {
    W.openGuest(this, id);
  }
  openStaff(id: number) {
    W.openStaff(this, id);
  }
  openFinances() {
    W.openFinances(this);
  }
  openQuests(tab = 'story') {
    W.openQuests(this, tab);
  }
  openHelp() {
    W.openHelp(this);
  }
  openCoasterBuilder(r: RideEntity) {
    W.openCoasterBuilder(this, r);
  }
  get session() {
    return this.s;
  }

  // ------------------------------------------------------------------ modals
  modalOpen() {
    return this.modals.length > 0;
  }
  advanceModal() {
    this.modals[this.modals.length - 1]?.advance();
  }
  private pushModal(m: Modal) {
    this.modals.push(m);
    this.root.append(m.el);
  }
  private popModal(m: Modal) {
    m.el.remove();
    this.modals = this.modals.filter((x) => x !== m);
  }

  confirm(title: string, text: string, onYes: () => void) {
    const o = h('div', { cls: 'overlay' });
    const m: Modal = {
      el: o,
      advance: () => this.popModal(m),
    };
    o.append(h('div', { cls: 'modal' }, h('div', { cls: 'mh', style: '--hb:#ff9a3a', text: title }), h('div', { cls: 'mb', style: 'text-align:center;font-weight:600', text }), h('div', { cls: 'mf' }, btn('Cancel', () => this.popModal(m), 'ghost'), btn('Yes', () => { this.popModal(m); onYes(); }, 'red', 'check'))));
    this.pushModal(m);
  }

  /** story dialog with typewriter text */
  dialog(lines: DialogLine[], title?: string, onClose?: () => void) {
    if (!lines.length) {
      onClose?.();
      return;
    }
    let i = 0;
    let typing: number | null = null;
    const wrap = h('div', { cls: 'dialog-wrap' });
    const por = h('div', { cls: 'portrait-big' });
    const who = h('span', { cls: 'who' });
    const role = h('span', { cls: 'role' });
    const txt = h('div', { cls: 'txt' });
    const dots = h('div', { cls: 'dots' });
    const nextBtn = btn('Next', () => m.advance(), 'purple', 'play');
    const box = h('div', { cls: 'dialog-box' });
    if (title) box.append(h('div', { cls: 'chap', text: title }));
    box.append(h('div', {}, who, role), txt, h('div', { cls: 'foot' }, dots, btn('Skip', () => close(), 'ghost small'), nextBtn));
    wrap.append(por, box);
    const overlay = h('div', { style: 'position:absolute;inset:0;z-index:105;background:linear-gradient(transparent 40%, rgba(10,16,32,.45))' });
    const container = h('div', { style: 'position:absolute;inset:0;z-index:105' }, overlay, wrap);
    const show = () => {
      const l = lines[i];
      const ch = CHARACTERS[l.who];
      por.innerHTML = portraitSVG(l.who, l.mood ?? 'neutral');
      who.textContent = ch.name;
      who.style.setProperty('--cc', ch.color);
      role.textContent = ch.role;
      dots.replaceChildren(...lines.map((_, k) => h('i', { cls: k === i ? 'on' : '' })));
      nextBtn.lastChild!.textContent = i === lines.length - 1 ? "Let's go!" : 'Next';
      let n = 0;
      txt.textContent = '';
      if (typing) clearInterval(typing);
      typing = window.setInterval(() => {
        n += 2;
        txt.textContent = l.text.slice(0, n);
        if (n % 6 === 0) this.s.audio.play('dialog');
        if (n >= l.text.length && typing) {
          clearInterval(typing);
          typing = null;
        }
      }, 22);
    };
    const close = () => {
      if (typing) clearInterval(typing);
      this.popModal(m);
      onClose?.();
    };
    const m: Modal = {
      el: container,
      advance: () => {
        if (typing) {
          clearInterval(typing);
          typing = null;
          txt.textContent = lines[i].text;
          return;
        }
        i++;
        if (i >= lines.length) close();
        else show();
      },
    };
    this.pushModal(m);
    show();
  }

  private confetti(container: HTMLElement) {
    const c = h('canvas', { cls: 'confetti' }) as HTMLCanvasElement;
    c.width = window.innerWidth;
    c.height = window.innerHeight;
    container.append(c);
    const g = c.getContext('2d')!;
    const cols = ['#ff5a7a', '#ffcf3f', '#3aa8ff', '#46c46a', '#8a5af8', '#ff9a3a'];
    const parts = Array.from({ length: 160 }, () => ({ x: c.width / 2 + (Math.random() - 0.5) * 200, y: c.height * 0.45, vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 16 - 4, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.4, c: cols[Math.floor(Math.random() * cols.length)], s: 5 + Math.random() * 6 }));
    let frames = 0;
    const tick = () => {
      g.clearRect(0, 0, c.width, c.height);
      for (const p of parts) {
        p.vy += 0.35;
        p.vx *= 0.99;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.r);
        g.fillStyle = p.c;
        g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        g.restore();
      }
      if (++frames < 200 && c.isConnected) requestAnimationFrame(tick);
      else c.remove();
    };
    tick();
  }

  levelUp(info: LevelUpInfo) {
    const o = h('div', { cls: 'overlay' });
    const m: Modal = { el: o, advance: () => this.popModal(m) };
    const grid = h('div', { cls: 'unlock-grid' });
    for (const u of info.unlocks) {
      let url = '';
      const d = (() => {
        try {
          return def(u.id);
        } catch {
          return null;
        }
      })();
      const cell = h('div', { cls: 'u' });
      const ph = h('div', { cls: 'ph', html: icon(u.id.startsWith('feature') ? 'loop' : u.id.startsWith('coaster') ? 'coaster' : 'sparkle', 34) });
      cell.append(ph, h('div', { text: u.name }));
      grid.append(cell);
      requestAnimationFrame(() => {
        if (d) url = thumbnail(d.kind === 'tree' ? 'tree' : d.kind === 'scenery' ? 'prop' : d.kind === 'shop' ? 'shop' : 'ride', d.kind === 'tree' ? (d as SceneryDef).species! : d.id);
        else if (u.id.startsWith('coaster_')) url = thumbnail('coaster', u.id.slice(8));
        if (url) ph.replaceWith(h('img', { src: url, alt: '' }));
      });
    }
    const body = h(
      'div',
      { cls: 'mb', style: 'text-align:center' },
      h('div', { cls: 'big-level', text: String(info.level) }),
      h('div', { style: 'font:700 17.5px var(--display);color:var(--c-ink-2);margin:6px 0 10px', text: 'You reached a new level!' }),
      h('div', { cls: 'reward-row' }, h('div', { cls: 'reward', html: icon('coin', 34) + formatMoney(info.rewards.cash ?? 0) }), h('div', { cls: 'reward', html: icon('ticket', 34) + '+' + (info.rewards.tickets ?? 0) })),
    );
    if (info.unlocks.length) body.append(h('div', { style: 'font:700 15.5px var(--display);margin-top:8px', text: 'Now unlocked:' }), grid);
    o.append(h('div', { cls: 'modal' }, h('div', { cls: 'mh', style: 'background:linear-gradient(#9a72ff,#6a3ae8)', text: 'LEVEL UP!' }), body, h('div', { cls: 'mf' }, btn('Awesome!', () => this.popModal(m), 'yellow big', 'sparkle'))));
    this.pushModal(m);
    this.confetti(o);
    this.refreshDrawer();
  }

  questComplete(q: ActiveQuest) {
    if (q.kind === 'story') {
      this.toasts.show(`Quest complete: ${q.def.title}!`, 'good', 'check');
      return;
    }
    this.toasts.show(`${q.kind === 'daily' ? 'Daily task' : 'Side quest'} complete: ${q.def.title}. Claim your reward!`, 'good', 'gift');
    this.renderTracker();
  }

  claimReward(q: ActiveQuest) {
    const r = q.def.rewards;
    this.sim.prog.claim(q);
    const o = h('div', { cls: 'overlay' });
    const m: Modal = { el: o, advance: () => this.popModal(m) };
    const row = h('div', { cls: 'reward-row' });
    if (r.cash) row.append(h('div', { cls: 'reward', html: icon('coin', 34) + formatMoney(r.cash) }));
    if (r.xp) row.append(h('div', { cls: 'reward', html: icon('level', 34) + r.xp + ' XP' }));
    if (r.tickets) row.append(h('div', { cls: 'reward', html: icon('ticket', 34) + '+' + r.tickets }));
    o.append(h('div', { cls: 'modal' }, h('div', { cls: 'mh', style: '--hb:#46c46a', text: 'Reward claimed!' }), h('div', { cls: 'mb', style: 'text-align:center' }, h('div', { style: 'font:700 17.5px var(--display)', text: q.def.title }), row), h('div', { cls: 'mf' }, btn('Great!', () => this.popModal(m), 'green big', 'check'))));
    this.pushModal(m);
    this.s.audio.play('coin');
    this.confetti(o);
  }

  private scenarioEnd(won: boolean) {
    const sc = this.sim.scenario!;
    const o = h('div', { cls: 'overlay' });
    const m: Modal = { el: o, advance: () => this.popModal(m) };
    o.append(
      h(
        'div',
        { cls: 'modal' },
        h('div', { cls: 'mh', style: `--hb:${won ? '#46c46a' : '#ff5a7a'}`, text: won ? 'Challenge Complete!' : 'Time\'s Up' }),
        h('div', { cls: 'mb', style: 'text-align:center;font-weight:600' }, won ? `You conquered ${sc.def.name}! +15 Golden Tickets, +3000 XP.` : `The objectives for ${sc.def.name} weren't met in time. You can keep playing this park freely.`),
        h('div', { cls: 'mf' }, btn('Keep playing', () => this.popModal(m), 'green'), btn('Main menu', () => { this.popModal(m); this.s.onExit?.(); }, 'ghost')),
      ),
    );
    this.pushModal(m);
    if (won) this.confetti(o);
  }

  // ------------------------------------------------------------------ per frame
  update(dt: number) {
    this.t += dt;
    this.wm.tick(dt);
    this.map.update(dt);
    const pr = this.sim.prog;
    // queued dialogs / level ups (held back while the player is building or dragging)
    if (!this.modalOpen() && !this.s.busy()) {
      const d = pr.dialogQueue.shift();
      if (d) this.dialog(d.lines, d.title, () => {
        d.onClose?.();
        this.renderTracker();
      });
      else {
        const lu = pr.levelUps.shift();
        if (lu) this.levelUp(lu);
      }
    }
    if (this.t > 0.25) {
      this.t = 0;
      this.updateFireworksBanner();
      this.updateHud();
      this.renderTracker();
    }
    // fps
    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc > 0.5) {
      this.fpsEl.style.display = this.s.gfx.q.showFps ? 'block' : 'none';
      this.fpsEl.textContent = `${Math.round(this.fpsN / this.fpsAcc)} FPS`;
      this.fpsAcc = 0;
      this.fpsN = 0;
    }
  }
}
