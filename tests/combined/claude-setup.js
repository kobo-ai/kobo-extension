// Download a personal installer through the UI of the packaged Chrome extension.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

async function run(extension, output) {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'kobo-claude-setup-'));
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto('chrome-extension://' + new URL(worker.url()).host + '/brain.html');
    await page.evaluate(async () => { const B = await import('./lib/brain.js'); await B.save(B.demo()); });
    await page.waitForSelector('#graph .node');
    await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const brain = { files: {}, company: 'Books' };
      B.capture(brain, { type: 'note', title: 'Meeting', text: 'Discuss the café opening on Thursday.' });
      await B.save(brain);
      await chrome.storage.local.set({ 'kobo.trustlog': [{ title: 'private-log-marker' }] });
    });
    const outside = [];
    context.on('request', request => { if (/^https?:/.test(request.url())) outside.push(request.url()); });
    await page.getByRole('button', { name: 'Connect Claude' }).click();
    const modal = page.getByRole('dialog', { name: 'Connect Claude' });
    await modal.getByText('Advanced', { exact: true }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'), modal.getByRole('button', { name: 'Export Brain snapshot' }).click(),
    ]);
    assert.equal(download.suggestedFilename(), 'KOBO Brain.mcpb');
    await download.saveAs(output);
    assert.deepEqual(outside, []);
    assert.match(await modal.innerText(), /Open KOBO Brain.mcpb/);
  } finally { await context.close(); await fs.rm(profile, { recursive: true, force: true }); }
}
run(...process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
