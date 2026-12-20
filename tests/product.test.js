const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');

async function run() {
  const ext = path.resolve(process.argv[2] || 'extension');
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 },
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  const errors = [];
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const page = await ctx.newPage();
    page.on('pageerror', err => errors.push(err.message));
    page.setDefaultTimeout(9000);
    const button = name => page.getByRole('button', { name, exact: true });
    const data = () => page.evaluate(() => chrome.storage.local.get(null));
    await page.goto(new URL('/brain.html', sw.url()).href);
    assert.equal(await page.locator('#welcome button:visible').count(), 2);
    assert.equal(await page.locator('#see-demo, #demo, #welcome-drive, #start-deal, #k-what').count(), 0);
    assert.ok(await page.locator('#preview .node').count() > 5);
    await page.click('#start-own');
    await page.fill('#k-name', 'Kai');
    await page.fill('#k-company', 'Atlas');
    await page.fill('#k-website', 'javascript:alert(1)');
    await page.click('#kick-next');
    assert.ok(await page.locator('#k-website').isVisible());
    await page.fill('#k-website', 'atlas.example/about');
    await page.click('#kick-next');
    await page.check('[name=tools][value=Slack]');
    await page.fill('#other-ai', 'Local model');
    await page.fill('#other-tools','Calendar, Linear');
    await page.check('[name=storage][value=Dropbox]');
    await page.fill('#other-storage','NAS');
    await page.click('#kick-back');
    await page.click('#kick-next');
    assert.ok(await page.isChecked('[name=tools][value=Slack]'));
    await page.click('#kick-next');
    await page.check('[name=departments][value=Engineering]');
    await page.fill('#other-departments', 'Support');
    assert.equal((await data())['kobo.brain'], undefined);
    await page.click('#kick-next');
    await page.getByText('Your Brain is ready.').waitFor();
    await page.click('#open-brain');
    const before = (await data())['kobo.brain'];
    for (const key of ['ai/local-model','departments/support','tools/linear','tools/calendar','storage/dropbox','storage/nas'])
      assert.ok(before.files[key + '.md'], key);
    assert.match(before.files['company/website.md'].text, /https:\/\/atlas.example\/about/);
    assert.equal(before.files['people/alex.md'], undefined);
    assert.equal(await page.locator('#tools-brain button:visible').count(), 1);
    await page.click('#settings');
    await page.click('#preview-setup');
    await page.fill('#k-name','Preview');
    for (let i=0;i<3;i++) await page.click('#kick-next');
    await page.click('#open-brain');
    assert.deepEqual((await data())['kobo.brain'], before);
    await page.locator('#graph .node[aria-label="Open people.md"]').click();
    await button('+ Add dot').click();
    await page.fill('#n-title', 'River');
    await button('Save').click();
    await page.locator('.inspector h2').getByText('River').waitFor();
    assert.match((await data())['kobo.brain'].files['people/river.md'].text, /\[\[people\]\]/);
    await button('Link dots').click();
    await page.getByRole('checkbox', { name: 'Engineering', exact: true }).check();
    await page.getByLabel('Find dots').fill('Slack');
    await page.getByRole('checkbox', { name: 'Slack', exact: true }).check();
    await button('Link 2 dots').click();
    await page.locator('#files .point-row').filter({ hasText: 'Slack' }).waitFor();
    await page.locator('#files .point-row').filter({ hasText: 'Engineering' }).click();
    await button('Open in Wiki').click();
    await button('Edit').click();
    await page.locator('textarea.raw').fill('# Engineering\n\nPlatform team\n[[departments]]');
    await button('Save').click();
    await page.locator('#wiki .doc').getByText(/Platform team/).waitFor();
    await page.click('#show-in-brain');
    assert.doesNotMatch(await page.innerText('.inspector'), /Platform team/);
    await page.reload();
    await page.locator('.inspector h2').getByText('Engineering').waitFor();
    assert.equal(await page.inputValue('#layout'), 'organic');
    assert.ok(await page.locator('#graph').isVisible());
    await page.click('#settings');
    await page.click('#share-pages');
    const choice = page.locator('#sheet').getByLabel('Engineering', { exact: true });
    assert.ok(await button('Download text').isDisabled());
    await choice.check();
    const [download] = await Promise.all([page.waitForEvent('download'), button('Download text').click()]);
    assert.equal(await fs.readFile(await download.path(), 'utf8'), (await data())['kobo.brain'].files['departments/engineering.md'].text);
    console.log('PASS onboarding, teammate, link, edit, persistent map and selected-page export');
    await page.click('#open-import');
    await page.evaluate(() => { window.showDirectoryPicker = async () => { throw new DOMException('Denied', 'NotAllowedError'); }; });
    await page.click('#scan-folder');
    await page.getByText('Choose a smaller folder').waitFor();
    await button('Cancel').click();
    const results = await page.evaluate(async () => {
      const F = await import('./lib/folder.js');
      const list = await F.walk({ async *entries() {
        for (const name of ['desktop.ini', 'Thumbs.db', '.DS_Store', '~$draft.docx']) yield [name, {}];
        yield ['private', { kind: 'directory', async *entries() { throw new Error('inaccessible'); } }];
        yield ['other.pdf', { kind: 'file' }];
        yield ['valid.txt', { kind: 'file', getFile: async () => new File(['A readable note'], 'valid.txt') }];
      } });
      return (await F.scanFolder(list)).items.map(item => item.status);
    });
    assert.deepEqual(results, ['inaccessible folder', 'listed', 'clean']);
    await page.evaluate(() => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['From a Mac app.'], 'Capture.txt', { type: 'text/plain' }));
      document.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }));
    });
    await button('Add 1 file to the brain').click();
    await page.locator('#notice button').click();
    await button('Open in Wiki').click();
    await page.locator('#wiki').getByText(/From a Mac app/).waitFor();
    assert.ok((await data())['kobo.brain'].files['documents/capture.md'].scan);
    console.log('PASS denied folder fallback, mixed files, Mac text drop with scan and explicit import');
    await page.getByRole('tab', { name: 'Deals' }).click();
    await button('New deal').click();
    await page.getByLabel('Deal name').fill('Cirrus');
    await button('Create deal').click();
    await button('Add source').click();
    await page.getByLabel('Source name').fill('Founder call');
    await page.getByLabel('Note or excerpt').fill([
      'Product: Monitoring for factories', 'We are raising €2m. We have 12 paying customers.',
      'We report €240k ARR. Our runway is 14 months.', 'Open risks: One customer represents 30% of sales.',
      'Conditions: Review outstanding IP assignments.',
    ].join('\n'));
    await button('Save to deal').click();
    const stages = [['screening', 'Round size', '€2m'], ['first-call', 'Traction', '12 paying customers'],
      ['diligence', 'Revenue', '€240k ARR'], ['partner-review', 'Open risks', 'One customer represents 30% of sales.'],
      ['committee', 'Conditions', 'Review outstanding IP assignments.']];
    const prompts = new Set();
    for (const [id, field, value] of stages) {
      await page.getByLabel('Stage', { exact: true }).selectOption(id);
      const accept = button('Use ' + field + ' from S1');
      await accept.waitFor();
      prompts.add(await page.locator('.deal-questions li').first().textContent());
      await accept.click();
      await page.locator('.deal-points dd:visible').filter({ hasText: value + ' [S1]' }).waitFor();
    }
    assert.equal(prompts.size, 5);
    await page.reload();
    await page.locator('#deals h1').getByText('Cirrus').waitFor();
    const [deal] = (await data())['kobo.dealReviews'];
    for (const [id, field, value] of stages) assert.deepEqual(deal.points[id][field], { value, source: deal.notes[0].id });
    const checks = await page.evaluate(async deal => {
      const D = await import('./lib/deals.js');
      const { suggestionsFor } = await import('./lib/deal-insights.js');
      const result = suggestionsFor({ notes: [
        { text: 'They expect €99m ARR. No paying customers. Runway was 42 months.' },
        { text: 'We have €13k MRR.' }, { text: 'We have €11k MRR.' },
      ] }, D.stages);
      const stale = deal.notes[0];
      const saved = await D.saveStageFields(deal.id, D.stages[0], { 'Round size': { value: '€100m', source: stale.id } }, stale).then(() => true, () => false);
      await D.saveDealNote(deal.id, { ...stale, text: 'Updated source' });
      const edited = await D.saveStageFields(deal.id, D.stages[2], { Runway: { value: '14 months', source: stale.id } }, stale).then(() => true, () => false);
      return [result.get('Revenue').map(i => i.value), result.size, saved, edited, D.callBrief(deal)];
    }, deal);
    assert.deepEqual(checks.slice(0, 4), [['€13k MRR', '€11k MRR'], 1, false, false]);
    for (const [, field, value] of stages) assert.ok(checks[4].includes(field + ': ' + value + ' [S1]'));
    assert.deepEqual(errors, []);
    console.log('PASS five distinct stages, source review, citations, conflicting numbers, stale suggestions and carry-forward');
  } finally { await ctx.close(); }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
