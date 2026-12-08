// Tests the real hand-over: service worker → script inside the page → pending item → side panel.
// Uses a copy of the extension with host access, because the one-click "activeTab" grant cannot be simulated.
const { chromium } = require('playwright'); const fs = require('fs'); const http = require('http'); const path = require('path');
let failed = 0; const ok = (n, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + String(x).slice(0, 220) : '')); if (!c) failed++; };
(async () => {
  const copy = fs.mkdtempSync('/tmp/kobo-ext-'); fs.cpSync(path.join(__dirname, '..', 'extension'), copy, { recursive: true });
  const m = JSON.parse(fs.readFileSync(copy + '/manifest.json')); m.host_permissions = ['http://127.0.0.1/*', 'http://127.0.0.1:*/*']; fs.writeFileSync(copy + '/manifest.json', JSON.stringify(m));
  const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(fs.readFileSync(path.join(__dirname, 'fixtures/hostile.html'))); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync('/tmp/kobo-prof-'), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker'); const id = new URL(sw.url()).host;
  const page = await ctx.newPage(); await page.goto(`http://127.0.0.1:${port}/`);
  await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#all')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
  // The service worker can start before Chrome finishes its onInstalled event.
  const menuReady = await sw.evaluate(async () => {
    for (let attempt = 0; attempt < 30; attempt++) {
      const exists = await new Promise(resolve => chrome.contextMenus.update('kobo-save-selection', {}, () => resolve(!chrome.runtime.lastError)));
      if (exists) return true;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return false;
  });
  ok('context menu entry registered', menuReady);
  const res = await sw.evaluate(async (url) => { const [tab] = await chrome.tabs.query({ url: url + '*' }); const out = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, files: ['scan-page.js'] }); return out[0].result; }, `http://127.0.0.1:${port}/`);
  ok('script file returns its result to the service worker', res && res.ok && res.hidden.length >= 10 && /VISIBLE-ONE/.test(res.text), res && `${res.hidden.length} hidden`);
  // fire the real click handler
  const fired = await sw.evaluate(async (url) => { const [tab] = await chrome.tabs.query({ url: url + '*' }); const ev = chrome.contextMenus.onClicked; if (typeof ev.dispatch !== 'function') return 'no-dispatch';
    ev.dispatch({ menuItemId: 'kobo-save-selection', selectionText: 'fallback text', pageUrl: tab.url, frameId: 0 }, tab); return 'ok'; }, `http://127.0.0.1:${port}/`);
  if (fired === 'ok') {
    await page.waitForTimeout(1500);
    const pending = await sw.evaluate(async () => (await chrome.storage.local.get('kobo.pending'))['kobo.pending']);
    ok('click handler stores the scanned passage', pending && pending.pageScan === true && pending.hidden.length >= 10 && !/HID-/.test(pending.text) && /VISIBLE-LAST/.test(pending.text), pending && JSON.stringify(pending).slice(0, 160));
    const panel = ctx.pages().find((p) => p.url().includes('sidepanel.html'));
    ok('without a panel, the save form opens in a tab', !!panel);
    if (panel) { await panel.waitForSelector('#found:not([hidden])', { timeout: 9000 }); ok('side panel shows the page finds', /HID-WHITE/.test(await panel.textContent('#found-list')));
      await panel.click('#keep-clean'); await panel.fill('#c-title', 'Hostile page'); await panel.click('#capture button[type=submit]'); await panel.waitForSelector('#saved:not([hidden])');
      const file = await panel.evaluate(async () => (await chrome.storage.local.get('kobo.brain'))['kobo.brain'].files['notes/hostile-page.md']);
      ok('saved file holds only the visible text', file && /VISIBLE-ONE/.test(file.text) && !/HID-/.test(file.text) && /hidden items removed/.test(file.text), file && file.text.slice(-200)); }
  } else console.log('NOTE click handler could not be fired from a test (' + fired + ')');
  // a page Chrome protects: falls back to plain text
  if (fired === 'ok') {
    // Whitespace is a valid selection whose scanned visible text is empty.
    await page.evaluate(() => {
      const row = document.createElement('p');
      row.textContent = '   ';
      document.body.append(row);
      const range = document.createRange();
      range.selectNodeContents(row);
      getSelection().removeAllRanges(); getSelection().addRange(range);
    });
    await sw.evaluate(async url => {
      const [tab] = await chrome.tabs.query({ url: url + '*' });
      chrome.contextMenus.onClicked.dispatch({ menuItemId: 'kobo-save-selection',
        selectionText: 'browser fallback', frameId: 0, pageUrl: tab.url }, tab);
    }, `http://127.0.0.1:${port}/`);
    const panel = ctx.pages().find(p => p.url().includes('sidepanel.html'));
    await panel.waitForSelector('#found:not([hidden])');
    const item = await sw.evaluate(async () => (await chrome.storage.local.get('kobo.pending'))['kobo.pending']);
    ok('successful empty scan stays empty through the click handler', item.pageScan && item.text === '');
  }
  const prot = await sw.evaluate(async () => { const tab = await chrome.tabs.create({ url: 'chrome://version' }); await new Promise((r) => setTimeout(r, 500)); try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['scan-page.js'] }); return 'ran'; } catch (e) { return 'refused'; } });
  ok('protected pages refuse the script (plain-text fallback applies)', prot === 'refused', prot);
  await ctx.close(); server.close(); console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.message.split('\n').slice(0, 5).join('\n')); process.exit(1); });
