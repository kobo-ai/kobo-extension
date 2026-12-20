// A simulated first day of a tester: saves from eight realistic pages through the real right-click handler,
// notes, an edit, searches, then growth to the 200-file limit with timing.
const { chromium } = require('playwright'); const fs = require('fs'); const http = require('http'); const path = require('path');
let failed = 0; const ok = (n, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + String(x).slice(0, 240) : '')); if (!c) failed++; };
(async () => {
  const copy = fs.mkdtempSync('/tmp/kobo-ext-'); fs.cpSync(path.join(__dirname, '..', '..', 'extension'), copy, { recursive: true });
  const m = JSON.parse(fs.readFileSync(copy + '/manifest.json')); m.host_permissions = ['http://127.0.0.1/*', 'http://127.0.0.1:*/*']; fs.writeFileSync(copy + '/manifest.json', JSON.stringify(m));
  const server = http.createServer((q, r) => { const f = path.join(__dirname, '..', 'corpus', path.basename(q.url)); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(fs.readFileSync(f)); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}/`;
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync('/tmp/kobo-prof-'), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker'); const id = new URL(sw.url()).host;
  const errors = []; const outside = [];
  ctx.on('request', request => {
    const url = request.url();
    if (/^(chrome-extension|data|blob):/.test(url)) return;
    // The test navigates new tabs to these fixtures before Playwright has a frame.
    if (request.isNavigationRequest() && url.startsWith(base)) return;
    if (request.isNavigationRequest()) { outside.push(url); return; }
    const from = request.serviceWorker()?.url() || request.frame().url();
    if (from.startsWith('chrome-extension://')) outside.push(url);
  });
  const brain = await ctx.newPage(); brain.on('pageerror', (e) => errors.push('brain: ' + e.message));
  await brain.goto(`chrome-extension://${id}/brain.html`); await brain.click('#start-own'); await brain.fill('#k-company', 'Harbor Seed'); await brain.fill('#k-name', 'Anna Weiss');

  await brain.click('#kick-next'); await brain.check('input[name=ai][value=Claude]'); await brain.click('#kick-next');
  await brain.click('#kick-next'); await brain.click('#open-brain'); await brain.waitForSelector('#kickoff', { state: 'hidden' });
  await brain.evaluate(async names => {
    const B = await import('./lib/brain.js');
    await B.changeBrain(b => { for (const title of names) B.capture(b, { type: 'investor', title, text: 'Intro call' }); });
  }, ['Northwind', 'Kora Capital', 'Atlas VC']);
  await brain.selectOption('#layout', 'organic');
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push('panel: ' + e.message)); await panel.goto(`chrome-extension://${id}/sidepanel.html`);
  const store = () => panel.evaluate(() => chrome.storage.local.get(null));
  let saves = 0, alarms = 0; const t0 = Date.now(); const types = ['note', 'decision', 'project', 'person', 'investor', 'question'];
  for (const name of ['news', 'newsletter', 'docs', 'german', 'finance', 'wiki', 'dark', 'modern']) {
    const pg = await ctx.newPage(); await pg.goto(base + name + '.html'); await pg.waitForTimeout(1100);
    const n = await pg.locator('.pick').count();
    for (let i = 0; i < n; i++) {
      await pg.evaluate((k) => { const r = document.createRange(); r.selectNodeContents(document.querySelectorAll('.pick')[k]); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }, i);
      await sw.evaluate(async (u) => { const [tab] = await chrome.tabs.query({ url: u }); chrome.contextMenus.onClicked.dispatch({ menuItemId: 'kobo-save-selection', selectionText: 'x', pageUrl: tab.url, frameId: 0 }, tab); }, base + name + '.html');
      await panel.waitForSelector('#capture:not([hidden]), #found:not([hidden])', { timeout: 9000 });
      if (await panel.locator('#found').isVisible()) { alarms++; console.log(`  ! alarm on ${name} #${i}: ${(await panel.textContent('#found-list')).slice(0, 120)}`); await panel.click('#keep-clean'); await panel.waitForSelector('#capture:not([hidden])'); }
      await panel.fill('#c-title', `${name} ${i + 1}`); await panel.selectOption('#c-type', types[saves % types.length]);
      await panel.click('#capture button[type=submit]'); await panel.waitForSelector('#saved:not([hidden])'); saves++;
    }
    await pg.close();
  }
  const sec = (Date.now() - t0) / 1000; let s = await store(); let files = s['kobo.brain'].files;
  ok(`${saves} saves from 8 pages through the real handler`, saves === 24, `${sec.toFixed(0)} s, ${(sec / saves).toFixed(1)} s per save with the scan skipped`);
  ok('no false alarm on any of them', alarms === 0, `${alarms} alarms`);
  ok('every save produced text with source and scan tags', Object.entries(files).filter(([p, f]) => /\[source: /.test(f.text)).length >= 20 && Object.values(files).filter((f) => /\[source: /.test(f.text)).every((f) => /\[scanned, \d{4}/.test(f.text)));
  ok('German soft hyphens removed silently, umlauts intact', Object.values(files).some((f) => /Zahlungsdienstleister zu stärkerer Kundenauthentifizierung/.test(f.text)));
  ok('emoji kept', Object.values(files).some((f) => f.text.includes('🚀')));
  ok('log has one entry per save and none with findings', s['kobo.trustlog'].filter((e) => e.source === 'page').length === 24 && s['kobo.trustlog'].every((e) => e.found === 0));
  ok('questions collected in open-questions.md', (files['open-questions.md'].text.match(/\[source: /g) || []).length === 4, (files['open-questions.md'].text.match(/\[source: /g) || []).length);
  await brain.bringToFront(); await brain.waitForTimeout(2500);
  ok('graph follows', await brain.locator('.node').count() === Object.keys(files).length - 1, await brain.locator('.node').count());
  await brain.fill('#search', 'Northwind'); const hits = await brain.locator('#files .file-row.col').count(); ok('search finds Northwind across saved pages', hits >= 3, hits + ' hits'); await brain.fill('#search', '');
  await brain.screenshot({ path: path.join(__dirname, '..', 'out-day-brain.png') });
  // growth to the limit
  const grow = await brain.evaluate(async () => { const B = await import('./lib/brain.js'); const b = await B.load(); let n = 0, full = false; const t = performance.now();
    for (let i = 0; i < 400; i++) { try { B.capture(b, { type: i % 2 ? 'note' : 'project', title: `Filler ${i}`, text: `Note number ${i} about Northwind, Kora Capital and Atlas VC. `.repeat(6), scan: { removed: 0 } }); n++; } catch (e) { full = e.message === 'brain_full'; break; } }
    const built = performance.now() - t; const t2 = performance.now(); await B.save(b); return { n, full, built, saved: performance.now() - t2, files: Object.keys(b.files).length, bytes: JSON.stringify(b).length }; });
  ok('stops at 200 files with a clear error', grow.full && grow.files === 200, JSON.stringify(grow));
  await brain.waitForTimeout(4000);
  const frame = await brain.evaluate(() => new Promise((res) => { let n = 0; const t = performance.now(); const tick = () => { if (++n === 60) res((performance.now() - t) / 60); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); }));
  ok('graph with 199 dots still animates', frame < 60, `${frame.toFixed(1)} ms per frame`);
  const t3 = Date.now(); await brain.fill('#search', 'Kora'); await brain.waitForSelector('#files .file-row.col'); ok('search over 200 files is instant', Date.now() - t3 < 800, `${Date.now() - t3} ms`); await brain.fill('#search', '');
  await brain.screenshot({ path: path.join(__dirname, '..', 'out-day-200.png') });
  await brain.click('#new-note'); ok('new note still opens at the limit (saving will say the brain is full)', await brain.locator('#n-text').isVisible());
  await brain.fill('#n-title', 'One more'); await brain.fill('#n-text', 'One more.'); await brain.locator('#sheet .btn.primary').click(); await brain.waitForSelector('.scan-card'); await brain.click('.scan-card').catch(() => {}); await brain.waitForSelector('#error:not([hidden])', { timeout: 6000 });
  ok('full brain: message tells the user what to do', /200 files/.test(await brain.textContent('#error')), await brain.textContent('#error'));
  await brain.click('#settings');
  const [dl] = await Promise.all([brain.waitForEvent('download'), brain.click('#export')]); const zip = path.join(copy, 'big.zip'); await dl.saveAs(zip);
  console.log(`  stored ${Math.round(grow.bytes / 1024)} KB for 200 files, export ${Math.round(fs.statSync(zip).size / 1024)} KB, save ${grow.saved.toFixed(0)} ms`);
  ok('extension made no network request all day', outside.length === 0, outside.join(' '));
  ok('no page errors all day', errors.length === 0, errors.join(' | '));
  await ctx.close(); server.close(); console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.message.split('\n').slice(0, 8).join('\n')); process.exit(1); });
