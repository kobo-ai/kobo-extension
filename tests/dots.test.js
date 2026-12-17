const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function run() {
  const ext = path.resolve(process.argv[2] || 'extension');
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, reducedMotion: 'reduce', viewport: { width: 1280, height: 800 },
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  const errors = [];
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const page = await ctx.newPage();
    page.on('pageerror', err => errors.push(err.message));
    page.setDefaultTimeout(10000);
    const button = name => page.getByRole('button', { name, exact: true });
    const check = name => page.getByRole('checkbox', { name, exact: true }).check();
    await page.goto(new URL('/brain.html', sw.url()).href);
    const { dealId, noteId, prompts, brief } = await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const D = await import('./lib/deals.js');
      const brain = B.createProfile({ company: 'North', people: 'Sam, Alex', departments: ['Marketing','Sales'], tools: ['Slack'] });
      B.linkTopic(brain, 'Launch', ['tools/slack.md']);
      await B.save(brain);
      const dealId = await D.createDeal('Acorn');
      await D.saveDealNote(dealId, { title: 'The new homepage', text: 'Introducing our tools.' });
      const [deal] = await D.loadDeals();
      return { dealId, noteId: deal.notes[0].id, prompts: D.callQuestions(deal.notes), brief: D.callBrief(deal) };
    });
    assert.equal(prompts.length, 1);
    assert.doesNotMatch(brief, /what has changed since/i);
    await page.selectOption('#layout','locked');
    await button('Open company.md').click();
    for (const [i, title] of ['Website','Pricing','Enterprise'].entries()) {
      await button('+ Add child').click();
      await page.fill('#n-title', title);
      await button('Scan and save').click();
      await page.locator('.inspector h2').getByText(title, { exact: true }).waitFor();
      assert.equal(await page.locator('#graph .node.is-selected').getAttribute('data-depth'), String(i+2));
    }
    await button('Link existing').click();
    await check('Sam');
    await check('Acorn');
    await check('Launch');
    await check('S1 · The new homepage');
    await page.getByLabel('Find dots').fill('sales');
    await check('Sales');
    await button('Link 5 dots').click();
    await page.locator('#sheet').waitFor({ state: 'hidden' });
    await page.reload();
    await page.locator('.inspector h2').getByText('Enterprise').waitFor();
    assert.equal(await page.locator('.node.is-related').count(), 6);
    await page.screenshot({path:'/tmp/kobo-dots-preview.png'});
    await page.locator('.point-row').filter({ hasText: 'S1 · The new homepage' }).click();
    await page.locator('.inspector h2').getByText('S1 · The new homepage').waitFor();
    await button('Link existing').click();
    await check('Marketing');
    await button('Link 1 dot').click();
    await page.locator('.point-row').filter({ hasText: 'Enterprise' }).click();
    await button('Link existing').click();
    await check('Move selected dots under Enterprise');
    assert.equal(await page.getByRole('checkbox', { name: 'North', exact: true }).count(),0);
    await check('Sales');
    await check('Sam');
    for (const width of [1280,768,375]) {
      await page.setViewportSize({width,height:800});
      const box = await button('Move 2 dots').boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width && box.y + box.height <= 800);
      if (width === 375) await page.screenshot({path:'/tmp/kobo-dot-picker.png'});
    }
    await button('Move 2 dots').click();
    await page.locator('#sheet').waitFor({ state: 'hidden' });
    await page.setViewportSize({width:1280,height:800});
    await page.locator('.node[data-depth="5"]').first().waitFor();
    await page.click('#settings');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
    const zip = await require('node:fs/promises').readFile(await download.path());
    const checks = await page.evaluate(async ({ bytes, dealId, noteId }) => {
      const B = await import('./lib/brain.js');
      const D = await import('./lib/deals.js');
      const { dotMap, connectDots } = await import('./lib/dot-links.js');
      const { dealIndex, sourcePath } = await import('./lib/deal-wiki.js');
      const { readBackup } = await import('./lib/backup.js');
      const { lockedLayout } = await import('./lib/locked-layout.js');
      const { brain, deals } = await readBackup(new Uint8Array(bytes).buffer);
      const index = dealIndex(deals);
      const source = sourcePath(dealId, noteId);
      const map = dotMap(brain,index);
      const cycle = (() => {
        try { connectDots(brain,index,'notes/enterprise.md',['company.md'],true); return false; }
        catch (err) { return err.message.includes('own child'); }
      })();
      const last = 'people/sam.md';
      const depth = 140;
      let path = last;
      for (let i=0; i<depth; i++) {
        const child = B.capture(brain, { title:'Level '+i, text:'Branch', links:[path] });
        brain.branches.push([child,path]);
        path = child;
      }
      const deep = dotMap(brain,index);
      const layout = lockedLayout(new Map([...deep.paths].map(p=>[p,{}])), deep.parents, 900, 600);
      await D.removeNote(dealId,noteId);
      const live = await B.load();
      const detached = !live.connections.flat().includes(source);
      B.deletePages(live, new Map([['notes/pricing.md',live.files['notes/pricing.md']]]));
      return [map.parents.get(last), map.connections.some(pair => pair.includes(source)), cycle,
        layout.slots.get(path).depth, detached, !!live.files['notes/enterprise.md'], !live.branches.flat().includes('notes/pricing.md')];
    }, { bytes: [...zip], dealId, noteId });
    assert.deepEqual(checks, ['notes/enterprise.md', true, true, 145, true, true, true]);
    assert.deepEqual(errors, []);
    console.log('PASS nested branches, multi-link across dot types, moving children, cycle guard, 145 levels, ZIP restore, deletion and call brief');
  } finally { await ctx.close(); }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
