/**
 * Tiny DOM helpers, window manager, toasts and tooltips.
 */
import { icon } from './icons';

type Child = Node | string | number | null | undefined | false;

// ------------------------------------------------------------------ interface size

const ZOOM_KEY = 'themesim.uiZoom';
/** interface scale (CSS zoom on #ui); screen coordinates divide by it to land in UI space */
export let uiZoom = 1;
export function setUiZoom(z: number) {
  uiZoom = Math.max(0.7, Math.min(1.4, Math.round(z * 100) / 100));
  const el = document.getElementById('ui');
  if (el) {
    (el.style as any).zoom = uiZoom === 1 ? '' : String(uiZoom);
    el.style.setProperty('--uiz', String(uiZoom));
  }
  try {
    localStorage.setItem(ZOOM_KEY, String(uiZoom));
  } catch {
    /* ignore */
  }
}
export function loadUiZoom() {
  let z = 1;
  try {
    z = Number(localStorage.getItem(ZOOM_KEY)) || 1;
  } catch {
    /* ignore */
  }
  setUiZoom(z);
}
type Props = Record<string, any> & { cls?: string; style?: string | Partial<CSSStyleDeclaration>; html?: string; text?: string };

/** Create an element. `html` is for trusted static markup (icons); `text` sets textContent. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'cls') el.className = v;
    else if (k === 'style') {
      if (typeof v === 'string') el.style.cssText = v;
      else Object.assign(el.style, v);
    } else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (typeof v === 'boolean') {
      if (v) el.setAttribute(k, '');
    } else el.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return el;
}

/** span containing a trusted icon */
export function ic(name: string, size = 20, cls = ''): HTMLSpanElement {
  const s = document.createElement('span');
  s.style.display = 'inline-flex';
  s.innerHTML = icon(name, size, cls);
  return s;
}

export function btn(label: string | Node, onClick: (e: MouseEvent) => void, cls = '', iconName?: string, title?: string): HTMLButtonElement {
  const b = h('button', { cls: 'btn ' + cls, onclick: (e: MouseEvent) => { (window as any).__sfx?.('click'); onClick(e); }, title });
  if (iconName) b.append(ic(iconName, 18));
  if (label !== '') b.append(typeof label === 'string' ? document.createTextNode(label) : label);
  return b;
}

export function bar(frac: number, color = ''): HTMLDivElement {
  const b = h('div', { cls: 'bar ' + color });
  const i = h('i');
  i.style.width = Math.max(0, Math.min(100, frac * 100)) + '%';
  b.append(i);
  return b;
}

export function toggle(on: boolean, onChange: (v: boolean) => void): HTMLButtonElement {
  const t = h('button', { cls: 'toggle' + (on ? ' on' : '') });
  t.addEventListener('click', () => {
    on = !on;
    t.classList.toggle('on', on);
    onChange(on);
  });
  return t;
}

export function stepper(get: () => string, onDec: () => void, onInc: () => void): HTMLDivElement {
  const val = h('span', { cls: 'val', text: get() });
  const w = h(
    'div',
    { cls: 'stepper' },
    h('button', { html: icon('minus', 15), onclick: () => { onDec(); val.textContent = get(); } }),
    val,
    h('button', { html: icon('plus', 15), onclick: () => { onInc(); val.textContent = get(); } }),
  );
  return w;
}

export function kv(k: string, v: string | Node, cls = ''): HTMLDivElement {
  return h('div', { cls: 'kv' }, h('span', { cls: 'k', text: k }), typeof v === 'string' ? h('span', { cls: 'v ' + cls, text: v }) : v);
}

// ------------------------------------------------------------------ windows

export interface WinOpts {
  id: string;
  title: string;
  icon?: string;
  color?: string;
  width?: number;
  tabs?: { id: string; label: string; icon?: string }[];
  render: (body: HTMLElement, tab: string) => void;
  /** re-render every N seconds while open (0 = never) */
  refresh?: number;
  onClose?: () => void;
  x?: number;
  y?: number;
}

export interface Win {
  el: HTMLElement;
  body: HTMLElement;
  opts: WinOpts;
  tab: string;
  t: number;
  setTitle(t: string): void;
  rerender(): void;
  close(): void;
}

export class WindowManager {
  wins = new Map<string, Win>();
  private z = 10;
  private cascade = 0;
  /** space kept free on the right (the map dock) when placing new windows */
  rightInset = 0;
  constructor(private root: HTMLElement) {}

  open(o: WinOpts): Win {
    const ex = this.wins.get(o.id);
    if (ex) {
      ex.opts = o;
      ex.rerender();
      this.focus(ex);
      return ex;
    }
    const el = h('div', { cls: 'win' });
    if (o.color) el.style.setProperty('--hb', o.color);
    el.style.width = (o.width ?? 380) + 'px';
    const W = window.innerWidth / uiZoom;
    const x = o.x ?? Math.max(10, W - (o.width ?? 380) - 20 - this.rightInset - (this.cascade % 5) * 26);
    const y = o.y ?? 84 + (this.cascade % 5) * 26;
    this.cascade++;
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    const title = h('span', { cls: 't', text: o.title });
    const head = h('div', { cls: 'wh' }, o.icon ? ic(o.icon, 22) : null, title, h('button', { cls: 'wx', html: icon('close', 16), title: 'Close (Esc)', onclick: () => win.close() }));
    const tabs = o.tabs ? h('div', { cls: 'wtabs' }) : null;
    const body = h('div', { cls: 'wb' });
    el.append(head);
    if (tabs) el.append(tabs);
    el.append(body);
    const win: Win = {
      el,
      body,
      opts: o,
      tab: o.tabs?.[0]?.id ?? '',
      t: 0,
      setTitle: (t) => (title.textContent = t),
      rerender: () => {
        const st = body.scrollTop;
        body.replaceChildren();
        if (tabs && win.opts.tabs) {
          tabs.replaceChildren(
            ...win.opts.tabs.map((t) =>
              h('button', { cls: t.id === win.tab ? 'on' : '', onclick: () => { win.tab = t.id; win.rerender(); (window as any).__sfx?.('tab'); } }, t.icon ? ic(t.icon, 16) : null, t.label),
            ),
          );
        }
        win.opts.render(body, win.tab);
        body.scrollTop = st;
      },
      close: () => {
        el.remove();
        this.wins.delete(o.id);
        win.opts.onClose?.();
      },
    };
    // dragging
    let drag: { x: number; y: number; ox: number; oy: number } | null = null;
    head.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('.wx')) return;
      drag = { x: e.clientX / uiZoom, y: e.clientY / uiZoom, ox: el.offsetLeft, oy: el.offsetTop };
      head.setPointerCapture(e.pointerId);
      this.focus(win);
    });
    head.addEventListener('pointermove', (e) => {
      if (!drag) return;
      el.style.left = Math.max(-200, Math.min(window.innerWidth / uiZoom - 80, drag.ox + e.clientX / uiZoom - drag.x)) + 'px';
      el.style.top = Math.max(0, Math.min(window.innerHeight / uiZoom - 50, drag.oy + e.clientY / uiZoom - drag.y)) + 'px';
    });
    head.addEventListener('pointerup', () => (drag = null));
    el.addEventListener('pointerdown', () => this.focus(win));
    this.root.append(el);
    this.wins.set(o.id, win);
    this.focus(win);
    win.rerender();
    return win;
  }

  focus(w: Win) {
    w.el.style.zIndex = String(++this.z);
  }

  close(id: string) {
    this.wins.get(id)?.close();
  }

  closeTop(): boolean {
    let top: Win | null = null;
    let tz = -1;
    for (const w of this.wins.values()) {
      const z = Number(w.el.style.zIndex);
      if (z > tz) {
        tz = z;
        top = w;
      }
    }
    if (top) {
      top.close();
      return true;
    }
    return false;
  }

  closeAll() {
    for (const w of [...this.wins.values()]) w.close();
  }

  tick(dt: number) {
    for (const w of this.wins.values()) {
      if (!w.opts.refresh) continue;
      w.t += dt;
      if (w.t >= w.opts.refresh) {
        w.t = 0;
        // don't re-render while the pointer is over the window (keeps buttons stable)
        if (w.el.matches(':hover')) continue;
        // don't re-render while the user is interacting with an input
        const a = document.activeElement;
        if (a && w.el.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA')) continue;
        w.rerender();
      }
    }
  }
}

// ------------------------------------------------------------------ toasts

export class Toasts {
  el: HTMLElement;
  constructor(root: HTMLElement) {
    this.el = h('div', { cls: 'toasts' });
    root.append(this.el);
  }
  show(text: string, kind: 'good' | 'bad' | 'info' = 'info', iconName?: string) {
    const t = h('div', { cls: 'toast ' + kind }, iconName ? ic(iconName, 18) : null, text);
    this.el.append(t);
    while (this.el.children.length > 4) this.el.firstElementChild?.remove();
    setTimeout(() => {
      t.style.transition = 'opacity .3s, transform .3s';
      t.style.opacity = '0';
      t.style.transform = 'translateY(-6px)';
      setTimeout(() => t.remove(), 320);
    }, 2600);
  }
}

// ------------------------------------------------------------------ tooltips (data-tip attribute)

export function installTooltips(root: HTMLElement) {
  const tip = h('div', { cls: 'tooltip' });
  tip.style.display = 'none';
  root.append(tip);
  let cur: HTMLElement | null = null;
  root.addEventListener('pointerover', (e) => {
    const t = (e.target as HTMLElement).closest('[data-tip]') as HTMLElement | null;
    if (!t) return;
    cur = t;
    tip.textContent = t.dataset.tip ?? '';
    tip.style.display = 'block';
  });
  root.addEventListener('pointermove', (e) => {
    if (!cur) return;
    if (!cur.isConnected) {
      cur = null;
      tip.style.display = 'none';
      return;
    }
    const x = Math.min(window.innerWidth / uiZoom - tip.offsetWidth - 8, e.clientX / uiZoom + 14);
    const y = Math.max(8, e.clientY / uiZoom - tip.offsetHeight - 12);
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  });
  root.addEventListener('pointerdown', () => {
    cur = null;
    tip.style.display = 'none';
  });
  root.addEventListener('pointerout', (e) => {
    const t = (e.target as HTMLElement).closest('[data-tip]');
    if (t && t === cur && !(e.relatedTarget && t.contains(e.relatedTarget as Node))) {
      cur = null;
      tip.style.display = 'none';
    }
  });
}
