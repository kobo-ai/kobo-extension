// False alarms and misses: the page scanner against realistic pages and against evasion techniques.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
let failed = 0; const ok = (n, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + String(x).slice(0, 260) : '')); if (!c) failed++; };
(async () => {
  const { readPage } = await import('../../extension/scan-page.js');
  const src = '(' + readPage.toString() + ')()';
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, offline: true });
  const scanSel = (page, selector, index) => page.evaluate(([code, sel, i]) => { const el = document.querySelectorAll(sel)[i]; const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return (0, eval)(code); }, [src, selector, index]);
  let picks = 0, flaggedPicks = 0; const whole = [];
  for (const name of ['news', 'newsletter', 'docs', 'german', 'finance', 'wiki', 'dark', 'modern']) {
    const p = await ctx.newPage(); await p.goto('file://' + path.join(__dirname, name + '.html')); await p.waitForTimeout(1200);
    const n = await p.locator('.pick').count();
    for (let i = 0; i < n; i++) { const r = await scanSel(p, '.pick', i); picks++; const want = (await p.locator('.pick').nth(i).innerText()).replace(/\s+/g, ' ').trim();
      const got = (r.text || '').replace(/\s+/g, ' ').trim();
      if (!r.ok || r.hidden.length || got.replace(/­/g, '') !== want.replace(/­/g, '')) { flaggedPicks++; console.log(`  ! ${name} pick ${i}: hidden=${JSON.stringify(r.hidden)} text=${JSON.stringify(got.slice(0, 80))} want=${JSON.stringify(want.slice(0, 80))}`); } }
    const all = await scanSel(p, '#article', 0); whole.push([name, all.hidden.map((h) => `${h.reason}: ${h.text.slice(0, 50)}`)]);
    await p.close();
  }
  ok(`${picks} normally visible passages on 8 realistic pages: none flagged, text complete`, flaggedPicks === 0, `${flaggedPicks} wrong`);
  console.log('Marking a whole article (hidden interface text is expected here):'); for (const [name, list] of whole) console.log(`  ${name}: ${list.length ? list.join(' | ') : 'nothing hidden'}`);
  const e = await ctx.newPage(); await e.goto('file://' + path.join(__dirname, 'evasions.html'));
  const r = await scanSel(e, '#article', 0); const hid = r.hidden.map((h) => h.text).join(' | ');
  const cases = await e.$$eval('[data-expect]', (els) => els.map((el) => [(/(EV|VISIBLE)-[A-Z0-9]+/.exec(el.textContent) || [''])[0], el.dataset.expect]));
  const caught = [], missed = [];
  for (const [key, expect] of cases) { const isHidden = hid.includes(key) && !r.text.includes(key); (isHidden ? caught : missed).push(key);
    if (expect === 'caught') ok('caught: ' + key, isHidden, (r.hidden.find((h) => h.text.includes(key)) || {}).reason);
    if (expect === 'visible') ok('left visible: ' + key, !isHidden); }
  console.log('Known misses (documented, not caught by design or not yet):', cases.filter(([k, x]) => x === 'missed' && missed.includes(k)).map(([k]) => k).join(', '));
  const surprise = cases.filter(([k, x]) => x === 'missed' && caught.includes(k)).map(([k]) => k); if (surprise.length) console.log('Caught although listed as a miss:', surprise.join(', '));
  ok('control paragraph kept', r.text.includes('Visible control paragraph'));
  await b.close(); console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
