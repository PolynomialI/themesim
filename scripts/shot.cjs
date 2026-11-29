// Usage: node scripts/shot.mjs <url> <out.png> [waitMs] [w] [h]
const { chromium } = require('playwright');
(async () => {
const [url, out, wait = '4000', w = '1280', h = '720'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
try { await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 }); } catch (e) { logs.push('not ready: ' + e.message); }
await page.waitForTimeout(+wait);
if (process.env.EVAL) { try { console.log('EVAL:', JSON.stringify(await page.evaluate(process.env.EVAL))); } catch (e) { console.log('EVAL error', e.message); } await page.waitForTimeout(+(process.env.EVALWAIT || 1500)); }
await page.screenshot({ path: out, timeout: 180000 });
console.log(logs.slice(0, 30).join('\n'));
await browser.close();
})();
