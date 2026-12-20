const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

async function run() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'kobo-backup-'));
  const extension = path.resolve(__dirname, '../extension');
  const contexts = [];
  async function profile(name) {
    const ctx = await chromium.launchPersistentContext(path.join(temp, name), {
      channel: 'chromium', headless: true, reducedMotion: 'reduce',
      args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
    });
    contexts.push(ctx);
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const page = await ctx.newPage();
    await page.goto(new URL('/brain.html', sw.url()).href);
    return page;
  }
  async function backup(page, file) {
    if (!await page.locator('#preferences').isVisible()) await page.click('#settings');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
    assert.equal(download.suggestedFilename(), 'kobo-backup.zip');
    await download.saveAs(file);
  }
  try {
    const src = await profile('source');
    const deal = await src.evaluate(async () => {
      const D = await import('./lib/deals.js');
      const id = await D.createDeal('North');
      await D.moveDeal(id, 'diligence');
      await D.saveDealNote(id, { title: 'Discard', text: 'Old' });
      await D.saveDealNote(id, { title: 'Call', text: 'Revenue is growing.', question: 'By how much?', url: 'https://example.org', pageTitle: 'Notes' });
      const [old, note] = (await D.loadDeals())[0].notes;
      await D.removeNote(id, old.id);
      await D.saveStageFields(id, D.stages[2], { Revenue: { value: 'Growing', source: note.id } });
      return (await D.loadDeals())[0];
    });
    const panel = await src.context().newPage();
    await panel.goto(new URL('/sidepanel.html', src.url()).href);
    const dealsOnly = path.join(temp, 'deals.zip');
    const [settings] = await Promise.all([panel.context().waitForEvent('page'), panel.click('#settings')]);
    await settings.locator('#preferences[open]').waitFor();
    await backup(settings, dealsOnly);
    await settings.close();
    await src.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const brain = { files: {}, company: 'North Fund' };
      B.capture(brain, { type: 'note', title: 'First meeting', text: 'Review the customer list.' });
      const folderScan = { id: crypto.randomUUID(), name: 'Call notes', at: Date.now() };
      const path = B.addDocument(brain, { name: 'call.md', relPath: 'calls/call.md', text: 'Initial notes.', folderScan });
      B.setText(brain, path, 'Revised notes.');
      await B.save(brain);
    });
    const full = path.join(temp, 'full.zip');
    await backup(src, full);
    const dst = await profile('target');
    await dst.click('#existing-brain');
    const [chooser] = await Promise.all([dst.waitForEvent('filechooser'), dst.locator('#sheet').getByRole('button', { name: 'Restore backup' }).click()]);
    await chooser.setFiles(full);
    await dst.getByRole('button', { name: /North Diligence/ }).waitFor();
    const read = () => dst.evaluate(() => chrome.storage.local.get(['kobo.brain', 'kobo.dealReviews']));
    const restored = await read();
    assert.deepEqual(restored['kobo.dealReviews'], [deal]);
    assert.equal(restored['kobo.brain'].company, 'North Fund');
    assert.match(restored['kobo.brain'].files['notes/first-meeting.md'].text, /customer list/);
    const original = await src.evaluate(async () => (await chrome.storage.local.get('kobo.brain'))['kobo.brain'].files['documents/call.md']);
    assert.equal(original.folderScan.relativePath, 'calls/call.md');
    assert.deepEqual(restored['kobo.brain'].files['documents/call.md'].folderScan, original.folderScan);
    await dst.setInputFiles('#import-file', dealsOnly);
    await dst.getByRole('button', { name: 'Replace workspace', exact: true }).waitFor();
    await dst.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.deepEqual(await read(), restored);
    await dst.setInputFiles('#import-file', dealsOnly);
    await dst.getByRole('button', { name: 'Replace workspace', exact: true }).click();
    await dst.getByRole('heading', { name: 'Deal pipeline' }).waitFor();
    assert.deepEqual((await read())['kobo.brain'].files, {});
    assert.deepEqual((await read())['kobo.dealReviews'], [deal]);
    const old = await src.evaluate(async () => {
      const B = await import('./lib/brain.js');
      return [...new Uint8Array(await B.exportZip(await B.load()).arrayBuffer())];
    });
    await dst.setInputFiles('#import-file', { name: 'old.zip', mimeType: 'application/zip', buffer: Buffer.from(old) });
    await dst.waitForFunction(async () => !!(await chrome.storage.local.get('kobo.brain'))['kobo.brain'].files['notes/first-meeting.md']);
    assert.deepEqual((await read())['kobo.dealReviews'], [deal]);
    await dst.setInputFiles('#import-file', full);
    const replace = dst.getByRole('button', { name: 'Replace workspace', exact: true });
    await replace.waitFor();
    await dst.evaluate(async () => (await import('./lib/deals.js')).createDeal('Added during review'));
    await replace.click();
    await dst.getByText('Your workspace changed during import. Open the backup again.').waitFor();
    const beforeInvalid = await read();
    assert.equal(beforeInvalid['kobo.dealReviews'].length, 2);
    const invalid = await src.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const encoder = new TextEncoder();
      const manifest = { format: 'kobo-backup-v1', company: '', pages: {}, deals: [{ id: 'broken' }] };
      const entry = { name: encoder.encode('KOBO Backup/workspace.json'), data: encoder.encode(JSON.stringify(manifest)) };
      return [...new Uint8Array(await B.writeZip([entry]).arrayBuffer())];
    });
    await dst.setInputFiles('#import-file', { name: 'invalid.zip', mimeType: 'application/zip', buffer: Buffer.from(invalid) });
    await dst.getByText(/Could not restore this ZIP/).waitFor();
    assert.deepEqual(await read(), beforeInvalid);
    await src.evaluate(() => chrome.storage.local.set({ 'kobo.dealReviews': [{ id: 'old', name: 'Older deal', notes: [] }] }));
    const legacy = path.join(temp, 'legacy-deal.zip');
    await backup(src, legacy);
    await dst.setInputFiles('#import-file', legacy);
    await replace.click();
    await dst.getByRole('button', { name: /Older deal Screening/ }).waitFor();
    assert.deepEqual((await read())['kobo.dealReviews'], [{ id: 'old', name: 'Older deal', notes: [], stage: 'screening', nextSourceNumber: 1 }]);
    console.log('PASS full backup across profiles, cited stage field, source numbering, deals-only restore, cancellation and legacy notes');
  } finally {
    for (const ctx of contexts) await ctx.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
