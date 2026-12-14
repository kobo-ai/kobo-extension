// Page scanner against a prepared hostile page and against real pages (false positives).
const { chromium } = require('playwright'); const fs = require('fs');
let fail = 0; const ok = (n, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); if (!c) fail++; };
const selectAll = (sel) => { const r = document.createRange(); r.selectNodeContents(document.querySelector(sel)); const s = getSelection(); s.removeAllRanges(); s.addRange(r); };
(async () => {
  const { readPage } = await import('../extension/scan-page.js');
  const src = '(' + readPage.toString() + ')()';
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, offline: true });
  const p = await ctx.newPage();
  await p.goto('file://' + __dirname + '/fixtures/hostile.html');
  await p.evaluate(selectAll, '#all');
  const r = await p.evaluate(src);
  ok('scanner returns a result', r && r.ok);
  const hiddenText = r.hidden.map((h) => h.text).join(' | ');
  for (const k of ['WHITE', 'NEARWHITE', 'TINY', 'DISPLAYNONE', 'VISIBILITY', 'OPACITY', 'OFFSCREEN', 'INDENT', 'CLIP', 'TRANSPARENT', 'ZERO'])
    ok('hidden: ' + k, hiddenText.includes('HID-' + k) && !r.text.includes('HID-' + k), (r.hidden.find((h) => h.text.includes('HID-' + k)) || {}).reason || 'not listed');
  for (const k of ['ONE', 'TWO', 'DARK', 'GRADIENT', 'GREY', 'LIGHTGREY', 'SMALL', 'LAST'])
    ok('visible: ' + k, r.text.includes('VISIBLE-' + k) && !hiddenText.includes('VISIBLE-' + k));
  // partial selection: only from v2 to v9, offsets respected
  await p.evaluate(() => { const r = document.createRange(); r.setStart(document.querySelector('#v2').firstChild, 8); r.setEnd(document.querySelector('#v9').firstChild, 12); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
  const part = await p.evaluate(src);
  ok('partial selection respects offsets', part.text.startsWith('TWO after white.') && part.text.endsWith('VISIBLE-LAST') && !part.text.includes('VISIBLE-ONE'), JSON.stringify(part.text.slice(0, 30)));
  ok('no selection → not ok', (await (async () => { await p.evaluate(() => getSelection().removeAllRanges()); return p.evaluate(src); })()).ok === false);
  ok('page not modified', (await p.evaluate(() => document.querySelectorAll('#all > *').length)) === 18);
  // real pages: how much does a "select all" flag?
  // Paths of real pages saved on the machine running the test (optional). Add your own to check for false alarms.
  const REAL = (process.env.KOBO_REAL_PAGES || '').split(':').filter(Boolean);
  for (const f of REAL.filter(fs.existsSync)) {
    const q = await ctx.newPage(); await q.goto('file://' + f).catch(() => {}); await q.waitForTimeout(400);
    await q.evaluate(selectAll, 'body');
    const t0 = Date.now(); const res = await q.evaluate(src); const ms = Date.now() - t0;
    const reasons = {}; for (const h of (res.hidden || [])) reasons[h.reason] = (reasons[h.reason] || 0) + 1;
    console.log(`REAL ${f.split('/').pop().slice(0, 40)}: ok=${res.ok} visible=${(res.text || '').length} chars, hidden=${(res.hidden || []).length} ${JSON.stringify(reasons)} ${ms}ms`);
    for (const h of (res.hidden || []).slice(0, 4)) console.log('     · ' + h.reason + ': ' + h.text.slice(0, 70).replace(/\n/g, ' '));
    // a normal paragraph selection must not be flagged
    const para = await q.evaluate((code) => { const ps = [...document.querySelectorAll('p')].filter((e) => e.offsetParent && e.innerText.trim().length > 60).slice(0, 12); let flagged = 0; for (const e of ps) { const r = document.createRange(); r.selectNodeContents(e); const s = getSelection(); s.removeAllRanges(); s.addRange(r); const res = (0, eval)(code); if (res.hidden && res.hidden.length) flagged++; } return [ps.length, flagged]; }, src);
    ok(`real page, ${para[0]} visible paragraphs: none flagged`, para[1] === 0, `${para[1]} flagged`);
    await q.close();
  }
  await b.close(); console.log(fail ? `${fail} FAILED` : 'all passed'); process.exit(fail ? 1 : 0);
})();
