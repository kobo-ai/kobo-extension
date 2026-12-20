const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function run() {
  const ext = path.resolve(process.argv[2] || 'extension');
  const ctx = await chromium.launchPersistentContext('', {
    channel:'chromium', headless:true, viewport:{ width:1440, height:920 },
    args:['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  const errors = [];
  ctx.on('page', p => p.on('pageerror', err => errors.push(err.message)));
  ctx.setDefaultTimeout(5000);
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const page = await ctx.newPage();
    await page.goto(new URL('/brain.html',sw.url()).href);
    const original = await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const D = await import('./lib/deals.js');
      const brain = B.createProfile({company:'Test company'});
      const privateNote = B.capture(brain,{title:'Private note',text:'Sensitive',links:[]});
      const a = B.capture(brain,{title:'Research',text:'A public outline',links:[privateNote]});
      const b = B.capture(brain,{title:'Project summary',text:'<b>Plain text</b>',url:'https://user:pass@example.org/story?token=private#here',links:[a]});
      const c = B.capture(brain,{title:'Internal memo',text:'Internal only',links:[b]});
      brain.branches = [[b,a],[c,b]];
      await B.save(brain);
      await chrome.storage.local.set({[D.DEALS_KEY]:[{id:'test',name:'Test deal',points:{hidden:'private-field'},
        notes:[{id:'one',title:'Launch',url:'https://example.com/launch',text:'Launch note',date:'2026-01-01'}]}]});
      return chrome.storage.local.get([B.BRAIN_KEY,D.DEALS_KEY]);
    });
    await page.reload();
    const opened = ctx.waitForEvent('page');
    assert.ok(await page.locator('#share-branches').isHidden());
    await page.evaluate(() => chrome.tabs.create({url: chrome.runtime.getURL('share.html')}));
    const p = await opened;
    const dot = name => p.locator('.dots label').filter({hasText:name}).locator('input');
    const click = name => p.getByRole('button',{name,exact:true}).click();
    await dot('Research').check();
    assert(await dot('Internal memo').isChecked());
    assert(!await dot('Private note').isChecked());
    await dot('Internal memo').uncheck();
    await dot('Test deal').check();
    assert(await dot('Launch').isChecked());
    await click('Continue');
    await p.getByLabel('Headline').fill('Machines and money');
    await p.getByLabel('Introduction').fill('A private preview');
    await click('Save preview');
    await p.locator('.map').waitFor();
    assert.equal(await p.locator('nav button').count(),4);
    assert.equal(await p.locator('.sources a').count(),2);
    assert.equal(await p.locator('.sources a').first().getAttribute('href'),'https://example.org/story');
    const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('kobo.share.v1.'+location.hash.slice(7))));
    const result = await saved();
    assert.equal(result.edges.length,2);
    assert(!/private-field|Internal memo|Internal only|token=|Sensitive|notes\/private|user:pass/.test(JSON.stringify(result)));
    await p.locator('.map button[title="Project summary"]').click();
    assert.match(await p.locator('.detail p').innerText(),/<b>Plain text<\/b>/);
    assert.equal(await p.locator('.detail b').count(),0);
    await p.locator('.related button').first().click();
    assert.equal(await p.locator('.detail h2').innerText(),'Research');
    await click('Edit page');
    await p.getByLabel('Byline').fill('Editor');
    await click('Change selection');
    await dot('Launch').uncheck();
    await click('Continue');
    await click('Save preview');
    await p.reload();
    await p.locator('.map').waitFor();
    await p.locator('.map button[title="Test deal"]').click();
    assert(!/null|undefined/.test(await p.locator('#paper').innerText()));
    assert.equal((await saved()).author,'Editor');
    assert.equal((await saved()).edges.length,1);
    await click('Mobile');
    assert((await p.locator('#paper').boundingBox()).width <= 390);
    for (const width of [375,768,1280]) {
      await p.setViewportSize({width,height:900});
      assert(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    }
    await click('Social card');
    const download = p.waitForEvent('download');
    await click('Download PNG');
    const png = require('node:fs').readFileSync(await (await download).path());
    assert.equal(png.readUInt32BE(16),1200);
    assert.equal(png.readUInt32BE(20),630);
    assert.deepEqual(await p.evaluate(() => chrome.storage.local.get(['kobo.brain','kobo.dealReviews'])),original);
    await click('Drafts');
    p.once('dialog',d=>d.accept());
    await click('Delete');
    await p.getByText('No drafts yet.').waitFor();
    assert.equal(await p.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('kobo.share.'))),false);
    assert.deepEqual(errors,[]);
    console.log('PASS branch selection, draft isolation, related notes, sources, mobile and PNG');
  } finally { await ctx.close(); }
}
run().catch(err => {console.error(err); process.exitCode = 1;});
