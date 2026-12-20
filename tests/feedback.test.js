const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { chromium } = require('playwright');

async function run() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'kobo-feedback-'));
  const extension = path.resolve(__dirname, '../extension');
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const base = 'chrome-extension://' + new URL(sw.url()).host;
    const panel = await ctx.newPage();
    await panel.goto(base + '/sidepanel.html');
    const stage = item => sw.evaluate(item => chrome.storage.local.set({ 'kobo.pending': item }), item);
    const get = () => sw.evaluate(() => chrome.storage.local.get(null));
    await stage({ at: 1, pageScan: true, text: '', hidden: [{ reason: 'collapsed section', text: 'Private draft' }], url: 'https://example.org/one', pageTitle: 'Draft' });
    await panel.waitForSelector('#found:not([hidden])');
    assert.equal(await panel.locator('#keep-clean').isDisabled(), true);
    assert.equal(await panel.locator('#keep-wording').isVisible(), false);
    await panel.click('#cancel');
    await panel.waitForSelector('#empty:not([hidden])');
    assert.equal(JSON.stringify(await get()).includes('Private draft'), false);

    const url = 'https://example.org/posts/article?q=meeting#agenda';
    await stage({ at: 2, pageScan: true, text: 'Next meeting Thursday.', hidden: [], url, pageTitle: 'Meeting' });
    await panel.waitForSelector('#capture:not([hidden])');
    assert.equal(await panel.locator('#c-type option[value=investor]').count(), 0);
    await panel.selectOption('#c-type', 'new-folder');
    await panel.getByLabel('New folder name').fill('Customer calls');
    await panel.fill('#c-title', 'Meeting');
    await panel.click('#capture button[type=submit]');
    await panel.waitForSelector('#saved:not([hidden])');
    assert.equal(await panel.locator('#doc a').getAttribute('href'), url);
    const saved = (await get())['kobo.brain'];
    assert.ok(saved.files['customer-calls/meeting.md'].text.includes(url));

    const page = await ctx.newPage();
    await page.goto(base + '/brain.html');
    await page.click('#new-note');
    assert.equal(await page.locator('#n-type').count(), 0);
    assert.equal(await page.locator('#sheet input, #sheet textarea').count(), 2);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();

    // A clean archive still needs explicit consent before replacing the current notes.
    const archive = await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const brain = { files: {}, company: 'Imported' };
      B.capture(brain, { type: 'note', title: 'Packing list', text: 'Pack the samples.' });
      return Array.from(new Uint8Array(await B.exportZip(brain).arrayBuffer()));
    });
    await page.setInputFiles('#import-file', { name: 'notes.zip', mimeType: 'application/zip', buffer: Buffer.from(archive) });
    await page.getByRole('button', { name: 'Replace brain' }).waitFor();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.deepEqual((await get())['kobo.brain'], saved);

    const roundTrip = await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const brain = { files: {}, company: 'Archive' };
      for (let i = 0; i < 42; i++) B.addDocument(brain, { name: 'chapter' + i + '.txt', text: 'Book notes. '.repeat(4500) });
      B.setText(brain, 'notes/unicode.md', '日本語'.repeat(100000));
      const bytes = await B.exportZip(brain).arrayBuffer();
      const copy = (await B.importZip(bytes)).brain;
      return bytes.byteLength > 2000000 && Object.keys(brain.files).length === Object.keys(copy.files).length &&
        Object.keys(brain.files).every(name => brain.files[name].text === copy.files[name]?.text);
    });
    assert.ok(roundTrip, 'every Markdown file survives a large backup, including UTF-8 files over 400 KB');
    console.log('PASS discard, empty scan, source links, custom categories, import cancellation, large backup restore');
  } finally { await ctx.close(); await fs.rm(profile, { recursive: true, force: true }); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
