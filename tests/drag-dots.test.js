const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function run() {
  const ext = path.resolve(process.argv[2] || 'extension');
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 },
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  const errors = [];
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const page = await ctx.newPage();
    page.on('pageerror', err => errors.push(err.message));
    page.setDefaultTimeout(5000);
    await page.goto(new URL('/brain.html', sw.url()).href);
    await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const brain = B.createProfile({ company: 'North', people: 'Sam, Alex', tools: ['Slack'] });
      const website = B.capture(brain, { title:'Website', text:'Example website', type:'note', links:['tools/slack.md'] });
      const pricing = B.capture(brain, { title:'Pricing', text:'Pricing details', type:'note', links:[website] });
      brain.branches = [[pricing, website]];
      await B.save(brain);
      localStorage.setItem('kobo.layout','locked');
    });
    await page.reload();
    const dot = name => page.locator('#graph .node[data-path="' + name + '"]');
    const web = 'notes/website.md', pricing = 'notes/pricing.md', sam = 'people/sam.md', company = 'company.md';
    const center = async loc => {
      const box = await loc.boundingBox();
      return [box.x + box.width/2, box.y + box.height/2];
    };
    const drag = async (from, to, end = true) => {
      // A layout change renders new positions on the following animation frame.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const start = await center(dot(from).locator('.dot'));
      await page.mouse.move(...start);
      await page.mouse.down();
      const finish = await center(to === 'hub' ? page.locator('#graph .hub-disc') : dot(to).locator('.dot'));
      await page.mouse.move(...finish, {steps: 10});
      if (end) {
        assert.equal(await page.locator('.drop-target').count(),1,'Expected a valid target for ' + from + ' → ' + to);
        await page.mouse.up();
      }
    };
    const parents = () => page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const { dotMap } = await import('./lib/dot-links.js');
      return Object.fromEntries(dotMap(await B.load(), {edges: [], pages: new Map()}).parents);
    });
    const depth = (name,d) => page.locator('#graph .node[data-path="' + name + '"][data-depth="' + d + '"]').waitFor();
    await depth(pricing,2);
    await drag(web,sam,false);
    assert.equal(await page.locator('.drop-hint').textContent(),'Move under Sam');
    await page.screenshot({path:'/tmp/kobo-drag-preview.png'});
    await page.mouse.up();
    await depth(pricing,4);
    assert.equal(await page.locator('.branch-parent').innerText(),'↑ Sam');
    assert.equal(await page.locator('.point-row').filter({hasText:'Slack'}).count(),1);
    await page.reload();
    await depth(pricing,4);
    await drag(sam,pricing,false);
    await page.locator('.drop-blocked').waitFor();
    await page.mouse.up();
    assert.equal((await parents())[sam],'people.md');
    await drag(web,company,false);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.equal((await parents())[web],sam);
    await drag(web,company);
    await depth(pricing,3);
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    await depth(pricing,4);
    assert.equal((await parents())[web],sam);
    await drag(web,'hub');
    await depth(pricing,2);
    assert.equal((await parents())[web],undefined);
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    await depth(pricing,4);
    await page.selectOption('#layout','organic');
    await page.locator('#graph .graph:not(.is-locked)').waitFor();
    await drag(web,company);
    await page.locator('.branch-parent').filter({hasText:'↑ North'}).waitFor();
    assert.equal((await parents())[web],company);
    await page.selectOption('#layout','locked');
    await depth(pricing,3);
    await dot(sam).locator('.dot').click();
    assert.equal(await page.locator('.inspector h2').innerText(),'Sam');
    // A cross-link should stay visible without pinning the dot to its old topic.
    await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      await B.changeBrain(brain => B.linkTopic(brain, 'Sites', ['notes/website.md']));
    });
    await dot('topics/sites.md').waitFor();
    await page.selectOption('#layout','organic');
    assert.equal(await dot(web).getAttribute('data-member'),null);
    await page.selectOption('#layout','locked');
    await drag(web,'topics/sites.md');
    await page.locator('.branch-parent').filter({hasText:'↑ Sites'}).waitFor();
    await page.selectOption('#layout','organic');
    assert.equal(await dot(web).getAttribute('data-member'),web);
    assert.ok(await page.locator('#link-topic').isHidden());
    await page.evaluate(() => { location.hash = 'brain?link=topics%2Fsites.md'; });
    await page.locator('#topic-bar').waitFor();
    await dot(sam).locator('.dot').click();
    assert.equal(await dot(sam).getAttribute('aria-pressed'),'true');
    assert.deepEqual(errors,[]);
    console.log('PASS drag whole branch, links, reload, cycle protection, Escape, Undo, Brain hub, Organic and Locked');
  } finally { await ctx.close(); }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
