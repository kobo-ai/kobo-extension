const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function run() {
  const ext = path.resolve(process.argv[2] || 'extension');
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, reducedMotion: 'reduce', viewport: { width: 400, height: 800 },
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  const errors = [];
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const page = await ctx.newPage();
    page.on('pageerror', err => errors.push(err.message));
    page.setDefaultTimeout(7500);
    await page.goto(new URL('/sidepanel.html?shortcut', sw.url()).href);
    const key = await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const D = await import('./lib/deals.js');
      const deal = await D.createDeal('Acorn');
      await D.saveDealNote(deal, { title: 'Pitch deck', text: 'Example' });
      const brain = B.createProfile({ company: 'North', name: 'Jules Lee', people: 'Casey Park', tools: ['Slack'] });
      B.capture(brain, { title: 'Jules Lee | LinkedIn', text: 'Previous copy', type: 'note', links: ['people/jules-lee.md'] });
      await B.save(brain);
      localStorage.setItem('kobo.layout','locked');
      return 'kobo.capture.' + (await chrome.tabs.getCurrent()).id;
    });
    let at = 0;
    const stage = async (pageTitle, text, kind = 'page') => {
      await page.evaluate(({ key, item }) => chrome.storage.session.set({ [key]: item }),
        { key, item: { at: ++at, pageScan:true, hidden:[], text, pageTitle, kind, url: 'https://www.linkedin.com/in/example' } });
      await page.locator('#capture:visible').waitFor();
    };
    const dialog = page.getByRole('dialog');
    const under = page.locator('#destination');
    const save = async () => {
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.locator('#saved:visible').waitFor();
    };
    const select = async name => {
      await under.click();
      await dialog.getByLabel('Find dots').fill(name);
      await dialog.getByLabel('Find dots').press('Enter');
      await dialog.waitFor({state:'hidden'});
    };
    await stage('Jules Lee | LinkedIn', 'Start Netzwerk Jobs Jules Lee Building resources');
    assert.equal(await under.innerText(), 'Jules Lee');
    assert.equal(await page.locator('.chip').count(),0);
    await page.screenshot({path:'/tmp/kobo-save-parent.png'});
    await page.click('#c-add');
    await dialog.getByRole('checkbox',{name:'Slack'}).check();
    await dialog.getByLabel('Find dots').fill('Acorn');
    await dialog.getByRole('checkbox',{name:'Acorn',exact:true}).check();
    await dialog.getByRole('checkbox',{name:/Pitch deck/}).check();
    await dialog.locator('.primary').click();
    assert.equal(await page.locator('.chip').count(),3);
    await save();
    const [map] = await Promise.all([ctx.waitForEvent('page'), page.click('#saved-brain')]);
    map.setDefaultTimeout(7000);
    await map.setViewportSize({width:1280,height:840});
    await map.locator('.node.is-selected[data-depth="3"]').waitFor();
    assert.equal(await map.locator('.branch-parent').innerText(),'↑ Jules Lee');
    assert.equal(await map.locator('.point-row').count(),3);
    const files = await map.evaluate(async () => (await (await import('./lib/brain.js')).load()).files);
    assert.match(files['notes/jules-lee-linkedin.md'].text,/Previous copy/);
    const note = files['notes/jules-lee-linkedin-2.md'].text;
    assert.ok(note.includes('[[people/jules-lee]]') && note.includes('[[tools/slack]]') && !note.includes('@deals'));
    await map.reload();
    await map.locator('.node.is-selected[data-depth="3"]').waitFor();
    await map.screenshot({path:'/tmp/kobo-save-map.png'});
    await map.close();
    await stage('(3) Jules Lee | LinkedIn','Profile');
    assert.equal(await under.innerText(),'Jules Lee');
    await select('Casey');
    await page.fill('#c-title','Profile reference');
    assert.equal(await under.innerText(),'Casey Park');
    await save();
    await stage('Home | LinkedIn','Sales navigation Jules Lee');
    assert.equal(await under.innerText(),'Brain');
    await under.click();
    await dialog.getByLabel('Find dots').fill('Jules');
    await page.screenshot({path:'/tmp/kobo-save-picker.png'});
    await dialog.getByRole('button',{name:'Cancel'}).click();
    await page.click('#discard');
    await stage('Post','Jules Lee and Casey Park wrote this.', 'selection');
    assert.equal(await under.innerText(),'Brain');
    await page.click('#discard');
    await stage('Post','Jules Lee wrote this.', 'selection');
    assert.equal(await under.innerText(),'Jules Lee');
    await select('Top level');
    await page.fill('#capture-topic','AI');
    await save();
    await stage('New article','A new reference.');
    await page.click('#c-add');
    await dialog.getByRole('checkbox',{name:'Tools',exact:true}).check();
    await dialog.locator('.primary').click();
    await save();
    const parents = await page.evaluate(async () => {
      const { dotMap } = await import('./lib/dot-links.js');
      const B = await import('./lib/brain.js');
      return [...dotMap(await B.load(), {pages:new Map(),edges:[]}).parents];
    });
    assert.equal(new Map(parents).get('notes/profile-reference.md'),'people/casey-park.md');
    assert.equal(new Map(parents).has('notes/jules-lee-wrote-this.md'),false);
    assert.equal(new Map(parents).has('notes/new-article.md'),false);
    await stage('Casey Park | LinkedIn','Example profile');
    await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const p = 'people/casey-park.md';
      await B.changeBrain(b => B.deletePages(b,new Map([[p,b.files[p]]])));
    });
    await page.getByText('Choose a new dot').waitFor();
    await page.click('#capture [type=submit]');
    await page.locator('#error:visible').waitFor();
    assert.ok(await page.evaluate(async key => !!(await chrome.storage.session.get(key))[key],key));
    assert.deepEqual(errors,[]);
    console.log('PASS profile matching, duplicate titles, separate links, override, ambiguous names, deleted parent, locked map and reload');
  } finally { await ctx.close(); }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
