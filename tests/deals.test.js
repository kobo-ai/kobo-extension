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
    const dealsTab = page.getByRole('tab', { name: 'Deals' });
    const pipeline = page.getByRole('heading', { name: 'Deal pipeline' });
    const stage = page.getByLabel('Stage', { exact: true });
    const lane = name => page.locator('.pipeline-board').getByRole('region', { name, exact: true });
    const create = async name => {
      await btn('New deal').click();
      await page.getByLabel('Deal name').fill(name);
      await btn('Create deal').click();
      await page.locator('#deals').getByRole('heading', { name, exact: true }).waitFor();
    };
    const manual = async (source, text) => {
      await btn('Add source').click();
      await page.getByLabel('Source name').fill(source);
      await page.getByLabel('Note or excerpt').fill(text);
      await btn('Save to deal').click();
      await page.getByText('Sources (1)', { exact: true }).waitFor();
    };
    await page.goto(base + '/brain.html');
    await btn('Review a deal').click();
    await pipeline.waitFor();
    assert.equal(await page.locator('.pipeline-lane').count(), 5);
    await create('Signal');
    await btn('Signal Screening').click();
    await btn('Add source').press('Enter');
    const dialog = page.getByRole('dialog');
    assert.ok(await dialog.evaluate(node => node.matches(':modal')));
    assert.ok(await page.getByLabel('Source name').evaluate(node => document.activeElement === node));
    assert.ok(await dialog.evaluate(node => {
      document.querySelector('[data-view=brain]').focus();
      return node.contains(document.activeElement);
    }));
    await page.keyboard.press('Escape');
    assert.ok(await btn('Add source').evaluate(node => document.activeElement === node));
    await btn('Add source').click();
    await page.getByLabel('Source name').fill('Call with founder');
    await page.getByLabel('Note or excerpt').fill('We have 18 paying customers.');
    const website = page.getByLabel('Source URL (optional)');
    await website.fill('ftp://example.com');
    await btn('Save to deal').click();
    await dialog.getByText('Enter a website address, such as example.com.').waitFor();
    await website.fill('kobonow.com');
    await btn('Save to deal').click();
    await page.locator('#deals').getByRole('button', { name: /S1 Call with founder/ }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Open original source for Call with founder' }).getAttribute('href'), 'https://kobonow.com/');
    await btn('Edit fields').click();
    await dialog.getByLabel('Product', { exact: true }).fill('Founder research');
    await btn('Save fields').click();
    await page.locator('#deals').getByText('Founder research', { exact: true }).waitFor();
    assert.ok(await btn('Edit fields').evaluate(node => document.activeElement === node));
    await btn('← Pipeline').click();
    await create('Signal Labs');
    await manual('Private Beta interview', 'Beta confidential annual revenue is 731.');
    await btn('← Pipeline').click();
    assert.equal(await lane('Screening').getByRole('button').count(), 2);
    const signalCard = name => lane(name).getByRole('button', { name: 'Signal 1 source', exact: true });
    await signalCard('Screening').dragTo(lane('First call'));
    await signalCard('First call').waitFor();
    assert.equal(await lane('Screening').locator('.count').textContent(), '1');
    assert.equal(await lane('First call').locator('.count').textContent(), '1');
    await page.reload();
    await signalCard('First call').click();
    assert.equal(await stage.inputValue(), 'first-call');
    await btn('← Pipeline').click();
    await signalCard('First call').dragTo(lane('Screening').getByRole('button', { name: 'Signal Labs 1 source' }));
    await signalCard('Screening').waitFor();
    assert.equal(await lane('First call').locator('.count').textContent(), '0');
    assert.equal(await page.locator('.drop-target, .dragging').count(), 0);
    await lane('Screening').getByRole('button', { name: 'Signal 1 source', exact: true }).click();
    const signalURL = page.url();
    await page.goBack();
    await pipeline.waitFor();
    await page.goForward();
    assert.equal(page.url(), signalURL);
    await page.reload();
    await page.getByText(/paying, how many are in pilots/).waitFor();

    const panel = await ctx.newPage();
    await panel.goto(base + '/sidepanel.html');
    await sw.evaluate(() => chrome.storage.local.set({ 'kobo.pending': { at: 1, pageScan: true, hidden: [],
      text: '18 pilots started in March.', url: 'https://example.org/pilots?period=q1#detail', pageTitle: 'March deck' } }));
    await panel.click('#destination');
    await panel.getByLabel('Find dots').fill('Signal');
    await panel.getByRole('button', { name: 'Signal Deal · Save as source', exact: true }).click();
    await panel.getByLabel('Title', { exact: true }).fill('March deck');
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await panel.getByText('Saved to Signal.', { exact: true }).waitFor();
    await panel.locator('.node.is-selected[data-kind=source]').waitFor();
    assert.equal(await panel.locator('.node.is-related[data-kind=deal]').count(), 1);
    await page.getByText('Sources (2)', { exact: true }).waitFor();
    for (const [label, heading] of [['Open source', 'March deck'], ['Open deal', 'Signal']]) {
      const opened = ctx.waitForEvent('page');
      await panel.getByRole('button', { name: label, exact: true }).click();
      const tab = await opened;
      await tab.getByRole('heading', { name: heading, exact: true }).waitFor();
      await tab.close();
    }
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
    // An upgrade must keep writing to a previously connected deal until the user switches.
    const bindLegacy = async () => page.evaluate(async () => {
      const { binding, refreshFolder } = await import('./lib/deal-folder.js');
      const id = new URLSearchParams(location.hash.split('?')[1]).get('id');
      const folder = await window.showDirectoryPicker();
      await binding('readwrite', store => store.put({ id, folder }, 'active'));
      await refreshFolder();
    });
    await bindLegacy();
    await stage.selectOption('first-call');
    await page.getByRole('heading', { name: 'First call fields' }).waitFor();
    await btn('← Pipeline').click();
    await page.reload();
    assert.equal(await lane('Screening').getByRole('button').count(), 1);
    await lane('First call').getByRole('button', { name: 'Signal 2 sources' }).click();
    assert.equal(await stage.inputValue(), 'first-call');
    assert.equal(await page.getByRole('link', { name: 'Open original source for March deck' }).getAttribute('href'), 'https://example.org/pilots?period=q1#detail');
    await page.locator('#deals').getByRole('button', { name: /S2 March deck/ }).click();
    await page.reload();
    await page.locator('#deals').getByRole('navigation').getByRole('button', { name: 'Signal' }).click();
    await page.locator('#deals').getByRole('heading', { name: 'Signal', exact: true }).waitFor();
    await btn('Edit fields').click();
    await page.getByLabel('Traction', { exact: true }).fill('18 paying accounts');
    await page.getByLabel('Traction source', { exact: true }).selectOption({ label: '[S1] Call with founder' });
    await btn('Save fields').click();
    await page.getByText('18 paying accounts [S1]', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Signal First call', exact: true }).click();
    const dossier = page.locator('#deals');
    await dossier.getByText('18 paying accounts', { exact: false }).waitFor();
    await dossier.getByRole('button', { name: 'Show in Brain', exact: true }).click();
    assert.equal(await page.locator('.node.is-related[data-kind=source]').count(), 2);
    assert.equal(await page.locator('.node[data-kind=source]').count(), 3);
    await page.getByRole('button', { name: 'Open Call with founder · Source S1 for Signal', exact: true }).press('Enter');
    await page.locator('.inspector').getByRole('button', { name: 'Open source' }).click();
    await dossier.getByRole('heading', { name: 'Saved evidence' }).waitFor();
    await dossier.getByText('18 paying accounts', { exact: true }).waitFor();
    await page.reload();
    await dossier.getByRole('heading', { name: 'Call with founder' }).waitFor();
    await dossier.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'Signal', exact: true }).click();
    await dossier.getByRole('button', { name: /S2 March deck/ }).click();
    assert.equal(await dossier.getByRole('link', { name: 'Open original source' }).getAttribute('href'), 'https://example.org/pilots?period=q1#detail');
    const sourceURL = page.url();
    await page.goBack();
    await dossier.getByRole('heading', { name: 'Signal', exact: true }).waitFor();
    await page.goForward();
    assert.equal(page.url(), sourceURL);
    await dossier.getByRole('button', { name: 'Show in Brain', exact: true }).click();
    await page.reload();
    await page.locator('#graph .node.is-selected[data-kind=source]').waitFor();
    await page.goBack();
    await dossier.getByRole('heading', { name: 'March deck' }).waitFor();
    await dossier.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'Signal', exact: true }).click();
    await dossier.getByRole('button', { name: '[S1]', exact: true }).click();
    await dossier.getByRole('heading', { name: 'Cited in stage data' }).waitFor();
    await dossier.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'Signal', exact: true }).click();
    await page.reload();
    await btn('Connect Claude').waitFor();
    await page.waitForFunction(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Signal');
      const file = await dir.getFileHandle('kobo-deal.json');
      return (await (await file.getFile()).text()).includes('Traction: 18 paying accounts [S1]');
    });
    assert.ok(!(await readMirror()).includes('Beta confidential'));
    await btn('Add source').click();
    await page.getByText('Copy from brain', { exact: true }).click();
    await dialog.getByLabel('Brain page').selectOption('notes/research.md');
    assert.match(await page.getByLabel('Note or excerpt').inputValue(), /analyst reviewed/);
    await page.getByLabel('Next-call question (optional)').fill('Which of the pilots renewed?');
    await btn('Save to deal').click();
    await page.getByText('Sources (3)', { exact: true }).waitFor();
    await btn('Export call brief').click();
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
    await dealsTab.click();
    await lane('Screening').getByRole('button', { name: 'Signal Labs 1 source' }).click();
    assert.ok(!(await readMirror()).includes('Beta confidential'));
    await btn('Export call brief').click();
    const other = await page.locator('.deal-preview').textContent();
    assert.ok(other.includes('Beta confidential') && !other.includes('18 paying') && !other.includes('period=q1'));
    await btn('Close').click();
    await page.getByRole('button', { name: /S1 Private Beta interview/ }).click();
    await btn('Edit source').click();
    await website.fill('www.kobonow.com/brief?stage=seed#team');
    await page.getByLabel('Note or excerpt').fill('Revised figure after the call.');
    await btn('Save to deal').click();
    await page.getByText('Revised figure after the call.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: /Open original source/ }).getAttribute('href'), 'https://www.kobonow.com/brief?stage=seed#team');
    await btn('Remove source').click(); await btn('Remove').click();
    await page.getByText('Sources (0)', { exact: true }).waitFor();
    assert.equal(await btn('Export call brief').count(), 0);
    assert.equal(await page.locator('.node[data-kind=source]').count(), 3);
    await btn('Remove deal').click(); await btn('Remove').click();
    await lane('First call').getByRole('button', { name: 'Signal 3 sources' }).click();
    await page.getByText('Sources (3)', { exact: true }).waitFor();
    await btn('Connect Claude').click();
    await page.getByText('Advanced', { exact: true }).click();
    await btn('Disconnect old deal connector').click();
    await page.getByText('Disconnected.', { exact: true }).waitFor();
    await btn('Done').click();
    await stage.selectOption('diligence');
    await page.getByRole('heading', { name: 'Diligence fields' }).waitFor();
    assert.equal(await readMirror(), mirrored);
    const historyFields = page.locator('.stage-history').filter({ has: page.locator('summary', { hasText: 'First call' }) });
    await historyFields.locator('summary').click();
    await page.getByText('18 paying accounts [S1]', { exact: true }).waitFor();
    await btn('[S1]').click();
    await dossier.getByRole('heading', { name: 'Call with founder' }).waitFor();
    await page.goBack();
    assert.ok(await historyFields.evaluate(node => node.open));
    await page.reload();
    assert.ok(await historyFields.evaluate(node => node.open));
    // An existing file belonging to a different deal must survive a mistaken folder choice.
    await dealsTab.click();
    await create('Another company');
    await page.evaluate(() => {
      window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Signal');
    });
    await bindLegacy();
    assert.match(await page.evaluate(async () => (await chrome.storage.local.get('kobo.dealFolderStatus'))['kobo.dealFolderStatus'].error), /separate folder/);
    assert.equal(await readMirror(), mirrored);
    await page.setViewportSize({ width: 375, height: 850 });
    await btn('Library').click();
    await page.getByRole('searchbox').fill('March deck');
    await page.locator('#files').getByRole('button', { name: /March deck/ }).click();
    await dossier.getByRole('heading', { name: 'March deck' }).waitFor();
    assert.equal(await btn('Library').getAttribute('aria-expanded'), 'false');
    assert.ok(await dossier.evaluate(node => node.scrollWidth <= node.clientWidth));
    await page.getByRole('tab', { name: 'Deals' }).click();
    await pipeline.waitFor();
    assert.ok(await page.locator('#deals').evaluate(node => node.scrollWidth <= node.clientWidth));
    await lane('Diligence').getByRole('button', { name: 'Signal 3 sources' }).press('Enter');
    assert.equal(await stage.inputValue(), 'diligence');
    await page.getByRole('tab', { name: 'Deals' }).press('Home');
    await page.locator('#graph .node.is-selected[data-kind=deal]').waitFor();
    await page.goto(base + '/brain.html#deals?id=removed');
    await pipeline.waitFor();
    assert.equal(new URL(page.url()).hash, '#deals');
    await sw.evaluate(async () => {
      const key = 'kobo.dealReviews';
      const stored = (await chrome.storage.local.get(key))[key];
      await chrome.storage.local.set({ [key]: [...stored, { id: 'legacy', name: 'Legacy deal', notes: [] }] });
    });
    await lane('Screening').getByRole('button', { name: 'Legacy deal 0 sources' }).click();
    assert.equal(await stage.inputValue(), 'screening');
    // A legacy deal acquires durable numbers on its first mutation, even if it is a deletion.
    await sw.evaluate(async () => {
      const key = 'kobo.dealReviews';
      const stored = (await chrome.storage.local.get(key))[key];
      const legacy = stored.find(d => d.id === 'legacy');
      legacy.notes = ['Pilot interview', 'Technical appendix'].map((title, i) =>
        ({ id: 'legacy-' + i, title, text: title, date: '2026-12-10', url: '' }));
      await chrome.storage.local.set({ [key]: stored });
    });
    await page.getByRole('button', { name: /S1 Pilot interview/ }).click();
    await btn('Remove source').click(); await btn('Remove').click();
    await page.getByRole('button', { name: /S2 Technical appendix/ }).waitFor();
    await btn('Add source').click();
    await page.getByLabel('Source name').fill('Follow-up');
    await page.getByLabel('Note or excerpt').fill('Founder response.');
    await btn('Save to deal').click();
    await page.getByRole('button', { name: /S3 Follow-up/ }).waitFor();
    await page.reload();
    await btn('Export call brief').click();
    const stableBrief = await page.locator('.deal-preview').textContent();
    assert.match(stableBrief, /\[S2\] Technical appendix/);
    assert.match(stableBrief, /\[S3\] Follow-up/);
    assert.ok(!stableBrief.includes('[S1]'));
    await btn('Close').click();
    const sharedBrief = await page.evaluate(async () => {
      const { workspaceData } = await import('./lib/workspace-data.js');
      return JSON.parse(await workspaceData({ id: 'test', scope: { deals: 'legacy' } })).deals[0].brief;
    });
    assert.equal(sharedBrief, stableBrief);
    assert.deepEqual(errors, []);
    console.log('PASS deal capture, stages, Brain reflection, scoped export, live folder updates, disconnect and collision protection');
  } finally { await ctx.close(); await fs.rm(profile, { recursive: true, force: true }); }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
