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
    await page.getByRole('button', { name: 'Explore a sample' }).click();
    await page.locator('#files li').first().waitFor();
    const snapshot = () => chrome.storage.local.get('kobo.brain').then(data => data['kobo.brain']);
    const brain = await sw.evaluate(snapshot);
    assert.ok(Object.keys(brain.files).length);
    await page.getByRole('button', { name: 'Update extension' }).click();
    const dialog = page.getByRole('dialog', { name: 'Update extension' });
    assert.match(await dialog.innerText(), new RegExp(manifest.oauth2 ? 'kobo-drive-pilot.zip' : 'kobo-extension.zip'));
    assert.equal(await dialog.getByRole('link').getAttribute('href'), 'https://github.com/verun-ai/kobo-extension/releases');
    const reload = dialog.getByRole('button', { name: 'Reload extension' });
    await reload.click();
    await dialog.getByText('No newer version', { exact: false }).waitFor();
    await fs.writeFile(manifestPath, JSON.stringify({ ...manifest, name: 'Other edition', version: nextVersion }));
    await reload.click();
    await dialog.getByText('These files belong to a different edition.', { exact: false }).waitFor();
    await fs.writeFile(manifestPath, JSON.stringify({ ...manifest, version: nextVersion }));
    const management = await ctx.newPage();
    await management.goto('chrome://extensions');
    await management.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
    const id = new URL(url).hostname;
    await reload.click();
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
    console.log('Update dialog, edition check, real extension restart and saved brain passed.');
  } finally {
    if (ctx) await ctx.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
