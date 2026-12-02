/**
 * All in-game windows.
 */
import * as THREE from 'three';
import type { GameUI } from './gameui';
import { h, ic, btn, bar, kv, toggle, stepper, uiZoom, setUiZoom } from './dom';
import { icon } from './icons';
import { portraitSVG } from './portraits';
import { formatMoney, formatNum, clamp } from '../util/math';
import { def, RideDef, ShopDef, ITEMS, STAFF, StaffType, COASTER, SceneryDef, unlockLevel, ALL_DEFS, UNLOCK_LEVEL, COASTERS, FEATURE_NAMES, RIDE_UPGRADES, SHOP_UPGRADES, UpgradeDef } from '../data/defs';
import { Entity, RideEntity, ShopEntity, hasUpgrade } from '../sim/entities';
import { FIREWORKS_COST } from '../sim/fireworks';
import { Finance, INCOME_CATS, EXPENSE_CATS, CAT_LABEL } from '../sim/finance';
import { CAMPAIGN_TYPES } from '../sim/management';
import { WEATHER_LABEL } from '../sim/weather';
import { ACHIEVEMENTS, BOOSTS, CHAPTERS, STORY, CHARACTERS } from '../data/story';
import { Guest, ThoughtKind, SHIRT_COLORS } from '../sim/guests';
import { PIECE, PIECES, PieceDef, nextState } from '../sim/track';
import { CoasterView } from '../render/coasterview';
import { PortalTool, PatrolTool } from '../game/tools';
import { styleAllows } from '../sim/coasterBuild';
import { FLAT_RIDE_PAINT, PAINT_PRESETS, hexCss } from '../render/models/rides';
import { PRESETS, applyPreset, saveQuality, QualitySettings } from '../render/quality';
import { saveGame, listSaves, loadGame, deleteSave, exportSave, importSave } from '../game/saves';
import { ActiveQuest } from '../sim/progression';

const COLORS = { ride: '#3aa8ff', shop: '#ff9a3a', guest: '#46c46a', staff: '#8a5af8', fin: '#2fb8a8', park: '#5a6ad8', quest: '#e8a020', trophy: '#ffb020', set: '#5a6684', coaster: '#ff5a7a' };

const pct = (v: number) => `${Math.round(v)}%`;
const ratingWord = (v: number) => (v < 2 ? 'Low' : v < 4 ? 'Medium' : v < 6 ? 'High' : v < 8 ? 'Very High' : 'Extreme');

// ------------------------------------------------------------------ helpers

function graph(canvas: HTMLCanvasElement, series: { data: number[]; color: string; label: string }[], opts: { zero?: boolean; fmt?: (v: number) => string } = {}) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || 340;
  const H = canvas.clientHeight || 130;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const g = canvas.getContext('2d')!;
  g.scale(dpr, dpr);
  g.clearRect(0, 0, W, H);
  let lo = Infinity, hi = -Infinity;
  for (const s of series) for (const v of s.data) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (opts.zero) lo = Math.min(lo, 0);
  if (!isFinite(lo)) return;
  if (hi - lo < 1e-6) hi = lo + 1;
  const pad = 22;
  const y = (v: number) => H - 14 - ((v - lo) / (hi - lo)) * (H - 26);
  g.strokeStyle = '#2a3449';
  g.lineWidth = 1;
  g.font = '600 10px Inter, sans-serif';
  g.fillStyle = '#8a94ae';
  for (let k = 0; k <= 3; k++) {
    const v = lo + ((hi - lo) * k) / 3;
    g.beginPath();
    g.moveTo(pad, y(v));
    g.lineTo(W - 4, y(v));
    g.stroke();
    g.fillText(opts.fmt ? opts.fmt(v) : v.toFixed(1), 2, y(v) - 2);
  }
  if (opts.zero && lo < 0) {
    g.strokeStyle = '#5a6684';
    g.beginPath();
    g.moveTo(pad, y(0));
    g.lineTo(W - 4, y(0));
    g.stroke();
  }
  series.forEach((s, si) => {
    g.strokeStyle = s.color;
    g.lineWidth = 2.2;
    g.beginPath();
    s.data.forEach((v, i) => {
      const x = pad + (i / Math.max(1, s.data.length - 1)) * (W - pad - 6);
      if (i === 0) g.moveTo(x, y(v));
      else g.lineTo(x, y(v));
    });
    g.stroke();
    g.fillStyle = s.color;
    g.fillText(s.label, pad + 4 + si * 90, 11);
  });
}

function thoughtText(ui: GameUI, k: ThoughtKind, ref: number): { text: string; icon: string } {
  const e = ref ? ui.sim.park.entities.get(ref) : undefined;
  const n = (e as any)?.name ?? 'that';
  const T: Record<ThoughtKind, [string, string]> = {
    ride_fun: [`${n} was fun!`, 'smile'],
    ride_great: [`${n} was amazing!`, 'heart'],
    ride_boring: [`${n} was a bit boring.`, 'meh'],
    ride_scary: [`${n} was way too intense!`, 'frown'],
    ride_sick: [`I feel sick after ${n}...`, 'frown'],
    ride_expensive: [`${n} costs too much.`, 'coin'],
    ride_queue: [`The queue for ${n} is too long.`, 'queue'],
    ride_broken: [`${n} is broken down!`, 'wrench'],
    hungry: ['I\'m hungry.', 'burger'],
    thirsty: ['I\'m thirsty.', 'drink'],
    toilet: ['I need a restroom!', 'toilet'],
    tired: ['I\'m tired. Time to go home.', 'moon'],
    sick: ['I don\'t feel well...', 'frown'],
    lost: ['I\'m lost!', 'search'],
    litter: ['This path is so dirty.', 'bin'],
    vomit: ['Ew! Someone was sick here.', 'frown'],
    crowded: ['It\'s too crowded.', 'people'],
    rain: ['I\'m getting soaked!', 'rain'],
    beautiful: ['What a beautiful park!', 'flower'],
    expensive_item: [`${n} is overpriced.`, 'coin'],
    great_value: [`Great prices at ${n}!`, 'heart'],
    cant_find: [`I can't find ${n}.`, 'search'],
    no_money: ['I\'m out of money.', 'coin'],
    park_expensive: ['The entrance fee is too high!', 'ticket'],
    park_great: ['I love this park!', 'heart'],
    want_go_home: ['I want to go home.', 'home'],
    yum: ['Yum, that was tasty!', 'smile'],
    refreshing: ['That was refreshing!', 'drink'],
    entertainer: ['That mascot is hilarious!', 'mask'],
    night: ['It\'s getting late.', 'moon'],
    vandal: ['This place is rubbish! *smash*', 'frown'],
    clean: ['Such a clean park!', 'broom'],
    ride_storm: [`${n} is closed until the storm passes.`, 'storm'],
    fireworks: ['Wow, what a fireworks show!', 'sparkle'],
    ride_splash: [`Splash! ${n} was perfect on a hot day.`, 'drink'],
    ride_cold: [`Brr, I got soaked on ${n} and now I'm freezing.`, 'snow'],
  };
  const [text, iconName] = T[k] ?? ['...', 'info'];
  return { text, icon: iconName };
}

// ------------------------------------------------------------------ entities

export function openEntity(ui: GameUI, e: Entity) {
  if (e.kind === 'ride') return openRide(ui, e.id);
  if (e.kind === 'shop') return openShop(ui, e.id);
  const d = def(e.defId) as SceneryDef;
  ui.wm.open({
    id: 'ent:' + e.id,
    title: d.name,
    icon: d.icon,
    color: '#46c46a',
    width: 300,
    render: (b) => {
      b.append(h('div', { cls: 'sec' }, h('div', { style: 'font-size:14px;font-weight:600;color:var(--c-ink-2)', text: d.desc }), kv('Scenery value', String(d.sceneryValue)), kv('Refund if removed', formatMoney(Math.round(e.value * 0.5)))));
      const water = ui.sim.scenery.water.get(e.id);
      if (water !== undefined) b.append(h('div', { cls: 'sec' }, h('h4', {}, ic('water', 16), 'Watering'), bar(water / 100, water < 30 ? 'red' : 'blue'), h('div', { style: 'font-size:14.5px;margin-top:4px;color:var(--c-ink-2)', text: water < 30 ? 'Wilting! Handymen water gardens next to paths.' : 'Healthy' })));
      b.append(h('div', { cls: 'row' }, btn('Remove', () => { ui.sim.park.removeEntity(e.id); ui.wm.close('ent:' + e.id); }, 'red small', 'bulldoze')));
    },
  });
}

export function openRide(ui: GameUI, id: number) {
  const sim = ui.sim;
  const r0 = sim.park.entities.get(id) as RideEntity;
  if (!r0) return;
  const tracked = r0.rideType === 'tracked';
  ui.session.audio.play('open');
  ui.wm.open({
    id: 'ride:' + id,
    title: r0.name,
    icon: tracked ? 'coaster' : def(r0.defId).icon,
    color: tracked ? COLORS.coaster : COLORS.ride,
    width: 440,
    refresh: 1,
    tabs: [
      { id: 'main', label: 'Overview', icon: 'ride' },
      { id: 'stats', label: 'Stats', icon: 'chart' },
      { id: 'settings', label: 'Settings', icon: 'gear' },
      { id: 'upgrades', label: 'Upgrades', icon: 'bolt' },
    ],
    render: (b, tab) => {
      const r = sim.park.entities.get(id) as RideEntity | undefined;
      if (!r) {
        b.append('This ride no longer exists.');
        return;
      }
      const d = def(r.defId) as RideDef;
      const st = r.stats;
      if (tab === 'main') {
        const held = r.status === 'open' && r.weatherHold;
        const statusTxt = held ? 'Paused for storm' : { open: 'Open', closed: 'Closed', testing: 'Testing', broken: 'Broken down' }[r.status];
        const status = h('span', { cls: 'status-pill ' + (held ? 'testing' : r.status), html: icon(held ? 'storm' : r.status === 'open' ? 'check' : r.status === 'broken' ? 'wrench' : r.status === 'testing' ? 'test' : 'pause', 14) });
        status.append(statusTxt);
        const ctl = h('div', { cls: 'row' });
        if (r.status !== 'open')
          ctl.append(btn('Open', () => {
            const err = sim.rides.open(r);
            if (err) ui.toasts.show(err, 'bad');
            else ui.session.audio.play('quest');
          }, 'green small', 'play'));
        else ctl.append(btn('Close', () => sim.rides.close(r), 'ghost small', 'pause'));
        if (tracked) {
          ctl.append(btn('Test', () => {
            const err = sim.rides.test(r);
            if (err) ui.toasts.show(err, err.startsWith('Warning') ? 'info' : 'bad');
          }, 'orange small', 'test'));
          ctl.append(btn('Build', () => openCoasterBuilder(ui, r), 'small', 'coaster'));
        }
        ctl.append(btn('', () => (tracked ? ui.session.rideAlong(r.id) : ui.session.rideAlongFlat(r.id)) || ui.toasts.show('Nothing to ride yet', 'bad'), 'purple small', 'camera', 'Ride camera'));
        b.append(h('div', { cls: 'sec' }, h('div', { cls: 'row spread' }, status, ctl)));
        // ratings
        const rt = r.ratings;
        const rat = h('div', { cls: 'rating3' });
        for (const [label, v, col] of [['Excitement', rt.excitement, '#3aa8ff'], ['Intensity', rt.intensity, '#ff9a3a'], ['Nausea', rt.nausea, '#46c46a']] as [string, number, string][]) {
          rat.append(h('div', {}, h('div', { cls: 'n', style: `color:${col}`, text: rt.measured ? v.toFixed(2) : '?' }), h('div', { cls: 'l', text: label }), h('div', { cls: 'w', text: rt.measured ? ratingWord(v) : 'Not tested' })));
        }
        b.append(h('div', { cls: 'sec' }, h('h4', {}, ic('star', 16), 'Ratings'), rat, r.themeBonus > 0.05 ? h('div', { style: 'font-size:14.5px;margin-top:6px;color:var(--good);font-weight:700', text: `+${r.themeBonus.toFixed(2)} excitement from nearby scenery` }) : null));
        const q = sim.park.nav.queues.get(r.id);
        const cap = Math.max(1, d.capacity * (r.trains ?? 1));
        const wait = Math.round((r.queue.length / cap) * (d.cycle + 20) / 60 * 10) / 10;
        b.append(
          h('div', { cls: 'sec' },
            h('h4', {}, ic('people', 16), 'Riders'),
            kv('In queue', `${r.queue.length} guests (~${wait} min wait)`),
            kv('Queue line length', q && q.tiles.length ? `${q.tiles.length} tiles` : 'No queue path'),
            kv('Riders this month', formatNum(st.monthRiders)),
            kv('Total riders', formatNum(st.totalRiders)),
            kv('Satisfaction', pct(st.satisfaction), st.satisfaction > 65 ? 'good' : st.satisfaction < 40 ? 'bad' : ''),
          ),
        );
        b.append(
          h('div', { cls: 'sec' },
            h('h4', {}, ic('coin', 16), 'Money'),
            kv('Ticket price', formatMoney(r.price, true)),
            kv('Income this month', formatMoney(st.monthIncome)),
            kv('Total income', formatMoney(st.income)),
            kv('Running cost', formatMoney(d.runningCost) + ' / month'),
            kv('Total profit', formatMoney(st.income - st.runningCostTotal), st.income - st.runningCostTotal >= 0 ? 'good' : 'bad'),
          ),
        );
        if (!r.entrance || !r.exit) b.append(h('div', { cls: 'sec warn' }, h('div', { style: 'font-weight:700', text: 'This ride needs an entrance and an exit.' })));
      } else if (tab === 'upgrades') {
        b.append(upgradeSection(ui, r, RIDE_UPGRADES, () => ui.wm.wins.get('ride:' + id)?.rerender()));
      } else if (tab === 'stats') {
        b.append(
          h('div', { cls: 'sec' },
            h('h4', {}, ic('wrench', 16), 'Reliability'),
            bar(r.reliability, r.reliability > 0.75 ? '' : r.reliability > 0.55 ? 'yellow' : 'red'),
            kv('Reliability', pct(r.reliability * 100)),
            kv('Breakdowns', String(st.breakdowns)),
            kv('Downtime', `${Math.round(st.downtime / 60)} min`),
          ),
        );
        if (tracked && r.ratings.measured) {
          b.append(
            h('div', { cls: 'sec' },
              h('h4', {}, ic('bolt', 16), 'Measurements'),
              kv('Max speed', `${((st.maxSpeed ?? 0) * 3.6).toFixed(0)} km/h`),
              kv('Average speed', `${((st.avgSpeed ?? 0) * 3.6).toFixed(0)} km/h`),
              kv('Ride time', `${(st.rideTime ?? 0).toFixed(0)} s`),
              kv('Track length', `${(st.length ?? 0).toFixed(0)} m`),
              kv('Max height', `${(st.maxHeight ?? 0).toFixed(1)} m`),
              kv('Highest drop', `${(st.highestDrop ?? 0).toFixed(1)} m`),
              kv('Drops', String(st.drops ?? 0)),
              kv('Inversions', String(st.inversions ?? 0)),
              ...(COASTER.get(r.styleId!)?.water ? [kv('Splashdowns', String(st.splashes ?? 0))] : []),
              kv('Max vertical G', `${(st.maxPosG ?? 1).toFixed(2)} g`, (st.maxPosG ?? 1) > 5 ? 'bad' : ''),
              kv('Min vertical G', `${(st.maxNegG ?? 1).toFixed(2)} g`),
              kv('Max lateral G', `${(st.maxLatG ?? 0).toFixed(2)} g`, (st.maxLatG ?? 0) > 2.3 ? 'bad' : ''),
              kv('Airtime', `${(st.airtime ?? 0).toFixed(1)} s`),
            ),
          );
          const gr = st.graph ?? [];
          for (const [label, key, col, unit] of [['Speed', 'v', '#3aa8ff', 'km/h'], ['Height', 'h', '#46c46a', 'm'], ['Vertical G', 'vg', '#ff5a7a', 'g'], ['Lateral G', 'lg', '#ff9a3a', 'g']] as [string, 'v' | 'h' | 'vg' | 'lg', string, string][]) {
            const c = h('canvas', { cls: 'graph' }) as HTMLCanvasElement;
            b.append(h('div', { cls: 'sec' }, h('h4', {}, label + ' (' + unit + ')'), c));
            requestAnimationFrame(() => graph(c, [{ data: gr.map((p) => (key === 'v' ? p.v * 3.6 : p[key])), color: col, label }], { zero: key === 'vg' }));
          }
        } else if (tracked) b.append(h('div', { cls: 'sec', text: 'Test the coaster to see detailed measurements and graphs.' }));
        else b.append(h('div', { cls: 'sec' }, kv('Capacity', `${d.capacity} riders`), kv('Cycle time', `${d.cycle} s`), kv('Base excitement', d.excitement.toFixed(2))));
      } else {
        b.append(
          h('div', { cls: 'sec' },
            h('h4', {}, ic('coin', 16), 'Ticket price'),
            h('div', { cls: 'row spread' }, stepper(() => formatMoney(r.price, true), () => (r.price = Math.max(0, Math.round((r.price - 0.25) * 4) / 4)), () => (r.price = Math.min(20, Math.round((r.price + 0.25) * 4) / 4))), h('span', { style: 'font-size:14.5px;color:var(--c-ink-2);font-weight:600', text: `Guests pay up to about ${formatMoney(0.6 + r.ratings.excitement * 0.75, true)}` })),
          ),
          h('div', { cls: 'sec' },
            h('h4', {}, ic('queue', 16), 'Operation'),
            h('div', { cls: 'row spread' }, 'Wait for riders', stepper(() => `${r.minWait}s`, () => (r.minWait = Math.max(3, r.minWait - 3)), () => (r.minWait = Math.min(60, r.minWait + 3)))),
            h('div', { cls: 'row spread', style: 'margin-top:8px' }, 'Inspect every', stepper(() => (r.inspectEvery ? `${r.inspectEvery} min` : 'Never'), () => (r.inspectEvery = Math.max(0, r.inspectEvery - 10)), () => (r.inspectEvery = Math.min(120, r.inspectEvery + 10)))),
          ),
        );
        if (tracked) {
          const style = COASTER.get(r.styleId!)!;
          b.append(
            h('div', { cls: 'sec' },
              h('h4', {}, ic('coaster', 16), 'Trains'),
              h('div', { cls: 'row spread' }, 'Trains', stepper(() => String(r.trains), () => { r.trains = Math.max(1, (r.trains ?? 1) - 1); sim.rides.resetCoaster(r); sim.park.events.emit('entityChanged', r); }, () => { r.trains = Math.min(style.maxTrains ?? 3, (r.trains ?? 1) + 1); sim.rides.resetCoaster(r); sim.park.events.emit('entityChanged', r); })),
              h('div', { cls: 'row spread', style: 'margin-top:8px' }, 'Cars per train', stepper(() => String(r.carsPerTrain), () => { r.carsPerTrain = Math.max(Math.min(2, style.maxCars), (r.carsPerTrain ?? 4) - 1); r.ratings.measured = false; sim.rides.resetCoaster(r); sim.park.events.emit('entityChanged', r); }, () => { const max = Math.min(style.maxCars, Math.floor((sim.builder.stationTiles(r).length * 4 - 1) / 2.6)); r.carsPerTrain = Math.min(max, (r.carsPerTrain ?? 4) + 1); r.ratings.measured = false; sim.rides.resetCoaster(r); sim.park.events.emit('entityChanged', r); })),
            ),
          );
          b.append(colorSection(r, () => sim.park.events.emit('entityChanged', r), [
            { key: 'a', label: 'Track', def: style.railColor, set: true },
            { key: 'b', label: 'Supports', def: style.supportColor, set: true },
            { key: 'c', label: 'Trains', def: style.carColor, set: true },
          ]));
        } else {
          const pd = FLAT_RIDE_PAINT[r.defId];
          if (pd)
            b.append(colorSection(r, () => sim.park.events.emit('entityChanged', r), [
              { key: 'a', label: pd.labels[0], def: pd.a },
              { key: 'b', label: pd.labels[1], def: pd.b },
              { key: 'c', label: pd.labels[2], def: pd.c, mixed: pd.mixed },
            ], true));
        }
        b.append(
          h('div', { cls: 'sec' },
            h('h4', {}, ic('gate', 16), 'Entrance & exit'),
            h('div', { cls: 'row' }, btn('Move entrance', () => ui.session.setTool(new PortalTool(ui.session, r, 'entrance')), 'ghost small', 'pin'), btn('Move exit', () => ui.session.setTool(new PortalTool(ui.session, r, 'exit')), 'ghost small', 'pin')),
          ),
          h('div', { cls: 'sec' },
            h('h4', {}, ic('info', 16), 'Name'),
            (() => {
              const inp = h('input', { type: 'text', value: r.name, maxlength: '28' }) as HTMLInputElement;
              inp.addEventListener('change', () => {
                r.name = inp.value.trim() || r.name;
                sim.park.events.emit('entityChanged', r);
                ui.wm.wins.get('ride:' + id)?.setTitle(r.name);
              });
              return inp;
            })(),
          ),
          h('div', { cls: 'row' }, btn('Demolish', () => ui.confirm(`Demolish ${r.name}?`, `You'll get back ${formatMoney(Math.round(r.value * 0.6))}.`, () => { sim.park.removeEntity(r.id); ui.wm.close('ride:' + id); ui.wm.close('builder'); }), 'red small', 'bulldoze')),
        );
      }
    },
  });
}

const RIDE_SWATCHES = [0xd83a3a, 0xe67e22, 0xf2c94c, 0x2fae6a, 0x1abc9c, 0x8ad0e8, 0x2f6ad8, 0x5a2a8a, 0x9b59b6, 0xff7eb6, 0x9a6a3a, 0xe9e9ee, 0x9aa0a8, 0x2a2f3a];
const MIXED_BG = 'conic-gradient(#d83a3a,#f2c94c,#2fae6a,#2f6ad8,#9b59b6,#d83a3a)';

interface ColorSlot {
  key: 'a' | 'b' | 'c';
  label: string;
  /** designed color, shown first (value 0 means "use the designed color") */
  def: number;
  /** slot paints vehicles in a mixed palette by default */
  mixed?: boolean;
  /** coasters store explicit colors instead of 0 */
  set?: boolean;
}

/** Ride window color editor: one swatch row per slot, plus optional preset schemes */
function colorSection(r: RideEntity, changed: () => void, slots: ColorSlot[], presets = false): HTMLElement {
  const rows: { sl: ColorSlot; row: HTMLElement }[] = [];
  const cur = (sl: ColorSlot) => (sl.set ? r.colors[sl.key] || sl.def : r.colors[sl.key]);
  const sync = () => {
    for (const { sl, row } of rows) for (const s of Array.from(row.children) as HTMLElement[]) s.classList.toggle('on', Number(s.dataset.v) === cur(sl));
  };
  const sec = h('div', { cls: 'sec' }, h('h4', {}, ic('sparkle', 16), 'Colors'));
  if (presets) {
    const pr = h('div', { cls: 'paint-presets' });
    for (const ps of PAINT_PRESETS) {
      const chip = h('button', { cls: 'paint-chip', 'data-tip': `Apply the ${ps.name} scheme` },
        h('span', { cls: 'pc-dots' }, ...slots.map((sl) => h('i', { style: `background:${ps[sl.key] ? hexCss(ps[sl.key]) : sl.mixed ? MIXED_BG : hexCss(sl.def)}` }))),
        ps.name,
      );
      chip.addEventListener('click', () => {
        r.colors.a = ps.a;
        r.colors.b = ps.b;
        r.colors.c = ps.c;
        sync();
        changed();
        (window as any).__sfx?.('click');
      });
      pr.append(chip);
    }
    sec.append(pr);
  }
  for (const sl of slots) {
    const row = h('div', { cls: 'swatches' });
    const mk = (v: number, bg: string, tip: string, extra = '') => {
      const s = h('div', { cls: 'swatch' + extra, style: `background:${bg}`, 'data-tip': tip });
      s.dataset.v = String(v);
      s.addEventListener('click', () => {
        r.colors[sl.key] = v;
        sync();
        changed();
      });
      row.append(s);
    };
    if (sl.set) mk(sl.def, hexCss(sl.def), 'Original color', ' def');
    else mk(0, sl.mixed ? MIXED_BG : hexCss(sl.def), sl.mixed ? 'Mixed colors (original)' : 'Original color', ' def');
    for (const c of RIDE_SWATCHES) if (c !== sl.def) mk(c, hexCss(c), '');
    rows.push({ sl, row });
    sec.append(h('div', { style: 'margin-bottom:8px' }, h('div', { style: 'font-size:13.5px;font-weight:700;margin-bottom:4px', text: sl.label }), row));
  }
  sync();
  return sec;
}

/** List of one-off upgrades with buy buttons */
function upgradeSection(ui: GameUI, e: RideEntity | ShopEntity, list: UpgradeDef[], changed: () => void): HTMLElement {
  const p = ui.sim.park;
  const sec = h('div', { cls: 'sec' }, h('h4', {}, ic('bolt', 16), 'Upgrades'));
  for (const u of list) {
    const owned = hasUpgrade(e, u.id);
    const locked = !p.isUnlocked('upgrade_' + u.id);
    const cost = p.upgradePrice(e, u);
    const action = owned
      ? h('span', { cls: 'status-pill open', html: icon('check', 14) }, 'Installed')
      : locked
        ? h('span', { cls: 'status-pill closed', html: icon('lock', 14) }, `Level ${unlockLevel('upgrade_' + u.id)}`)
        : btn(formatMoney(cost), () => {
            const err = p.buyUpgrade(e, u);
            if (err) ui.toasts.show(err, 'bad');
            else ui.session.audio.play('cash');
            changed();
          }, p.finance.canAfford(cost) ? 'green small' : 'ghost small', 'coin');
    sec.append(h('div', { cls: 'upg' + (owned ? ' owned' : locked ? ' locked' : '') }, ic(u.icon, 34), h('div', { cls: 'main' }, h('div', { cls: 'a', text: u.name }), h('div', { cls: 'b', text: u.desc })), action));
  }
  return sec;
}

export function openShop(ui: GameUI, id: number) {
  const sim = ui.sim;
  const s0 = sim.park.entities.get(id) as ShopEntity;
  if (!s0) return;
  ui.session.audio.play('open');
  ui.wm.open({
    id: 'shop:' + id,
    title: s0.name,
    icon: def(s0.defId).icon,
    color: COLORS.shop,
    width: 400,
    refresh: 1,
    render: (b) => {
      const s = sim.park.entities.get(id) as ShopEntity | undefined;
      if (!s) return;
      const d = def(s.defId) as ShopDef;
      const head = h('div', { cls: 'row spread' }, h('span', { cls: 'status-pill ' + (s.open ? 'open' : 'closed'), text: s.open ? 'Open' : 'Closed' }), btn(s.open ? 'Close' : 'Open', () => { s.open = !s.open; }, s.open ? 'ghost small' : 'green small', s.open ? 'pause' : 'play'));
      b.append(h('div', { cls: 'sec' }, head, h('div', { style: 'font-size:13.5px;color:var(--c-ink-2);font-weight:600;margin-top:8px', text: d.desc })));
      if (!d.facility || d.facility === 'toilet') {
        const items = h('div', { cls: 'sec' }, h('h4', {}, ic('sell', 16), d.facility ? 'Price' : 'Menu & prices'));
        for (const it of d.items) {
          const I = ITEMS[it];
          if (I.kind === 'service' && it !== 'toilet') continue;
          items.append(
            h('div', { cls: 'row spread', style: 'margin:5px 0' },
              h('div', {}, h('div', { style: 'font:700 15px var(--display)', text: I.name }), h('div', { style: 'font-size:14px;color:var(--c-ink-2);font-weight:600', text: I.cost ? `Costs ${formatMoney(I.cost, true)} · sold ${formatNum(s.stats.sold[it] ?? 0)}` : `Used ${formatNum(s.stats.sold[it] ?? 0)} times` })),
              stepper(() => formatMoney(s.prices[it], true), () => (s.prices[it] = Math.max(0, Math.round((s.prices[it] - 0.1) * 10) / 10)), () => (s.prices[it] = Math.min(30, Math.round((s.prices[it] + 0.1) * 10) / 10))),
            ),
          );
        }
        b.append(items);
      }
      b.append(
        h('div', { cls: 'sec' },
          h('h4', {}, ic('chart', 16), 'Business'),
          kv('Customers', formatNum(s.stats.customers)),
          kv('Being served', `${s.serving.length} / ${d.capacity + (hasUpgrade(s, 'kitchen') ? 1 : 0)}`),
          kv('Income this month', formatMoney(s.stats.monthIncome)),
          kv('Profit this month', formatMoney(s.stats.monthProfit), s.stats.monthProfit >= 0 ? 'good' : 'bad'),
          kv('Total income', formatMoney(s.stats.income)),
          kv('Upkeep', formatMoney(d.upkeep) + ' / month'),
        ),
        ...(d.facility && d.facility !== 'toilet' ? [] : [upgradeSection(ui, s, SHOP_UPGRADES, () => ui.wm.wins.get('shop:' + id)?.rerender())]),
        h('div', { cls: 'row' }, btn('Demolish', () => ui.confirm(`Demolish ${s.name}?`, `You'll get back ${formatMoney(Math.round(s.value * 0.6))}.`, () => { sim.park.removeEntity(s.id); ui.wm.close('shop:' + id); }), 'red small', 'bulldoze')),
      );
    },
  });
}

// ------------------------------------------------------------------ guests

export function openGuest(ui: GameUI, id: number) {
  const sim = ui.sim;
  ui.session.view.people.selectedId = id;
  ui.wm.open({
    id: 'guest',
    title: sim.guests.map.get(id)?.name ?? 'Guest',
    icon: 'user',
    color: COLORS.guest,
    width: 340,
    refresh: 0.5,
    onClose: () => {
      if (ui.session.view.people.selectedId === id) ui.session.view.people.selectedId = -1;
    },
    tabs: [
      { id: 'main', label: 'Status', icon: 'smile' },
      { id: 'thoughts', label: 'Thoughts', icon: 'heart' },
      { id: 'items', label: 'Items', icon: 'gift' },
    ],
    render: (b, tab) => {
      const g = sim.guests.map.get(id);
      if (!g || g.state === 'gone') {
        b.append(h('div', { cls: 'sec', text: 'This guest has left the park.' }));
        return;
      }
      ui.wm.wins.get('guest')?.setTitle(g.name);
      const activity = guestActivity(ui, g);
      if (tab === 'main') {
        const face = g.happiness > 70 ? 'smile' : g.happiness > 40 ? 'meh' : 'frown';
        b.append(h('div', { cls: 'sec' }, h('div', { cls: 'row spread' }, h('div', { cls: 'row' }, ic(face, 34), h('div', {}, h('div', { style: 'font:700 15px var(--display)', text: activity }), h('div', { style: 'font-size:14.5px;color:var(--c-ink-2);font-weight:600', text: `${g.child ? 'Child' : 'Adult'} · in park ${Math.round(g.visitT / 60)} min · spent ${formatMoney(g.spent, true)}` }))), btn('', () => ui.session.followGuest(g.id), 'small', 'camera', 'Follow'))));
        const needs = h('div', { cls: 'needs' });
        const row = (label: string, v: number, col: string) => needs.append(h('span', { text: label }), bar(v / 100, col));
        row('Happiness', g.happiness, g.happiness > 60 ? '' : g.happiness > 35 ? 'yellow' : 'red');
        row('Energy', g.energy, 'blue');
        row('Hunger', g.hunger, g.hunger > 70 ? 'red' : 'yellow');
        row('Thirst', g.thirst, g.thirst > 70 ? 'red' : 'yellow');
        row('Restroom', g.bladder, g.bladder > 70 ? 'red' : 'yellow');
        row('Nausea', g.nausea, g.nausea > 50 ? 'red' : 'purple');
        b.append(h('div', { cls: 'sec' }, h('h4', {}, ic('heart', 16), 'Feelings'), needs));
        b.append(h('div', { cls: 'sec' }, kv('Cash', formatMoney(g.money, true)), kv('Preferred intensity', g.intensityMax < 4 ? 'Gentle rides' : g.intensityMax < 7 ? 'Moderate rides' : 'Big thrills'), kv('Rides taken', String(Object.values(g.ridden).reduce((a, v) => a + v, 0)))));
      } else if (tab === 'thoughts') {
        const th = h('div', { cls: 'thoughts' });
        if (!g.thoughts.length) th.append(h('div', { cls: 'thought', text: 'Nothing on their mind yet.' }));
        for (const t of g.thoughts) {
          const x = thoughtText(ui, t.k, t.ref);
          th.append(h('div', { cls: 'thought' }, ic(x.icon, 18), x.text));
        }
        b.append(th);
      } else {
        const list = h('div', { cls: 'list' });
        const add = (n: string, i: string) => list.append(h('div', { cls: 'li' }, ic(i, 24), h('div', { cls: 'main' }, h('div', { cls: 'a', text: n }))));
        if (g.balloon >= 0) add('Balloon', 'balloon');
        if (g.hat >= 0) add('Sun hat', 'hat');
        if (g.umbrella >= 0) add('Umbrella', 'rain');
        if (g.hasMap) add('Park map', 'scroll');
        if (g.plush >= 0) add('Plush toy', 'gift');
        if (g.holding) add(ITEMS[g.holding].name, ITEMS[g.holding].kind === 'drink' ? 'drink' : 'burger');
        if (!list.children.length) list.append(h('div', { cls: 'li', text: 'Not carrying anything.' }));
        b.append(list);
      }
    },
  });
}

function guestActivity(ui: GameUI, g: Guest): string {
  const name = (id: number) => (ui.sim.park.entities.get(id) as any)?.name ?? 'something';
  switch (g.state) {
    case 'arriving':
      return 'Arriving at the park';
    case 'queuing':
      return `Queuing for ${name(g.queueRide)}`;
    case 'riding':
      return 'On a ride';
    case 'shopping':
      return `Buying from ${name(g.shopId)}`;
    case 'sitting':
      return 'Resting on a bench';
    case 'leaving':
      return 'Heading home';
    case 'sick':
      return 'Feeling sick';
    case 'watching':
      return 'Watching an entertainer';
    default:
      if (g.target === 'ride') return `Heading to ${name(g.targetId)}`;
      if (g.target === 'shop') return `Heading to ${name(g.targetId)}`;
      if (g.target === 'bench') return 'Looking for a bench';
      return g.holding ? `Enjoying a ${ITEMS[g.holding].name.toLowerCase()}` : 'Wandering around';
  }
}

export function openGuestList(ui: GameUI) {
  const sim = ui.sim;
  let sort: 'happy' | 'money' | 'name' = 'happy';
  let filter: 'all' | 'unhappy' | 'hungry' | 'broke' | 'queuing' = 'all';
  ui.wm.open({
    id: 'guests',
    title: 'Guests',
    icon: 'people',
    color: COLORS.guest,
    width: 400,
    refresh: 2,
    tabs: [
      { id: 'summary', label: 'Thoughts', icon: 'heart' },
      { id: 'list', label: 'List', icon: 'people' },
    ],
    render: (b, tab) => {
      const inPark = sim.guests.list.filter((g) => g.inPark && g.state !== 'gone');
      b.append(h('div', { cls: 'sec' }, kv('In park', formatNum(inPark.length)), kv('Average happiness', pct(sim.guests.averageHappiness())), kv('Total visitors', formatNum(sim.park.counters.totalGuests)), kv('Peak attendance', formatNum(sim.park.counters.peakGuests))));
      if (tab === 'summary') {
        const counts = new Map<string, { n: number; k: ThoughtKind; ref: number }>();
        const since = sim.park.clock.t - 600;
        for (const g of inPark) for (const t of g.thoughts) {
          if (t.t < since) continue;
          const key = t.k + ':' + t.ref;
          const c = counts.get(key);
          if (c) c.n++;
          else counts.set(key, { n: 1, k: t.k, ref: t.ref });
        }
        const sorted = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 14);
        const list = h('div', { cls: 'thoughts' });
        if (!sorted.length) list.append(h('div', { cls: 'thought', text: 'Guests haven\'t said much yet.' }));
        for (const c of sorted) {
          const x = thoughtText(ui, c.k, c.ref);
          list.append(h('div', { cls: 'thought' }, ic(x.icon, 18), h('span', { style: 'flex:1', text: x.text }), h('b', { style: 'font-family:var(--display)', text: `${c.n} guests` })));
        }
        b.append(list);
      } else {
        const bar2 = h('div', { cls: 'row', style: 'margin-bottom:8px' }, 'Sort by', ...(['happy', 'money', 'name'] as const).map((k) => btn(k === 'happy' ? 'Happiness' : k === 'money' ? 'Cash' : 'Name', () => { sort = k; ui.wm.wins.get('guests')?.rerender(); }, sort === k ? 'small' : 'ghost small')));
        b.append(bar2);
        const filters: [typeof filter, string][] = [['all', 'All'], ['unhappy', 'Unhappy'], ['hungry', 'Hungry/thirsty'], ['broke', 'Low cash'], ['queuing', 'Queuing']];
        b.append(h('div', { cls: 'row', style: 'margin-bottom:8px' }, 'Show', ...filters.map(([k, l]) => btn(l, () => { filter = k; ui.wm.wins.get('guests')?.rerender(); }, filter === k ? 'small' : 'ghost small'))));
        const pass = (g: Guest) => filter === 'all' || (filter === 'unhappy' && g.happiness < 45) || (filter === 'hungry' && (g.hunger > 60 || g.thirst > 60)) || (filter === 'broke' && g.money < 8) || (filter === 'queuing' && g.state === 'queuing');
        const arr = [...inPark].filter(pass).sort((a, c) => (sort === 'happy' ? a.happiness - c.happiness : sort === 'money' ? c.money - a.money : a.name.localeCompare(c.name))).slice(0, 80);
        const list = h('div', { cls: 'list' });
        for (const g of arr) {
          const face = g.happiness > 70 ? 'smile' : g.happiness > 40 ? 'meh' : 'frown';
          const li = h('div', { cls: 'li' }, ic(face, 26), h('div', { cls: 'main' }, h('div', { cls: 'a', text: g.name }), h('div', { cls: 'b', text: guestActivity(ui, g) })), h('b', { style: 'font-family:var(--display);font-size:13.5px', text: formatMoney(g.money) }));
          li.addEventListener('click', () => openGuest(ui, g.id));
          list.append(li);
        }
        b.append(list);
      }
    },
  });
}

// ------------------------------------------------------------------ staff

export function openStaff(ui: GameUI, id: number) {
  const sim = ui.sim;
  ui.session.view.people.selectedId = id + 100000;
  ui.wm.open({
    id: 'staff',
    title: 'Staff',
    icon: 'staff',
    color: COLORS.staff,
    width: 320,
    refresh: 1,
    onClose: () => (ui.session.view.people.selectedId = -1),
    render: (b) => {
      const s = sim.staff.list.find((x) => x.id === id);
      if (!s) {
        b.append('This staff member no longer works here.');
        return;
      }
      ui.wm.wins.get('staff')?.setTitle(s.name);
      const d = STAFF[s.type];
      const taskTxt = { patrol: 'Patrolling', sweep: 'Sweeping a path', empty: 'Emptying a bin', water: 'Watering gardens', repair: 'Repairing a ride', inspect: 'Inspecting a ride', perform: 'Entertaining guests' }[s.task];
      b.append(h('div', { cls: 'sec' }, h('div', { cls: 'row spread' }, h('div', { cls: 'row' }, ic(d.icon, 30), h('div', {}, h('div', { style: 'font:700 15.5px var(--display)', text: taskTxt }), h('div', { style: 'font-size:14.5px;color:var(--c-ink-2);font-weight:600', text: `Wage ${formatMoney(d.wage)} / month` }))), btn('', () => ui.session.followStaff(s.id), 'small', 'camera', 'Follow'))));
      const st = s.stats;
      const stats = h('div', { cls: 'sec' }, h('h4', {}, ic('chart', 16), 'Work done'));
      if (s.type === 'handyman') stats.append(kv('Litter swept', formatNum(st.swept)), kv('Bins emptied', formatNum(st.emptied)), kv('Gardens watered', formatNum(st.watered)));
      if (s.type === 'mechanic') stats.append(kv('Repairs', formatNum(st.repairs)), kv('Inspections', formatNum(st.inspections)));
      if (s.type === 'entertainer') stats.append(kv('Shows performed', formatNum(st.cheered)));
      if (s.type === 'security') stats.append(kv('Patrolling', 'Deterring vandalism nearby'));
      b.append(stats);
      b.append(h('div', { cls: 'row' }, btn(s.patrol ? 'Change patrol area' : 'Set patrol area', () => ui.session.setTool(new PatrolTool(ui.session, s.id)), 'ghost small', 'pin'), s.patrol ? btn('Clear area', () => (s.patrol = null), 'ghost small', 'close') : null, btn('Fire', () => ui.confirm('Fire this staff member?', s.name, () => { sim.staff.fire(s.id); ui.wm.close('staff'); }), 'red small', 'close')));
    },
  });
}

export function openStaffList(ui: GameUI) {
  const sim = ui.sim;
  ui.wm.open({
    id: 'stafflist',
    title: 'Staff',
    icon: 'staff',
    color: COLORS.staff,
    width: 360,
    refresh: 2,
    render: (b) => {
      const hire = h('div', { cls: 'row', style: 'margin-bottom:10px' });
      for (const t of Object.keys(STAFF) as StaffType[]) hire.append(btn(STAFF[t].name, () => { sim.staff.hire(t); ui.wm.wins.get('stafflist')?.rerender(); }, 'small', STAFF[t].icon));
      b.append(h('div', { cls: 'sec' }, h('h4', {}, ic('plus', 16), 'Hire'), hire));
      const list = h('div', { cls: 'list' });
      for (const s of sim.staff.list) {
        const li = h('div', { cls: 'li' }, ic(STAFF[s.type].icon, 24), h('div', { cls: 'main' }, h('div', { cls: 'a', text: s.name }), h('div', { cls: 'b', text: s.task })), h('b', { style: 'font-size:13.5px;font-family:var(--display)', text: formatMoney(STAFF[s.type].wage) + '/mo' }));
        li.addEventListener('click', () => openStaff(ui, s.id));
        list.append(li);
      }
      if (!sim.staff.list.length) list.append(h('div', { cls: 'li', text: 'No staff yet. Hire a handyman to keep paths clean!' }));
      b.append(list);
    },
  });
}

// ------------------------------------------------------------------ finances

export function openFinances(ui: GameUI) {
  const sim = ui.sim;
  const f = sim.park.finance;
  ui.session.audio.play('open');
  ui.wm.open({
    id: 'fin',
    title: 'Finances',
    icon: 'chart',
    color: COLORS.fin,
    width: 470,
    refresh: 1,
    tabs: [
      { id: 'summary', label: 'Summary', icon: 'coin' },
      { id: 'months', label: 'Monthly', icon: 'calendar' },
      { id: 'charts', label: 'Charts', icon: 'chart' },
    ],
    render: (b, tab) => {
      if (tab === 'summary') {
        const inc = Finance.totalIncome(f.current);
        const exp = Finance.totalExpense(f.current);
        b.append(
          h('div', { cls: 'sec' },
            kv('Cash', f.unlimited ? 'Unlimited' : formatMoney(f.money), f.money < 0 ? 'bad' : ''),
            kv('Loan', formatMoney(f.loan)),
            kv('Interest', `${(f.interestRate * 100).toFixed(1)}% / year (${formatMoney(Math.round((f.loan * f.interestRate) / 12))} / month)`),
            kv('Park value', formatMoney(sim.park.parkValue())),
            kv('Company value', formatMoney(sim.park.parkValue() + f.money - f.loan)),
          ),
          h('div', { cls: 'sec' },
            h('h4', {}, ic('coin', 16), 'Loan'),
            h('div', { cls: 'row' },
              btn('Borrow $5,000', () => { const a = f.borrow(5000); if (!a) ui.toasts.show('You\'ve reached your loan limit', 'bad'); }, 'small', 'plus'),
              btn('Repay $5,000', () => { const a = f.repay(5000); if (!a) ui.toasts.show('Nothing to repay, or not enough cash', 'bad'); }, 'green small', 'minus'),
              btn('Repay all', () => f.repay(f.loan), 'ghost small'),
            ),
            h('div', { style: 'font-size:14.5px;color:var(--c-ink-2);font-weight:600;margin-top:6px', text: `Maximum loan ${formatMoney(f.maxLoan)}` }),
          ),
        );
        const t = h('table', { cls: 'fin' });
        t.append(h('tr', {}, h('th', { text: 'This month' }), h('th', { text: '' })));
        for (const c of INCOME_CATS) if (f.current[c]) t.append(h('tr', {}, h('td', { text: CAT_LABEL[c] }), h('td', { cls: 'pos', text: formatMoney(f.current[c]) })));
        for (const c of EXPENSE_CATS) if (f.current[c]) t.append(h('tr', {}, h('td', { text: CAT_LABEL[c] }), h('td', { cls: 'neg', text: '-' + formatMoney(f.current[c]) })));
        t.append(h('tr', { cls: 'total' }, h('td', { text: 'Profit' }), h('td', { cls: inc - exp >= 0 ? 'pos' : 'neg', text: formatMoney(inc - exp) })));
        b.append(h('div', { cls: 'sec' }, t));
      } else if (tab === 'months') {
        const hist = [...f.history.slice(-5), { label: 'Now', values: f.current }];
        const t = h('table', { cls: 'fin' });
        t.append(h('tr', {}, h('th', { text: '' }), ...hist.map((m) => h('th', { text: m.label }))));
        for (const c of INCOME_CATS) t.append(h('tr', {}, h('td', { text: CAT_LABEL[c] }), ...hist.map((m) => h('td', { cls: m.values[c] ? 'pos' : '', text: m.values[c] ? formatMoney(m.values[c]) : '–' }))));
        for (const c of EXPENSE_CATS) t.append(h('tr', {}, h('td', { text: CAT_LABEL[c] }), ...hist.map((m) => h('td', { cls: m.values[c] ? 'neg' : '', text: m.values[c] ? '-' + formatMoney(m.values[c]) : '–' }))));
        t.append(h('tr', { cls: 'total' }, h('td', { text: 'Profit' }), ...hist.map((m) => {
          const p = Finance.totalIncome(m.values) - Finance.totalExpense(m.values);
          return h('td', { cls: p >= 0 ? 'pos' : 'neg', text: formatMoney(p) });
        })));
        b.append(h('div', { cls: 'sec', style: 'overflow-x:auto' }, t));
      } else {
        const hist = f.history;
        if (hist.length < 2) {
          b.append(h('div', { cls: 'sec', text: 'Charts appear after a couple of months of trading.' }));
          return;
        }
        for (const [label, fn, col, fmt] of [
          ['Cash', (m: (typeof hist)[0]) => m.cash, '#2fb8a8', (v: number) => '$' + Math.round(v / 1000) + 'k'],
          ['Profit', (m: (typeof hist)[0]) => Finance.totalIncome(m.values) - Finance.totalExpense(m.values), '#46c46a', (v: number) => '$' + Math.round(v / 1000) + 'k'],
          ['Guests', (m: (typeof hist)[0]) => m.guests, '#3aa8ff', (v: number) => String(Math.round(v))],
          ['Park rating', (m: (typeof hist)[0]) => m.rating, '#ffb020', (v: number) => String(Math.round(v))],
        ] as [string, (m: any) => number, string, (v: number) => string][]) {
          const c = h('canvas', { cls: 'graph' }) as HTMLCanvasElement;
          b.append(h('div', { cls: 'sec' }, h('h4', { text: label }), c));
          requestAnimationFrame(() => graph(c, [{ data: hist.map(fn), color: col, label }], { zero: label === 'Profit', fmt }));
        }
      }
    },
  });
}

// ------------------------------------------------------------------ park

export function openPark(ui: GameUI, tab = 'overview') {
  const sim = ui.sim;
  const p = sim.park;
  ui.session.audio.play('open');
  const w = ui.wm.open({
    id: 'park',
    title: p.name,
    icon: 'gate',
    color: COLORS.park,
    width: 400,
    refresh: 2,
    tabs: [
      { id: 'overview', label: 'Park', icon: 'gate' },
      { id: 'rating', label: 'Rating', icon: 'star' },
      { id: 'marketing', label: 'Marketing', icon: 'megaphone' },
      { id: 'weather', label: 'Weather', icon: 'sun' },
    ],
    render: (b, t) => {
      if (t === 'overview') {
        const inp = h('input', { type: 'text', value: p.name, maxlength: '32', style: 'width:100%' }) as HTMLInputElement;
        inp.addEventListener('change', () => {
          p.name = inp.value.trim() || p.name;
          ui.wm.wins.get('park')?.setTitle(p.name);
        });
        b.append(
          h('div', { cls: 'sec' }, h('h4', {}, ic('info', 16), 'Park name'), inp),
          h('div', { cls: 'sec' },
            h('div', { cls: 'row spread' }, h('span', { cls: 'status-pill ' + (p.open ? 'open' : 'closed'), text: p.open ? 'Park open' : 'Park closed' }), btn(p.open ? 'Close park' : 'Open park', () => { p.open = !p.open; ui.wm.wins.get('park')?.rerender(); }, p.open ? 'ghost small' : 'green small')),
          ),
          h('div', { cls: 'sec' },
            h('h4', {}, ic('ticket', 16), 'Entrance fee'),
            h('div', { cls: 'row spread' }, stepper(() => formatMoney(p.entranceFee), () => (p.entranceFee = Math.max(0, p.entranceFee - 1)), () => (p.entranceFee = Math.min(100, p.entranceFee + 1))), h('span', { style: 'font-size:14.5px;color:var(--c-ink-2);font-weight:600', text: 'Higher fees deter some guests' })),
          ),
          h('div', { cls: 'sec' }, kv('Guests in park', formatNum(sim.guests.count)), kv('Park rating', String(sim.rating.value)), kv('Park value', formatMoney(p.parkValue())), kv('Rides', String(p.rides.length)), kv('Shops & stalls', String(p.shops.length)), kv('Staff', String(sim.staff.list.length))),
        );
      } else if (t === 'rating') {
        const r = sim.rating;
        b.append(h('div', { cls: 'sec' }, h('div', { cls: 'row' }, h('div', { style: 'font:700 34px var(--display)', text: String(r.value) }), h('div', { cls: 'stars', html: [0, 1, 2, 3, 4].map((i) => icon(r.stars > i ? 'star' : 'starEmpty', 22)).join('') }))));
        const sec = h('div', { cls: 'sec' }, h('h4', {}, ic('chart', 16), 'What makes up your rating'));
        for (const x of r.breakdown) sec.append(kv(x.label, (x.value > 0 ? '+' : '') + x.value, x.value > 0 ? 'good' : x.value < 0 ? 'bad' : ''));
        b.append(sec);
        if (r.history.length > 1) {
          const c = h('canvas', { cls: 'graph' }) as HTMLCanvasElement;
          b.append(h('div', { cls: 'sec' }, h('h4', { text: 'History' }), c));
          requestAnimationFrame(() => graph(c, [{ data: r.history, color: '#ffb020', label: 'Rating' }], { fmt: (v) => String(Math.round(v)) }));
        }
      } else if (t === 'marketing') {
        const act = h('div', { cls: 'sec' }, h('h4', {}, ic('megaphone', 16), 'Running campaigns'));
        if (!sim.marketing.active.length) act.append(h('div', { style: 'font-size:14px;font-weight:600;color:var(--c-ink-2)', text: 'No campaigns running.' }));
        for (const c of sim.marketing.active) act.append(kv(c.name + (c.rideId ? ` (${(p.entities.get(c.rideId) as any)?.name})` : ''), `${c.daysLeft} days left`));
        b.append(act);
        const fw = sim.fireworks;
        const fsec = h('div', { cls: 'sec' }, h('h4', {}, ic('sparkle', 16), 'Fireworks show'),
          h('div', { style: 'font-size:13.5px;color:var(--c-ink-2);font-weight:600;margin:3px 0 8px', text: `A ${Math.round(48 / 20 * 60)}-minute show over the park at nightfall. Guests cheer up, get a second wind and tell their friends. ${formatMoney(FIREWORKS_COST)} per show, one per night.` }));
        const why = fw.blocker();
        if (fw.show) fsec.append(h('span', { cls: 'status-pill open', html: icon('sparkle', 14) }, 'Show in progress'));
        else if (fw.bookedFor) fsec.append(h('span', { cls: 'status-pill testing', html: icon('moon', 14) }, 'Booked for tonight'));
        else fsec.append(h('div', { cls: 'row spread' }, btn(`Book tonight's show · ${formatMoney(FIREWORKS_COST)}`, () => {
          const err = fw.book();
          if (err) ui.toasts.show(err, 'bad');
          else ui.session.audio.play('cash');
          ui.wm.wins.get('park')?.rerender();
        }, why ? 'ghost small' : 'purple small', 'sparkle'), why ? h('span', { style: 'font-size:13px;color:var(--c-ink-2);font-weight:600', text: why }) : null));
        b.append(fsec);
        for (const c of CAMPAIGN_TYPES) {
          const sec = h('div', { cls: 'sec' }, h('div', { style: 'font:700 15.5px var(--display)', text: c.name }), h('div', { style: 'font-size:13.5px;color:var(--c-ink-2);font-weight:600;margin:3px 0 8px', text: `${c.desc} ${formatMoney(c.costPerDay)} per day.` }));
          let rideSel: HTMLSelectElement | null = null;
          if (c.id === 'ride') {
            rideSel = h('select') as HTMLSelectElement;
            for (const r of p.rides) rideSel.append(h('option', { value: String(r.id), text: r.name }));
            sec.append(rideSel, h('div', { style: 'height:6px' }));
          }
          sec.append(h('div', { cls: 'row' }, ...[3, 6, 12].map((days) => btn(`${days} days · ${formatMoney(c.costPerDay * days)}`, () => {
            if (c.id === 'ride' && (!rideSel || !rideSel.value)) return ui.toasts.show('Build a ride first', 'bad');
            if (sim.marketing.start(c.id, days, rideSel ? Number(rideSel.value) : undefined)) ui.wm.wins.get('park')?.rerender();
          }, 'small'))));
          b.append(sec);
        }
      } else {
        const wt = sim.weather;
        b.append(h('div', { cls: 'sec' }, h('div', { cls: 'row' }, ic(wt.kind === 'sunny' ? 'sun' : wt.kind === 'partly' ? 'partly' : wt.kind === 'cloudy' ? 'cloud' : wt.kind, 48), h('div', {}, h('div', { style: 'font:700 20px var(--display)', text: WEATHER_LABEL[wt.kind] }), h('div', { style: 'font-weight:600;color:var(--c-ink-2)', text: `${Math.round(wt.temperature)}°C · ${p.clock.dateString()}` })))));
        b.append(h('div', { cls: 'sec' }, h('div', { style: 'font-size:14px;font-weight:600;color:var(--c-ink-2);line-height:1.5', text: 'Hot days sell drinks, ice cream and hats. Rain sends guests looking for umbrellas and shelter, and fewer people visit. Thunderstorms keep crowds away and pause tall rides and coasters until the lightning passes. Winter brings fewer guests, so plan for it!' })));
        b.append(h('div', { cls: 'sec' }, h('h4', {}, ic('trophy', 16), 'Awards'), ...(sim.awards.won.length ? sim.awards.won.slice(0, 8).map((a) => kv(a.name, a.date, a.bad ? 'bad' : 'good')) : [h('div', { style: 'font-size:14px;font-weight:600;color:var(--c-ink-2)', text: 'No awards yet. They are handed out monthly.' })])));
      }
    },
  });
  if (w.tab !== tab) {
    w.tab = tab;
    w.rerender();
  }
}

// ------------------------------------------------------------------ ride list

export function openRideList(ui: GameUI) {
  const sim = ui.sim;
  ui.wm.open({
    id: 'ridelist',
    title: 'Rides & Shops',
    icon: 'ride',
    color: COLORS.ride,
    width: 400,
    refresh: 2,
    tabs: [
      { id: 'rides', label: 'Rides', icon: 'ferris' },
      { id: 'shops', label: 'Shops', icon: 'shop' },
    ],
    render: (b, tab) => {
      const list = h('div', { cls: 'list' });
      if (tab === 'rides') {
        for (const r of sim.park.rides) {
          const li = h('div', { cls: 'li' }, ic(r.rideType === 'tracked' ? 'coaster' : def(r.defId).icon, 26), h('div', { cls: 'main' }, h('div', { cls: 'a', text: r.name }), h('div', { cls: 'b', text: `${r.status === 'open' ? (r.weatherHold ? 'Paused for storm' : 'Open') : r.status === 'broken' ? 'Broken down' : r.status === 'testing' ? 'Testing' : 'Closed'} · ${r.queue.length} queuing · ${formatMoney(r.stats.monthIncome)} this month` })), h('span', { cls: 'status-pill ' + r.status, style: 'padding:3px 8px', text: r.ratings.measured ? r.ratings.excitement.toFixed(1) : '?' }));
          li.addEventListener('click', () => {
            openRide(ui, r.id);
            ui.session.cam.jumpTo((r.x + 1.5) * 4, (r.z + 1.5) * 4);
          });
          list.append(li);
        }
        if (!sim.park.rides.length) list.append(h('div', { cls: 'li', text: 'No rides yet.' }));
      } else {
        for (const s of sim.park.shops) {
          const li = h('div', { cls: 'li' }, ic(def(s.defId).icon, 26), h('div', { cls: 'main' }, h('div', { cls: 'a', text: s.name }), h('div', { cls: 'b', text: `${s.open ? 'Open' : 'Closed'} · ${formatNum(s.stats.customers)} customers · ${formatMoney(s.stats.monthProfit)} profit this month` })));
          li.addEventListener('click', () => {
            openShop(ui, s.id);
            ui.session.cam.jumpTo((s.x + 0.5) * 4, (s.z + 0.5) * 4);
          });
          list.append(li);
        }
        if (!sim.park.shops.length) list.append(h('div', { cls: 'li', text: 'No shops yet.' }));
      }
      b.append(list);
    },
  });
}

// ------------------------------------------------------------------ quests

export function openQuests(ui: GameUI, tab = 'story') {
  const sim = ui.sim;
  const pr = sim.prog;
  ui.session.audio.play('open');
  const objRows = (q: ActiveQuest) => {
    const c = h('div', {});
    q.def.objectives.forEach((o, i) => {
      const tgt = pr.objectiveTarget(o);
      const v = q.progress[i] ?? 0;
      const done = v >= tgt;
      c.append(h('div', { cls: 'obj' + (done ? ' done' : '') }, h('div', { cls: 'lab' }, ic(done ? 'check' : 'pin', 14), o.label), bar(clamp(v / tgt, 0, 1), done ? '' : 'purple')));
    });
    return c;
  };
  const rewardTxt = (q: ActiveQuest) => {
    const r = q.def.rewards;
    const parts: string[] = [];
    if (r.cash) parts.push(icon('coin', 15) + formatMoney(r.cash));
    if (r.xp) parts.push(icon('level', 15) + r.xp + ' XP');
    if (r.tickets) parts.push(icon('ticket', 15) + r.tickets);
    return h('div', { style: 'display:flex;gap:10px;font:700 12.5px var(--display);margin-top:8px;align-items:center', html: parts.join('&nbsp;') });
  };
  const w = ui.wm.open({
    id: 'quests',
    title: 'Quests',
    icon: 'scroll',
    color: COLORS.quest,
    width: 420,
    refresh: 1,
    tabs: [
      { id: 'story', label: 'Story', icon: 'heart' },
      { id: 'side', label: 'Side Quests', icon: 'scroll' },
      { id: 'daily', label: 'Daily', icon: 'calendar' },
    ],
    render: (b, t) => {
      if (t === 'story') {
        if (sim.park.mode !== 'story') {
          b.append(h('div', { cls: 'sec', text: 'The story campaign is played in Story Mode. Side quests and daily tasks are available in every park.' }));
          return;
        }
        const q = pr.story;
        if (q) {
          const por = h('div', { style: 'width:64px;height:70px;flex:none', html: portraitSVG(q.def.giver, 'happy') });
          b.append(h('div', { cls: 'sec' }, h('div', { cls: 'row', style: 'flex-wrap:nowrap' }, por, h('div', {}, h('div', { style: 'font:700 11px var(--display);color:var(--grape-light);text-transform:uppercase', text: `Chapter ${q.def.chapter}: ${CHAPTERS[(q.def.chapter ?? 1) - 1].title}` }), h('div', { style: 'font:700 17px var(--display)', text: q.def.title }), h('div', { style: 'font-size:13.5px;font-weight:600;color:var(--c-ink-2)', text: `From ${CHARACTERS[q.def.giver].name}` }))), objRows(q), rewardTxt(q), q.def.hint ? h('div', { cls: 'hint', style: 'margin-top:6px;font-size:13.5px;color:var(--c-ink-2)', text: q.def.hint }) : null, h('div', { cls: 'row', style: 'margin-top:8px' }, btn('Replay dialog', () => ui.dialog(q.def.intro, q.def.title), 'ghost small', 'play'))));
        } else if (pr.storyDone) b.append(h('div', { cls: 'sec', text: 'You completed the story! Bramblewood is the jewel of the county.' }));
        const ch = h('div', { cls: 'sec' }, h('h4', {}, ic('scroll', 16), 'Chapters'));
        for (const c of CHAPTERS) {
          const qs = STORY.filter((s) => s.chapter === c.n);
          const doneN = qs.filter((s) => pr.completed.has(s.id)).length;
          ch.append(h('div', { style: 'margin:6px 0' }, h('div', { cls: 'row spread' }, h('b', { style: 'font-family:var(--display)', text: `${c.n}. ${c.title}` }), h('span', { style: 'font:700 13.5px var(--display);color:var(--c-ink-2)', text: `${doneN}/${qs.length}` })), bar(doneN / qs.length, doneN === qs.length ? '' : 'purple'), h('div', { style: 'font-size:14.5px;color:var(--c-ink-2);font-weight:600;margin-top:2px', text: c.blurb })));
        }
        b.append(ch);
      } else {
        const list = t === 'side' ? pr.side : pr.dailies;
        if (t === 'side' && pr.level < 3) b.append(h('div', { cls: 'sec', text: 'Side quests unlock at level 3.' }));
        if (t === 'daily') b.append(h('div', { cls: 'sec', style: 'font-size:14px;font-weight:600;color:var(--c-ink-2)', text: 'New daily tasks arrive every in-game morning. Finish all three for 2 bonus Golden Tickets!' }));
        for (const q of list) {
          const sec = h('div', { cls: 'sec' }, h('div', { cls: 'row spread' }, h('div', { style: 'font:700 15px var(--display)', text: q.def.title }), q.claimed ? h('span', { cls: 'status-pill open', text: 'Claimed' }) : q.done ? btn('Claim!', () => { ui.claimReward(q); ui.wm.wins.get('quests')?.rerender(); ui.renderTracker(); }, 'yellow small', 'gift') : null), objRows(q), rewardTxt(q));
          b.append(sec);
        }
      }
    },
  });
  if (w.tab !== tab) {
    w.tab = tab;
    w.rerender();
  }
}

// ------------------------------------------------------------------ achievements / progress / tickets

export function openAchievements(ui: GameUI) {
  const pr = ui.sim.prog;
  ui.wm.open({
    id: 'ach',
    title: 'Trophies',
    icon: 'trophy',
    color: COLORS.trophy,
    width: 430,
    render: (b) => {
      b.append(h('div', { cls: 'sec' }, kv('Unlocked', `${pr.achievements.size} / ${ACHIEVEMENTS.length}`), bar(pr.achievements.size / ACHIEVEMENTS.length, 'yellow')));
      const list = h('div', { cls: 'list' });
      for (const a of ACHIEVEMENTS) {
        const got = pr.achievements.has(a.id);
        list.append(h('div', { cls: 'li', style: got ? '' : 'opacity:.55;filter:grayscale(.7)' }, ic(a.icon, 28), h('div', { cls: 'main' }, h('div', { cls: 'a', text: a.name }), h('div', { cls: 'b', text: a.desc })), h('span', { style: 'font:700 13.5px var(--display);display:flex;align-items:center;gap:3px', html: (got ? icon('check', 16) : icon('ticket', 16)) + (got ? '' : ' ' + a.tickets) })));
      }
      b.append(list);
    },
  });
}

export function achievementToast(ui: GameUI, id: string) {
  const a = ACHIEVEMENTS.find((x) => x.id === id);
  if (a) ui.toasts.show(`Achievement unlocked: ${a.name}! +${a.tickets} tickets`, 'good', 'trophy');
}

export function openProgress(ui: GameUI) {
  const pr = ui.sim.prog;
  ui.wm.open({
    id: 'progress',
    title: `Level ${pr.level}`,
    icon: 'level',
    color: '#8a5af8',
    width: 400,
    refresh: 2,
    render: (b) => {
      ui.wm.wins.get('progress')?.setTitle(`Level ${pr.level}`);
      b.append(h('div', { cls: 'sec' }, h('div', { cls: 'row spread' }, h('b', { style: 'font:700 17.5px var(--display)', text: `Level ${pr.level}` }), h('span', { style: 'font-weight:700', text: pr.level >= 30 ? 'MAX' : `${formatNum(pr.xp)} / ${formatNum(pr.xpToNext)} XP` })), bar(pr.level >= 30 ? 1 : pr.xp / pr.xpToNext, 'purple'), h('div', { style: 'font-size:13.5px;color:var(--c-ink-2);font-weight:600;margin-top:6px', text: 'Earn XP by building, welcoming guests, monthly profits, quests and achievements.' })));
      const upcoming = h('div', { cls: 'sec' }, h('h4', {}, ic('lock', 16), 'Coming up'));
      const items: { lv: number; name: string }[] = [];
      for (const d of ALL_DEFS) {
        const lv = unlockLevel(d.id);
        if (lv > pr.level && !d.id.startsWith('coaster_')) items.push({ lv, name: d.name });
      }
      for (const c of COASTERS) {
        const lv = UNLOCK_LEVEL['coaster_' + c.id] ?? 1;
        if (lv > pr.level) items.push({ lv, name: c.name });
      }
      for (const [k, v] of Object.entries(FEATURE_NAMES)) if ((UNLOCK_LEVEL[k] ?? 1) > pr.level) items.push({ lv: UNLOCK_LEVEL[k], name: v });
      items.sort((a, c) => a.lv - c.lv);
      for (const it of items.slice(0, 14)) upcoming.append(kv(it.name, `Level ${it.lv}`));
      if (!items.length) upcoming.append(h('div', { text: 'Everything is unlocked!' }));
      b.append(upcoming);
    },
  });
}

export function openTicketShop(ui: GameUI) {
  const pr = ui.sim.prog;
  ui.session.audio.play('open');
  ui.wm.open({
    id: 'tickets',
    title: 'Golden Ticket Shop',
    icon: 'ticket',
    color: '#e8a010',
    width: 400,
    refresh: 1,
    render: (b) => {
      b.append(h('div', { cls: 'sec' }, h('div', { cls: 'row' }, ic('ticket', 40), h('div', {}, h('div', { style: 'font:700 24px var(--display)', text: `${pr.tickets} Golden Tickets` }), h('div', { style: 'font-size:13.5px;color:var(--c-ink-2);font-weight:600', text: 'Earned from quests, level ups, achievements and awards.' })))));
      for (const bo of BOOSTS) {
        b.append(h('div', { cls: 'sec' }, h('div', { cls: 'row spread', style: 'flex-wrap:nowrap' }, h('div', { cls: 'row', style: 'flex-wrap:nowrap' }, ic(bo.icon, 32), h('div', {}, h('div', { style: 'font:700 15.5px var(--display)', text: bo.name }), h('div', { style: 'font-size:13.5px;color:var(--c-ink-2);font-weight:600', text: bo.desc }))), btn(String(bo.tickets), () => { if (pr.useBoost(bo.id)) ui.wm.wins.get('tickets')?.rerender(); }, pr.tickets >= bo.tickets ? 'yellow small' : 'ghost small', 'ticket'))));
      }
      b.append(h('div', { cls: 'sec' }, h('h4', {}, ic('star', 16), 'Exclusive decorations'), h('div', { style: 'font-size:13.5px;color:var(--c-ink-2);font-weight:600;margin-bottom:8px', text: 'Find them under Scenery → ★ Exclusive.' }), btn('Browse exclusives', () => ui.openDrawer('scenery', 'premium'), 'purple small', 'sparkle')));
    },
  });
}

export function openScenarioInfo(ui: GameUI) {
  const sc = ui.sim.scenario;
  if (!sc) return;
  ui.wm.open({
    id: 'scenario',
    title: sc.def.name,
    icon: 'flag',
    color: '#ff5a7a',
    width: 360,
    refresh: 1,
    render: (b) => {
      b.append(h('div', { cls: 'sec', text: sc.def.blurb }));
      const s = h('div', { cls: 'sec' }, h('h4', {}, ic('flag', 16), `Objectives · ${Math.max(0, sc.def.months - ui.sim.park.clock.monthsElapsed)} months left`));
      sc.def.objectives.forEach((o, i) => {
        const tgt = ui.sim.prog.objectiveTarget(o);
        s.append(h('div', { cls: 'obj' + ((sc.progress[i] ?? 0) >= tgt ? ' done' : '') }, h('div', { cls: 'lab', text: o.label }), bar(clamp((sc.progress[i] ?? 0) / tgt, 0, 1), 'blue')));
      });
      b.append(s);
    },
  });
}

// ------------------------------------------------------------------ coaster builder

export function openCoasterBuilder(ui: GameUI, r: RideEntity) {
  const sim = ui.sim;
  const style = COASTER.get(r.styleId!)!;
  let chain = false;
  let ghost: THREE.Object3D | null = null;
  let hoverPiece: string | null = null;
  const setGhost = (pid: string | null) => {
    ghost?.removeFromParent();
    ghost?.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    ghost = null;
    if (!pid || r.track!.complete) return;
    const pd = PIECE.get(pid);
    if (!pd) return;
    const chk = sim.builder.checkPiece(r, pid);
    const s = sim.builder.endState(r);
    ghost = CoasterView.ghost(style, r.colors, s, pd, chk.ok);
    ui.session.view.root.add(ghost);
  };
  const endMarker = new THREE.Mesh(new THREE.ConeGeometry(0.8, 2, 4), new THREE.MeshBasicMaterial({ color: 0xffd84a }));
  ui.session.view.root.add(endMarker);
  const updateMarker = () => {
    const s = sim.builder.endState(r);
    endMarker.visible = !r.track!.complete;
    endMarker.position.set((s.x + 0.5) * 4 - [1, 0, -1, 0][s.dir] * 2, s.h + 3.5, (s.z + 0.5) * 4 - [0, 1, 0, -1][s.dir] * 2);
    endMarker.rotation.x = Math.PI;
  };
  updateMarker();
  const groups: [string, string, (p: PieceDef) => boolean][] = [
    ['Straight & slopes', 'path', (p) => p.group === 'straight' || p.group === 'slope'],
    ['Turns', 'rotate', (p) => p.group === 'turn'],
    ['Banking', 'loop', (p) => p.group === 'bank'],
    ['Special', 'sparkle', (p) => p.group === 'special'],
  ];
  ui.wm.open({
    id: 'builder',
    title: `Build: ${r.name}`,
    icon: 'coaster',
    color: COLORS.coaster,
    width: 420,
    x: 10,
    y: 84,
    onClose: () => {
      setGhost(null);
      endMarker.removeFromParent();
    },
    render: (b) => {
      const t = r.track!;
      const s = sim.builder.endState(r);
      const head = h('div', { cls: 'sec' });
      if (t.complete) {
        head.append(h('div', { style: 'font:700 15px var(--display);color:var(--good)', text: 'Circuit complete!' }), h('div', { style: 'font-size:13.5px;font-weight:600;color:var(--c-ink-2);margin:4px 0 8px', text: r.entrance && r.exit ? 'Test the ride, then open it.' : 'Place an entrance and exit beside the station.' }), h('div', { cls: 'row' }, btn('Test run', () => {
          const err = sim.rides.test(r);
          if (err) ui.toasts.show(err, err.startsWith('Warning') ? 'info' : 'bad');
          else ui.toasts.show(`Excitement ${r.ratings.excitement.toFixed(2)} · Intensity ${r.ratings.intensity.toFixed(2)}`, 'good', 'test');
          ui.wm.wins.get('builder')?.rerender();
        }, 'orange small', 'test'), btn('Open', () => {
          const err = sim.rides.open(r);
          if (err) ui.toasts.show(err, 'bad');
          else {
            ui.wm.close('builder');
            openRide(ui, r.id);
          }
        }, 'green small', 'play'), btn('Entrance', () => ui.session.setTool(new PortalTool(ui.session, r, 'entrance')), 'ghost small', 'pin'), btn('Exit', () => ui.session.setTool(new PortalTool(ui.session, r, 'exit')), 'ghost small', 'pin')));
        if (r.ratings.measured) head.append(h('div', { cls: 'rating3', style: 'margin-top:10px' }, ...([['Excitement', r.ratings.excitement], ['Intensity', r.ratings.intensity], ['Nausea', r.ratings.nausea]] as [string, number][]).map(([l, v]) => h('div', {}, h('div', { cls: 'n', text: v.toFixed(2) }), h('div', { cls: 'l', text: l })))));
      } else {
        const slopeName = { [-2]: 'steep down', [-1]: 'down', 0: 'flat', 1: 'up', 2: 'steep up' }[s.slope];
        head.append(
          h('div', { style: 'font-size:14px;font-weight:600;color:var(--c-ink-2)', text: `Height ${s.h}m · ${slopeName}${s.bank ? ' · banked ' + (s.bank === 1 ? 'left' : 'right') : ''} · ${t.pieces.length} pieces` }),
          h('div', { style: 'font-size:13.5px;color:var(--c-ink-2);margin-top:4px', text: 'Return to the station at the same height, heading the same way, to close the circuit.' }),
          h('div', { cls: 'row', style: 'margin-top:8px' }, btn('Auto-complete', () => {
            const plan = sim.builder.planCompletion(r);
            if ('error' in plan) return ui.toasts.show(plan.error, 'bad');
            ui.confirm('Finish the circuit?', `Build ${plan.pieces.length} more pieces back to the station for ${formatMoney(plan.cost)}.`, () => {
              const err = sim.builder.autoComplete(r);
              if (err) ui.toasts.show(err, 'bad');
              else ui.session.audio.play('quest');
              setGhost(null);
              updateMarker();
              ui.wm.wins.get('builder')?.rerender();
            });
          }, 'purple small', 'sparkle', 'Find a route back to the station and build it')),
        );
      }
      b.append(head);
      if (!t.complete) {
        const avail = new Set(sim.builder.available(r).map((p) => p.id));
        const opt = h('div', { cls: 'row', style: 'margin-bottom:8px' }, 'Chain lift', toggle(chain, (v) => (chain = v)), h('span', { style: 'font-size:14.5px;color:var(--c-ink-2);font-weight:600', text: 'Pulls trains up hills' }));
        b.append(h('div', { cls: 'sec' }, opt));
        for (const [label, ico, fn] of groups) {
          const sec = h('div', { cls: 'sec' }, h('h4', {}, ic(ico, 16), label));
          const grid = h('div', { style: 'display:grid;grid-template-columns:repeat(3,1fr);gap:6px' });
          for (const p of PIECES.filter(fn)) {
            if (p.id === 'station') continue;
            if (p.inversion && !style.inversions) continue;
            if (p.steep && !style.steep) continue;
            if (!styleAllows(style, p)) continue;
            const ok = avail.has(p.id);
            const locked = !sim.builder.featureUnlocked(p.feature);
            const bt = h('button', { cls: 'btn small ' + (ok && !locked ? 'ghost' : 'ghost'), style: `min-height:34px;font-size:14.5px;${ok && !locked ? '' : 'opacity:.4'}`, text: p.name + (locked ? ` (Lv ${UNLOCK_LEVEL[p.feature!]})` : '') }) as HTMLButtonElement;
            bt.addEventListener('mouseenter', () => {
              hoverPiece = p.id;
              if (ok) setGhost(p.id);
            });
            bt.addEventListener('mouseleave', () => {
              if (hoverPiece === p.id) setGhost(null);
            });
            bt.addEventListener('click', () => {
              if (!ok) return ui.toasts.show('That piece doesn\'t fit here', 'bad');
              if (sim.builder.addPiece(r, p.id, chain)) {
                setGhost(null);
                updateMarker();
                ui.wm.wins.get('builder')?.rerender();
                if (r.track!.complete) ui.session.audio.play('quest');
              }
            });
            grid.append(bt);
          }
          sec.append(grid);
          b.append(sec);
        }
      }
      b.append(h('div', { cls: 'row' }, btn('Delete last piece', () => {
        if (sim.builder.removeLast(r)) {
          updateMarker();
          ui.wm.wins.get('builder')?.rerender();
        }
      }, 'red small', 'undo'), btn('Ride window', () => openRide(ui, r.id), 'ghost small', 'ride')));
      void nextState;
    },
  });
}

// ------------------------------------------------------------------ settings

export function openSettings(ui: GameUI) {
  const gfx = ui.session.gfx;
  const au = ui.session.audio;
  ui.session.audio.play('open');
  ui.wm.open({
    id: 'settings',
    title: 'Settings',
    icon: 'gear',
    color: COLORS.set,
    width: 420,
    tabs: [
      { id: 'gfx', label: 'Graphics', icon: 'eye' },
      { id: 'audio', label: 'Audio', icon: 'sound' },
      { id: 'game', label: 'Game', icon: 'gear' },
    ],
    render: (b, tab) => {
      const q = gfx.q;
      const apply = (nq: QualitySettings) => {
        saveQuality(nq);
        gfx.applyQuality(nq);
        ui.session.view.applyQuality(nq);
        ui.wm.wins.get('settings')?.rerender();
      };
      if (tab === 'gfx') {
        const presets = h('div', { cls: 'row' });
        for (const p of ['verylow', 'low', 'medium', 'high', 'ultra'] as const) presets.append(btn({ verylow: 'Very Low', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' }[p], () => apply(applyPreset(q, p)), q.preset === p ? 'small' : 'ghost small'));
        b.append(h('div', { cls: 'sec' }, h('h4', {}, ic('eye', 16), 'Quality preset'), presets));
        const set = <K extends keyof QualitySettings>(k: K, v: QualitySettings[K]) => apply({ ...q, [k]: v, preset: 'custom' });
        const choice = <K extends keyof QualitySettings>(label: string, k: K, options: [QualitySettings[K], string][]) => {
          const sel = h('select') as HTMLSelectElement;
          options.forEach(([v, l], i) => {
            const o = h('option', { value: String(i), text: l });
            if (v === q[k]) o.setAttribute('selected', '');
            sel.append(o);
          });
          sel.addEventListener('change', () => set(k, options[Number(sel.value)][0]));
          return h('div', { cls: 'kv' }, h('span', { cls: 'k', text: label }), sel);
        };
        const flag = <K extends keyof QualitySettings>(label: string, k: K) => h('div', { cls: 'kv' }, h('span', { cls: 'k', text: label }), toggle(!!q[k], (v) => set(k, v as any)));
        b.append(
          h('div', { cls: 'sec' },
            choice('Resolution scale', 'renderScale', [[0.5, '50%'], [0.6, '60%'], [0.75, '75%'], [1, '100%']]),
            choice('Max pixel ratio', 'maxPixelRatio', [[1, '1x'], [1.5, '1.5x'], [2, '2x (sharpest)']]),
            choice('Shadows', 'shadows', [[0, 'Off'], [1024, 'Low'], [2048, 'Medium'], [4096, 'High']]),
            flag('Soft shadows', 'softShadows'),
            flag('Ambient occlusion', 'ao'),
            flag('Bloom (glowing lights)', 'bloom'),
            choice('Anti-aliasing', 'aa', [['off', 'Off'], ['fxaa', 'FXAA'], ['smaa', 'SMAA'], ['msaa', 'MSAA 4x']]),
            choice('Tree detail', 'trees', [[0, 'Off (no trees)'], [1, 'Low'], [2, 'Medium'], [3, 'High'], [4, 'Ultra']]),
            choice('Countryside forest', 'foliage', [[0, 'None'], [0.35, 'Sparse'], [0.55, 'Normal'], [0.85, 'Dense'], [1, 'Full']]),
            flag('Water reflections', 'reflections'),
            choice('Draw distance', 'drawDistance', [[700, 'Short'], [900, 'Medium'], [1400, 'Far'], [2200, 'Very far'], [3500, 'Maximum']]),
            choice('Guest detail', 'guestDetail', [[0, 'Low'], [1, 'Medium'], [2, 'High']]),
            flag('Show FPS', 'showFps'),
          ),
        );
      } else if (tab === 'audio') {
        const s = au.settings;
        const slider = (label: string, k: 'master' | 'music' | 'sfx' | 'ambience') => {
          const r = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(s[k]) }) as HTMLInputElement;
          r.addEventListener('input', () => {
            s[k] = Number(r.value);
            au.applySettings();
          });
          return h('div', { style: 'margin:8px 0' }, h('div', { style: 'font-weight:700;font-size:14px', text: label }), r);
        };
        b.append(h('div', { cls: 'sec' }, slider('Master volume', 'master'), slider('Music', 'music'), slider('Sound effects', 'sfx'), slider('Ambience', 'ambience'), h('div', { cls: 'kv' }, h('span', { cls: 'k', text: 'Background music' }), toggle(ui.musicOn, (v) => { ui.musicOn = v; try { localStorage.setItem('themesim.music', v ? '1' : '0'); } catch { /* ignore */ } })), h('div', { cls: 'kv' }, h('span', { cls: 'k', text: 'Mute everything' }), toggle(s.muted, (v) => { s.muted = v; au.applySettings(); }))));
      } else {
        const sizes = [0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3];
        const step = (d: number) => {
          const i = sizes.findIndex((z) => Math.abs(z - uiZoom) < 0.001);
          setUiZoom(sizes[Math.max(0, Math.min(sizes.length - 1, (i < 0 ? 4 : i) + d))]);
          ui.wm.wins.get('settings')?.rerender();
        };
        b.append(
          h('div', { cls: 'sec' },
            h('h4', {}, ic('eye', 16), 'Interface'),
            h('div', { cls: 'row spread' }, h('span', { style: 'font-weight:600;color:var(--c-ink-2)', text: 'Interface size' }), stepper(() => `${Math.round(uiZoom * 100)}%`, () => step(-1), () => step(1))),
            h('div', { style: 'font-size:13px;color:var(--c-ink-3);margin-top:3px', text: 'Scales every panel, button and label. Ctrl + and Ctrl − also work.' }),
          ),
          h('div', { cls: 'sec' }, h('div', { cls: 'kv' }, h('span', { cls: 'k', text: 'Scroll at screen edges' }), toggle(ui.session.cam.edgeScroll, (v) => (ui.session.cam.edgeScroll = v)))),
          h('div', { cls: 'row' }, btn('Controls & help', () => openHelp(ui), 'ghost small', 'info')),
        );
      }
    },
  });
}

export function openHelp(ui: GameUI) {
  ui.wm.open({
    id: 'help',
    title: 'How to play',
    icon: 'info',
    color: COLORS.set,
    width: 440,
    render: (b) => {
      const keys: [string, string][] = [
        ['WASD / Arrows', 'Move the camera'],
        ['Right-drag', 'Pan the camera'],
        ['Middle-drag / Q, E', 'Rotate the camera'],
        ['Mouse wheel', 'Zoom'],
        ['Touch', 'Drag to pan · pinch to zoom · twist to rotate'],
        ['R', 'Rotate the object you are placing'],
        ['Esc', 'Cancel tool / close window / exit ride camera'],
        ['Space', 'Pause'],
        ['K', 'Photo mode'],
        ['N / O', 'Show the map / cycle map overlays'],
        ['1 – 4', 'Game speed'],
        ['P / T / B', 'Paths / Terrain / Demolish'],
        ['F / M / H', 'Finances / Quests / Help'],
        ['G', 'Toggle the build grid'],
        ['F1', 'Hide the interface (screenshots!)'],
        ['U / J', 'Raise / lower bridge height while building paths'],
      ];
      const grid = h('div', { cls: 'help-keys' });
      for (const [k, v] of keys) grid.append(h('kbd', { text: k }), h('span', { text: v }));
      b.append(h('div', { cls: 'sec' }, h('h4', {}, ic('gear', 16), 'Controls'), grid));
      const tips = [
        'Connect every ride entrance and exit to a path, or guests can\'t reach them.',
        'Queue lines keep crowds tidy and make waiting guests visible.',
        'Guests need food, drinks and restrooms. Unhappy guests leave and drop litter.',
        'Hire handymen to sweep, mechanics to fix rides, security to stop vandals and entertainers to cheer everyone up.',
        'Scenery around rides raises their excitement rating.',
        'For coasters, add a chain lift on the first climb, then let gravity do the rest. Bank fast turns to keep lateral G-forces low.',
        'Complete quests to earn cash, XP and Golden Tickets. Leveling up unlocks new rides.',
      ];
      b.append(h('div', { cls: 'sec' }, h('h4', {}, ic('sparkle', 16), 'Tips'), ...tips.map((t) => h('div', { style: 'font-size:14px;font-weight:600;margin:6px 0;color:var(--c-ink-2)', text: '• ' + t }))));
    },
  });
}

// ------------------------------------------------------------------ game menu / saves

export function openGameMenu(ui: GameUI) {
  const sim = ui.sim;
  ui.session.audio.play('open');
  ui.wm.open({
    id: 'menu',
    title: 'Game Menu',
    icon: 'menu',
    color: COLORS.set,
    width: 380,
    render: (b) => {
      const name = h('input', { type: 'text', value: sim.park.name, maxlength: '40', style: 'flex:1' }) as HTMLInputElement;
      b.append(h('div', { cls: 'sec' }, h('h4', {}, ic('save', 16), 'Save game'), h('div', { cls: 'row', style: 'flex-wrap:nowrap' }, name, btn('Save', async () => {
        const slot = name.value.trim() || 'My Park';
        try {
          await saveGame(slot, sim.serialize());
          ui.toasts.show(`Saved "${slot}"`, 'good', 'save');
          ui.wm.wins.get('menu')?.rerender();
        } catch (e) {
          ui.toasts.show('Saving failed: ' + (e as Error).message, 'bad');
        }
      }, 'green small', 'save'))));
      const loadSec = h('div', { cls: 'sec' }, h('h4', {}, ic('folder', 16), 'Load game'));
      const list = h('div', { cls: 'list' });
      loadSec.append(list);
      listSaves().then((saves) => {
        if (!saves.length) list.append(h('div', { cls: 'li', text: 'No saved games yet.' }));
        for (const s of saves) {
          const li = h('div', { cls: 'li' }, ic(s.slot === 'autosave' ? 'rotate' : 'save', 22), h('div', { cls: 'main' }, h('div', { cls: 'a', text: s.slot === 'autosave' ? `Autosave: ${s.name}` : s.slot }), h('div', { cls: 'b', text: `${s.date} · ${formatNum(s.guests)} guests · Lv ${s.level} · ${new Date(s.savedAt).toLocaleString()}` })), btn('', async (e) => { e.stopPropagation(); await deleteSave(s.slot); ui.wm.wins.get('menu')?.rerender(); }, 'ghost small round', 'close', 'Delete'));
          li.addEventListener('click', async () => {
            try {
              const data = await loadGame(s.slot);
              (window as any).__app?.loadFromData(data);
            } catch (e) {
              ui.toasts.show('Loading failed: ' + (e as Error).message, 'bad');
            }
          });
          list.append(li);
        }
      });
      b.append(loadSec);
      const file = h('input', { type: 'file', accept: '.themesim,.json,application/gzip,application/json', style: 'display:none' }) as HTMLInputElement;
      file.addEventListener('change', async () => {
        const f = file.files?.[0];
        if (!f) return;
        try {
          const data = await importSave(f);
          (window as any).__app?.loadFromData(data);
        } catch (e) {
          ui.toasts.show('Import failed: ' + (e as Error).message, 'bad');
        }
      });
      b.append(h('div', { cls: 'sec' }, h('h4', {}, ic('folder', 16), 'Files'), h('div', { cls: 'row' }, btn('Export save file', async () => {
        const r = await exportSave(sim.serialize(), sim.park.name);
        if (r === 'unavailable') ui.toasts.show('Saving files isn\'t available in this view. Your saves are still kept in this browser.', 'bad');
      }, 'ghost small', 'save'), btn('Import save file', () => file.click(), 'ghost small', 'folder'), file)));
      b.append(h('div', { cls: 'row' }, btn('Help', () => openHelp(ui), 'ghost small', 'info'), btn('Quit to main menu', () => ui.confirm('Quit to the main menu?', 'Your park is saved, and Continue on the main menu picks it up again.', () => ui.session.onExit?.()), 'red small', 'home')));
    },
  });
}

export { SHIRT_COLORS };
