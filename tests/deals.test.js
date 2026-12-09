const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

async function run() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'kobo-deals-'));
  const extension = path.resolve(process.argv[2] || path.join(__dirname, '../extension'));
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true,
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const base = 'chrome-extension://' + new URL(sw.url()).host;
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    const btn = name => page.getByRole('button', { name, exact: true });
    const create = async name => {
      await btn('New deal').click();
      await page.getByLabel('Deal name').fill(name);
      await btn('Create deal').click();
      await page.waitForFunction(name => document.querySelector('#deals select')?.selectedOptions[0]?.text === name, name);
    };
    const manual = async (source, text) => {
      await btn('Add source').click();
      await page.getByLabel('Source name').fill(source);
      await page.getByLabel('Deal note or excerpt').fill(text);
      await btn('Save to deal').click();
      await page.getByText('Notes and sources (1)', { exact: true }).waitFor();
    };
    await page.goto(base + '/brain.html');
    await btn('Start a deal review').click();
    await create('Signal');
    await btn('Signal Screening').click();
    await btn('Add source').press('Enter');
    const dialog = page.getByRole('dialog');
    assert.ok(await dialog.evaluate(node => node.matches(':modal')));
    assert.ok(await page.getByLabel('Source name').evaluate(node => document.activeElement === node));
    assert.ok(await dialog.evaluate(node => {
      document.querySelector('#show-in-brain').focus();
      return node.contains(document.activeElement);
    }));
    await page.keyboard.press('Escape');
    assert.ok(await btn('Add source').evaluate(node => document.activeElement === node));
    await btn('Add source').click();
    await page.getByLabel('Source name').fill('Call with founder');
    await page.getByLabel('Deal note or excerpt').fill('We have 18 paying customers.');
    await btn('Save to deal').click();
    await page.locator('#wiki').getByRole('button', { name: /S1 Call with founder/ }).waitFor();
    await btn('Edit fields').click();
    await page.getByLabel('Product', { exact: true }).fill('Founder research');
    await btn('Save fields').click();
    await page.locator('#wiki').getByText('Founder research', { exact: true }).waitFor();
    assert.ok(await btn('Edit fields').evaluate(node => document.activeElement === node));
    await btn('Open deal review').click();
    await create('Signal Labs');
    await manual('Private Beta interview', 'Beta confidential annual revenue is 731.');
    const select = page.getByLabel('Selected deal');
    await select.selectOption({ label: 'Signal' });
    await page.reload();
    await page.getByText(/paying, how many are in pilots/).waitFor();

    const panel = await ctx.newPage();
    await panel.goto(base + '/sidepanel.html');
    await sw.evaluate(() => chrome.storage.local.set({ 'kobo.pending': { at: 1, pageScan: true, hidden: [],
      text: '18 pilots started in March.', url: 'https://example.org/pilots?period=q1#detail', pageTitle: 'March deck' } }));
    await panel.getByLabel('Save to', { exact: true }).selectOption({ label: 'Deal · Signal' });
    await panel.getByLabel('Title', { exact: true }).fill('March deck');
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await panel.getByText('Saved to Signal.', { exact: true }).waitFor();
    await panel.locator('.node.is-selected[data-kind=source]').waitFor();
    assert.equal(await panel.locator('.node.is-related[data-kind=deal]').count(), 1);
    await page.getByText('Notes and sources (2)', { exact: true }).waitFor();
    assert.equal(await sw.evaluate(async () => (await chrome.storage.local.get('kobo.brain'))['kobo.brain']), undefined);
    // Bring a legacy Brain into this profile after the deals already exist.
    await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const brain = { files: {}, company: 'Brain-only private company' };
      B.capture(brain, { type: 'note', title: 'Board', text: 'DO-NOT-EXPORT board salary' });
      B.capture(brain, { type: 'note', title: 'Research', text: 'An analyst reviewed the pilots.', links: ['notes/board.md'], url: 'https://example.org/analyst' });
      await B.save(brain);
    });
    // Use real directory and file handles. Only the operating system picker is substituted.
    await page.evaluate(() => {
      window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Signal', { create: true });
    });
    const readMirror = () => page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Signal');
      const file = await dir.getFileHandle('kobo-deal.json');
      return JSON.parse(await (await file.getFile()).text()).brief;
    });
    await btn('Choose deal folder').click();
    await btn('Disconnect folder').waitFor();
    await btn('First call').click();
    await btn('Move to First call').click();
    await page.getByRole('heading', { name: 'Current stage · First call' }).waitFor();
    await btn('Edit fields').click();
    await page.getByLabel('Traction', { exact: true }).fill('18 paying accounts');
    await page.getByLabel('Traction source', { exact: true }).selectOption({ label: '[S1] Call with founder' });
    await btn('Save fields').click();
    await page.getByText('18 paying accounts [S1]', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Signal First call', exact: true }).click();
    const wiki = page.locator('#wiki');
    await wiki.getByText('18 paying accounts', { exact: false }).waitFor();
    await btn('Show in brain').click();
    assert.equal(await page.locator('.node.is-related[data-kind=source]').count(), 2);
    assert.equal(await page.locator('.node[data-kind=source]').count(), 3);
    await page.getByRole('button', { name: 'Open Call with founder · Source S1 for Signal', exact: true }).press('Enter');
    await wiki.getByRole('heading', { name: 'Saved evidence' }).waitFor();
    await wiki.getByText('18 paying accounts', { exact: true }).waitFor();
    await page.reload();
    await wiki.getByRole('heading', { name: 'Call with founder' }).waitFor();
    await btn('‹ Signal').click();
    await wiki.getByRole('button', { name: /S2 March deck/ }).click();
    assert.equal(await wiki.getByRole('link', { name: 'Open original source' }).getAttribute('href'), 'https://example.org/pilots?period=q1#detail');
    await btn('‹ Signal').click();
    await wiki.getByRole('button', { name: 'S1', exact: true }).click();
    await wiki.getByRole('heading', { name: 'Cited in stage data' }).waitFor();
    await btn('‹ Signal').click();
    await btn('Open deal review').click();
    await page.reload();
    await btn('Disconnect folder').waitFor();
    await page.waitForFunction(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Signal');
      const file = await dir.getFileHandle('kobo-deal.json');
      return (await (await file.getFile()).text()).includes('Traction: 18 paying accounts [S1]');
    });
    assert.ok(!(await readMirror()).includes('Beta confidential'));
    await btn('Copy from brain').click();
    await page.getByLabel('Brain page').selectOption('notes/research.md');
    assert.match(await page.getByLabel('Deal note or excerpt').inputValue(), /analyst reviewed/);
    await page.getByLabel('Question for the next call (optional)').fill('Which of the pilots renewed?');
    await btn('Save to deal').click();
    await page.getByText('Notes and sources (3)', { exact: true }).waitFor();
    await btn('Export for Claude or ChatGPT').click();
    const preview = await page.locator('.deal-preview').textContent();
    const pending = page.waitForEvent('download');
    await btn('Download brief (.txt)').click();
    const downloaded = await pending;
    assert.equal(downloaded.suggestedFilename(), 'signal-next-call.txt');
    assert.equal(await fs.readFile(await downloaded.path(), 'utf8'), preview);
    for (const included of ['[S1] Call with founder', '18 paying customers', '[S2] March deck', 'period=q1#detail', 'Which of the pilots renewed? [S3]', 'https://example.org/analyst']) assert.ok(preview.includes(included), included);
    for (const excluded of ['Signal Labs', 'Beta confidential', 'Board', 'DO-NOT-EXPORT', 'notes/board', 'Brain-only']) assert.ok(!preview.includes(excluded), excluded);
    await btn('Close').click();
    await page.waitForFunction(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Signal');
      return (await (await (await dir.getFileHandle('kobo-deal.json')).getFile()).text()).includes('Which of the pilots renewed?');
    });
    const mirrored = await readMirror();
    assert.equal(mirrored, preview);
    if (process.env.KOBO_TEST_DEAL_FILE) {
      const json = await page.evaluate(async () => {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Signal');
        return (await (await (await dir.getFileHandle('kobo-deal.json')).getFile()).text());
      });
      await fs.writeFile(process.env.KOBO_TEST_DEAL_FILE, json);
    }
    await select.selectOption({ label: 'Signal Labs' });
    assert.ok(await btn('Choose deal folder').isDisabled());
    await btn('Export for Claude or ChatGPT').click();
    const other = await page.locator('.deal-preview').textContent();
    assert.ok(other.includes('Beta confidential') && !other.includes('18 paying') && !other.includes('period=q1'));
    await btn('Close').click();
    await page.getByText('[S1] Private Beta interview', { exact: false }).click();
    await btn('Edit note').click();
    await page.getByLabel('Deal note or excerpt').fill('Revised figure after the call.');
    await btn('Save to deal').click();
    await page.getByText('[S1] Private Beta interview', { exact: false }).click();
    await page.getByText('Revised figure after the call.', { exact: true }).waitFor();
    await btn('Remove note').click(); await btn('Remove').click();
    await page.getByText('Notes and sources (0)', { exact: true }).waitFor();
    assert.equal(await btn('Export for Claude or ChatGPT').count(), 0);
    assert.equal(await page.locator('.node[data-kind=source]').count(), 3);
    await btn('Remove deal').click(); await btn('Remove').click();
    await page.getByText('Notes and sources (3)', { exact: true }).waitFor();
    await btn('Disconnect folder').click();
    await btn('Choose deal folder').waitFor();
    await btn('Diligence').click();
    await btn('Move to Diligence').click();
    await page.getByRole('heading', { name: 'Current stage · Diligence' }).waitFor();
    assert.equal(await readMirror(), mirrored);
    await btn('First call').click();
    await page.getByText('18 paying accounts [S1]', { exact: true }).waitFor();
    // An existing file belonging to a different deal must survive a mistaken folder choice.
    await create('Another company');
    await page.evaluate(() => {
      window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Signal');
    });
    await btn('Choose deal folder').click();
    await page.getByText('Choose a separate folder for this deal.').waitFor();
    assert.equal(await readMirror(), mirrored);
    assert.deepEqual(errors, []);
    console.log('PASS deal capture, stages, Brain reflection, scoped export, live folder updates, disconnect and collision protection');
  } finally { await ctx.close(); await fs.rm(profile, { recursive: true, force: true }); }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
