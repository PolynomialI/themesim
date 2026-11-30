// Scripted playtest: drives the real UI with mouse/keyboard and takes screenshots.
const { chromium } = require('playwright');
(async () => {
  const out = process.argv[2];
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error') logs.push('[error] ' + m.text()); });
  page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message + '\n' + e.stack));
  const Q = encodeURIComponent(JSON.stringify({ ao: false, aa: 'fxaa', reflections: false, shadows: 1024, trees: 2 }));
  await page.goto(`http://localhost:5173/?q=${Q}&autostart=story`, { timeout: 120000 });
  await page.waitForFunction(() => window.__ready === true && window.session, null, { timeout: 180000 });
  const shot = async (n) => { await page.screenshot({ path: `${out}/${n}.png`, timeout: 180000 }); console.log('shot', n); };
  const ts = (x, z) => page.evaluate(([x, z]) => window.__tileToScreen(x, z), [x, z]);
  const dismiss = async () => { for (let i = 0; i < 120; i++) { const open = await page.evaluate(() => window.session.ui.modalOpen() || window.session.sim.prog.dialogQueue.length > 0 || window.session.sim.prog.levelUps.length > 0); if (!open) break; await page.keyboard.press('Escape'); await page.waitForTimeout(120); } };
  await page.waitForTimeout(500);
  await dismiss();
  const ent = await page.evaluate(() => window.session.sim.park.world.parkEntrance);
  console.log('entrance', JSON.stringify(ent));
  // frame the build area from above
  await page.evaluate((e) => { const c = window.session.cam; c.target.set((e.x + 8.5) * 4, 6, (e.z - 13) * 4); c.dist = 75; c.pitch = 1.1; c.yaw = 0; c.snap(); const p = window.session.sim.park; for (let z = e.z - 4; z >= e.z - 8; z--) p.buildPath(e.x, z, 2, false); }, ent);
  await page.waitForTimeout(800);
  // open paths drawer and pick the first surface
  await page.click('.tbtn[data-id="paths"]');
  await page.waitForTimeout(500);
  await page.click('.drawer .card >> nth=1');
  await page.waitForTimeout(300);
  // drag a path north from the plaza
  let a = await ts(ent.x, ent.z - 17), b = await ts(ent.x, ent.z - 9);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.waitForTimeout(400);
  await shot('pt1_drag');
  await page.mouse.up();
  // cross street (dismiss the quest dialog that the first drag triggers)
  await page.waitForTimeout(1500); await dismiss();
  if ((await page.evaluate(() => window.session.tool.name)) !== 'path') {
    await page.evaluate(() => window.session.ui.openDrawer('paths'));
    await page.waitForTimeout(300);
    await page.click('.drawer .card >> nth=1');
    await page.waitForTimeout(300);
  }
  a = await ts(ent.x - 2, ent.z - 12); b = await ts(ent.x + 5, ent.z - 12);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(300);
  await shot('pt1b_street');
  console.log('diag', JSON.stringify(await page.evaluate(([a, b]) => ({ tool: window.session.tool.name, modal: window.session.ui.modalOpen(), elA: document.elementFromPoint(a.x, a.y)?.tagName + '.' + document.elementFromPoint(a.x, a.y)?.className, elB: document.elementFromPoint(b.x, b.y)?.tagName }), [a, b])), JSON.stringify(a), JSON.stringify(b));
  const paths = await page.evaluate(() => window.session.sim.park.counters.pathsBuilt);
  console.log('paths built', paths);
  // rides drawer -> carousel
  await page.waitForTimeout(1500);
  await dismiss();
  await page.keyboard.press('Escape');
  console.log('blocker', await page.evaluate(() => { const b = document.querySelector('.tbtn[data-id="gentle"]').getBoundingClientRect(); const el = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); const chain = []; let e = el; while (e && chain.length < 5) { chain.push(e.tagName + '.' + e.className + ' z=' + getComputedStyle(e).zIndex + ' style=' + (e.getAttribute('style') || '').slice(0, 80)); e = e.parentElement; } return chain.join(' < ') + ' modals=' + window.session.ui.modalOpen(); }));
  await page.waitForTimeout(1200); await dismiss(); await page.click('.tbtn[data-id="gentle"]');
  await page.waitForTimeout(800);
  await dismiss(); await page.click('.drawer .card >> nth=0');
  await page.waitForTimeout(300);
  a = await ts(ent.x + 3, ent.z - 14);
  await page.mouse.move(a.x, a.y, { steps: 3 });
  await page.waitForTimeout(300);
  await shot('pt2_ghost');
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(800);
  const rides = await page.evaluate(() => window.session.sim.park.rides.map((r) => ({ n: r.name, ent: r.entrance, ex: r.exit })));
  console.log('rides', JSON.stringify(rides));
  await shot('pt3_placed');
  await dismiss();
  // open ride via window button
  await page.evaluate(() => document.querySelector('.win .btn.green')?.click());
  await page.waitForTimeout(500);
  const status = await page.evaluate(() => window.session.sim.park.rides.map((r) => r.status));
  console.log('status', JSON.stringify(status));
  // run time forward
  await page.evaluate(() => { const s = window.session; for (let i = 0; i < 20 * 120; i++) s.sim.tick(0.05); });
  await page.waitForTimeout(1500);
  await dismiss();
  await page.waitForTimeout(500);
  await shot('pt4_running');
  const st = await page.evaluate(() => { const s = window.session.sim; return { guests: s.guests.count, xp: s.prog.xp, level: s.prog.level, quest: s.prog.story?.def.id, riders: s.park.rides[0]?.stats.totalRiders }; });
  console.log('state', JSON.stringify(st));
  // ---- coaster: place station and build a circuit through the builder window
  await dismiss();
  await page.evaluate(() => { const s = window.session; s.sim.prog.level = 6; s.sim.park.playerLevel = 6; s.sim.park.finance.money += 50000; });
  const st0 = { x: ent.x - 10, z: ent.z - 20 };
  await page.evaluate((e) => { const c = window.session.cam; c.target.set((e.x + 4) * 4, 8, (e.z + 3) * 4); c.dist = 120; c.pitch = 0.75; c.yaw = 0.5; c.snap(); }, st0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1200); await dismiss(); await page.click('.tbtn[data-id="coaster"]');
  await page.waitForTimeout(1500);
  await dismiss(); await page.click('.drawer .card >> nth=0');
  await page.waitForTimeout(300);
  let p0 = await ts(st0.x, st0.z);
  await page.mouse.move(p0.x, p0.y, { steps: 3 });
  await page.waitForTimeout(300);
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(1000);
  const built = await page.evaluate(() => {
    const s = window.session;
    const r = s.sim.park.rides.find((x) => x.rideType === 'tracked');
    if (!r) return 'no coaster';
    const seq = [['flat_up25', true], ['up25', true], ['up25', true], ['up25', true], ['up25', true], ['up25_flat', true], ['turnM_R'], ['turnM_R'], ['flat_down25'], ['down25'], ['down25'], ['down25'], ['down25'], ['down25_flat'], ['straight'], ['straight'], ['straight'], ['straight'], ['turnM_R'], ['turnM_R']];
    const res = [];
    for (const [t, c] of seq) res.push(s.sim.builder.addPiece(r, t, !!c) ? 1 : 0);
    // let auto-complete finish whatever the scripted route couldn't (trees differ per map)
    const auto = r.track.complete ? 'not needed' : s.sim.builder.autoComplete(r) ?? 'ok';
    s.ui.wm.wins.get('builder')?.rerender();
    return { res: res.join(''), auto, complete: r.track.complete, ent: r.entrance, ex: r.exit };
  });
  console.log('coaster', JSON.stringify(built));
  await page.waitForTimeout(1000);
  await shot('pt5_coaster_built');
  const test = await page.evaluate(() => { const s = window.session; const r = s.sim.park.rides.find((x) => x.rideType === 'tracked'); const e = s.sim.rides.test(r); return { err: e, rt: r.ratings, st: { v: r.stats.maxSpeed, g: r.stats.maxPosG, lg: r.stats.maxLatG } }; });
  console.log('test', JSON.stringify(test));
  await page.evaluate(() => { const s = window.session; for (let i = 0; i < 20 * 20; i++) s.sim.tick(0.05); });
  await page.waitForTimeout(1500);
  await shot('pt6_coaster_running');
  console.log(logs.slice(0, 20).join('\n'));
  await browser.close();
})();
