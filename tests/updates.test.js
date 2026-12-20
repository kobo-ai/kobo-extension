const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

async function run() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'kobo-update-'));
  const extension = path.join(temp, 'extension');
  let ctx;
  try {
    await fs.cp(path.resolve(process.argv[2] || 'extension'), extension, { recursive: true });
    const manifestPath = path.join(extension, 'manifest.json');
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    const nextVersion = manifest.version + '.1';
    ctx = await chromium.launchPersistentContext(path.join(temp, 'profile'), {
      channel: 'chromium', headless: true,
      args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
    });
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const url = new URL('/brain.html', sw.url()).href;
    const page = await ctx.newPage();
    await page.goto(url);
    await page.evaluate(async () => { const B = await import('./lib/brain.js'); await B.save(B.demo()); });
    await page.locator('#graph .node').first().waitFor();
    const snapshot = () => chrome.storage.local.get('kobo.brain').then(data => data['kobo.brain']);
    const brain = await sw.evaluate(snapshot);
    assert.ok(Object.keys(brain.files).length);
    await page.click('#settings');
    assert.equal(await page.getByRole('button', { name: 'Update extension' }).count(), 0);
    assert.ok((await page.textContent('#edition')).includes(manifest.version));
    await fs.writeFile(manifestPath, JSON.stringify({ ...manifest, version: nextVersion }));
    const management = await ctx.newPage();
    await management.goto('chrome://extensions');
    await management.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
    const id = new URL(url).hostname;
    await management.evaluate(id => chrome.developerPrivate.reload(id), id);
    const info = await management.evaluate(async ({ id, nextVersion }) => {
      let info;
      for (let attempt = 0; attempt < 50; attempt++) {
        info = await chrome.developerPrivate.getExtensionInfo(id).catch(() => null);
        if (info?.version === nextVersion && info.state === 'ENABLED') break;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      return info;
    }, { id, nextVersion });
    assert.equal(info?.version, nextVersion, JSON.stringify([info?.state, info?.disableReasons]));
    const reopened = await ctx.newPage();
    await reopened.goto(url);
    assert.equal(await reopened.evaluate(() => chrome.runtime.getManifest().version), nextVersion);
    assert.deepEqual(await reopened.evaluate(snapshot), brain);
    console.log('Settings version, real extension restart and saved brain passed.');
  } finally {
    if (ctx) await ctx.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
