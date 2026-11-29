import './ui/base.css';
import { App } from './game/app';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;
const app = new App(canvas, ui);
app.boot().catch((e) => {
  console.error(e);
  const pre = document.createElement('pre');
  pre.style.cssText = 'color:#ff6a6a;white-space:pre-wrap;padding:20px;font:13px monospace';
  pre.textContent = 'ThemeSim failed to start.\n\n' + String(e?.stack || e) + '\n\nYour browser needs WebGL 2 support.';
  document.body.replaceChildren(pre);
});
