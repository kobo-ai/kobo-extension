// Exercise the packaged UI, MV3 worker, storage events and retry alarm with a fake Google account.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

async function run() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'kobo-drive-'));
  const root = path.resolve(__dirname, '..');
  // Build in an isolated tree so the test OAuth identity cannot enter a release artifact.
  for (const dir of ['extension', 'scripts', 'desktop', 'LICENSE']) {
    await fs.cp(path.join(root, dir), path.join(temp, dir), {
      recursive: true, filter: file => !file.includes('.venv') && !file.includes('__pycache__'),
    });
  }
  execFileSync('python3', ['scripts/package.py'], { cwd: temp,
    env: { ...process.env, KOBO_GOOGLE_CLIENT_ID: '123-test.apps.googleusercontent.com', KOBO_EXTENSION_PUBLIC_KEY: '' } });
  execFileSync('unzip', ['-q', 'dist/kobo-extension.zip'], { cwd: temp });
  const ext = path.join(temp, 'kobo-extension');
  const manifest = JSON.parse(await fs.readFile(path.join(ext, 'manifest.json')));
  assert.deepEqual(manifest.oauth2.scopes, ['https://www.googleapis.com/auth/drive.file']);
  manifest.background.service_worker = 'drive-harness.js';
  await fs.writeFile(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
  await fs.writeFile(path.join(ext, 'drive-harness.js'), `
    import './background.js';
    const test = globalThis.driveTest = { requests: [], docs: [], loseCreate: false, offline: false };
    chrome.identity.getAuthToken = async () => ({ token: 'test-token' });
    self.fetch = async (input, options) => {
      const url = new URL(input);
      if (url.origin !== 'https://www.googleapis.com' || options.headers.Authorization !== 'Bearer test-token') throw Error('unexpected origin or token');
      test.requests.push(options.method || 'GET');
      if (test.offline) throw TypeError('offline');
      const response = (body, status = 200) => Response.json(body, { status });
      if (url.pathname === '/drive/v3/files' && !options.method) {
        const q = url.searchParams.get('q');
        return response({ files: test.docs.filter(d => q.includes(d.key)).map(d => ({ id: d.id })) });
      }
      if (options.method === 'POST') {
        const body = JSON.parse(options.body);
        const doc = { id: 'doc-' + (test.docs.length + 1), key: body.appProperties.koboSync };
        test.docs.push(doc);
        if (test.loseCreate) { test.loseCreate = false; throw TypeError('lost response'); }
        return response({ id: doc.id });
      }
      const doc = test.docs.find(d => url.pathname === '/upload/drive/v3/files/' + d.id);
      if (doc && options.method === 'PATCH') {
        if (test.missing) return response({}, 404);
        const boundary = options.headers['Content-Type'].split('boundary=')[1];
        const parts = options.body.split('--' + boundary);
        if (parts.length !== 4 || !parts[1].includes('application/vnd.google-apps.document') || !parts[2].includes('text/html')) {
          throw Error('invalid multipart upload');
        }
        doc.body = options.body;
        return response({ id: doc.id });
      }
      throw Error('unexpected request');
    };
  `);
  const context = await chromium.launchPersistentContext(path.join(temp, 'profile'), { headless: true, channel: 'chromium',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  try {
    await context.addInitScript(() => {
      if (location.protocol === 'chrome-extension:') {
        chrome.permissions.request = async () => true;
        chrome.identity.getAuthToken = async () => ({ token: 'test-token' });
      }
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(new URL('brain.html', worker.url()).href);
    await page.evaluate(async () => { const B = await import('./lib/brain.js'); await B.save(B.demo()); });
    await page.waitForSelector('#graph .node');
    const state = () => worker.evaluate(async () => (await chrome.storage.local.get('kobo.drive'))['kobo.drive']);
    const remote = () => worker.evaluate(() => driveTest);
    const wait = async predicate => {
      for (let i = 0; i < 150; i++) {
        if (await predicate()) return;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw Error('Timed out waiting for sync');
    };
    assert.deepEqual((await remote()).requests, []);
    await worker.evaluate(async () => {
      driveTest.loseCreate = true;
      await chrome.storage.local.set({ 'kobo.trustlog': [{ title: 'private-log-marker' }] });
    });
    await page.getByRole('button', { name: 'Google Drive sync', exact: true }).click();
    await page.getByRole('button', { name: 'Connect Google Drive', exact: true }).click();
    await wait(async () => (await state())?.status === 'retry');
    await page.getByRole('button', { name: 'Sync now', exact: true }).click();
    await wait(async () => (await state())?.status === 'synced');
    assert.equal((await remote()).docs.length, 1, 'recover the created document when its first response is lost');
    assert.equal(await page.getByRole('link', { name: 'Open Google Doc', exact: true }).getAttribute('href'), 'https://docs.google.com/document/d/doc-1/edit');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    const update = title => page.evaluate(async title => {
      const B = await import('./lib/brain.js');
      const brain = await B.load();
      B.capture(brain, { title, type: 'folder:research', text: 'Thursday <Monday> & café', url: 'https://example.org/notes?q=1&b=2' });
      await B.save(brain);
    }, title);
    await worker.evaluate(() => { driveTest.offline = true; });
    await update('Offline page');
    await wait(async () => (await state())?.status === 'retry');
    await worker.evaluate(() => { driveTest.offline = false; chrome.alarms.onAlarm.dispatch({ name: 'kobo.drive.retry' }); });
    await wait(async () => (await state())?.status === 'synced');
    const html = (await remote()).docs[0].body;
    assert.ok(html.includes('Offline page') && html.includes('<h2>research</h2>'));
    assert.ok(html.includes('&lt;Monday&gt; &amp; café') && html.includes('href="https://example.org/notes?q=1&amp;b=2"'));
    assert.ok(!html.includes('private-log-marker'));
    const previous = await state();
    const beforeSizeError = (await remote()).requests.length;
    await worker.evaluate(async () => {
      const current = (await chrome.storage.local.get('kobo.brain'))['kobo.brain'];
      current.files['notes/oversized.md'] = { text: 'x'.repeat(1_000_001) };
      await chrome.storage.local.set({ 'kobo.brain': current });
    });
    await wait(async () => (await state())?.status === 'limit');
    assert.equal((await remote()).requests.length, beforeSizeError);
    assert.equal((await state()).syncedAt, previous.syncedAt);
    await worker.evaluate(async () => {
      const current = (await chrome.storage.local.get('kobo.brain'))['kobo.brain'];
      delete current.files['notes/oversized.md'];
      await chrome.storage.local.set({ 'kobo.brain': current });
    });
    await wait(async () => (await state())?.status === 'synced');
    await worker.evaluate(() => { driveTest.missing = true; });
    await update('Original document missing');
    await wait(async () => (await state())?.status === 'missing');
    assert.equal((await remote()).docs.length, 1);
    await page.getByRole('button', { name: 'Google Drive sync', exact: true }).click();
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
    await wait(async () => !(await state()));
    const count = (await remote()).requests.length;
    await update('Local only again');
    await page.waitForTimeout(250);
    assert.equal((await remote()).requests.length, count);
    console.log('PASS opt-in, stable Doc, uncertain create, offline retry, saved-page isolation, source links, missing Doc and disconnect');
  } finally { await context.close(); await fs.rm(temp, { recursive: true, force: true }); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
