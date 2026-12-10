const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

async function run() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'kobo-managed-'));
  const ext = path.join(temp, 'extension');
  const profile = path.join(temp, 'profile');
  const downloads = path.join(temp, 'My Downloads');
  let ctx;
  try {
    await fs.cp(path.resolve(process.argv[2] || 'extension'), ext, { recursive: true });
    const manifestPath = path.join(ext, 'manifest.json');
    const manifest = JSON.parse(await fs.readFile(manifestPath));
    assert.ok(manifest.optional_permissions.includes('downloads') && !manifest.permissions.includes('downloads'));
    // Pregrant the native permission prompt in this isolated install.
    manifest.optional_permissions = manifest.optional_permissions.filter(p => p !== 'downloads');
    manifest.permissions.push('downloads');
    await fs.writeFile(manifestPath, JSON.stringify(manifest));
    await fs.mkdir(path.join(profile, 'Default'), { recursive: true });
    await fs.mkdir(downloads);
    await fs.writeFile(path.join(profile, 'Default', 'Preferences'), JSON.stringify({
      download: { default_directory: downloads, prompt_for_download: false },
    }));
    ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true,
      args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext] });
    const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'default' });
    await page.goto(new URL('/brain.html', worker.url()).href);
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Review a deal').click();
    await button('New deal').click();
    await page.getByLabel('Deal name').fill('Managed Deal');
    await button('Create deal').click();
    await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const brain = { files: {}, company: 'Books' };
      B.capture(brain, { type: 'note', title: 'Meeting', text: 'Thursday café meeting.' });
      await B.save(brain);
      await chrome.storage.local.set({ 'kobo.trustlog': [{ title: 'private-log-marker' }] });
    });
    // Simulate an existing deal-only folder. An upgrade or a denied prompt must not widen sharing.
    const priorId = await page.evaluate(async () => {
      const { binding, refreshFolder } = await import('./lib/deal-folder.js');
      const { loadDeals } = await import('./lib/deals.js');
      const [{ id }] = await loadDeals();
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('old-share', { create: true });
      await binding('readwrite', store => store.put({ id, folder }, 'active'));
      await refreshFolder();
      return id;
    });
    await button('Connect Claude').click();
    const modal = page.getByRole('dialog');
    assert.equal(await modal.getByLabel('Deals to share').inputValue(), 'all');
    await page.evaluate(() => {
      const request = chrome.permissions.request.bind(chrome.permissions);
      chrome.permissions.request = async options => {
        chrome.permissions.request = request;
        return false;
      };
    });
    await button('Connect and download').click();
    await modal.getByText('Allow downloads or choose a custom folder under Advanced.').waitFor();
    assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get('kobo.dealFolderStatus'))['kobo.dealFolderStatus'].id), priorId);
    await button('Connect and download').click();
    await modal.getByText('Open KOBO Workspace.mcpb in Claude Desktop and click Install.').waitFor({ timeout: 12000 });
    await button('Done').click();
    const state = () => worker.evaluate(async () => (await chrome.storage.local.get('kobo.dealFolderStatus'))['kobo.dealFolderStatus']);
    const { file, id } = await state();
    assert.equal(file, path.join(downloads, 'KOBO', id, 'kobo-workspace.json'));
    const read = async () => JSON.parse(await fs.readFile(file, 'utf8'));
    const initial = await read();
    assert.equal(initial.id, id);
    assert.ok(initial.files.some(p => p.text.includes('Thursday café meeting.')));
    assert.equal(initial.deals.length, 1);
    assert.ok(!JSON.stringify(initial).includes('private-log-marker'));
    const dealId = initial.deals[0].id;
    const installer = path.join(downloads, 'KOBO Workspace.mcpb');
    await page.waitForFunction(async () => (await chrome.downloads.search({state:'complete'})).some(d => d.filename.endsWith('.mcpb')));
    const unpack = path.join(temp, 'connector');
    execFileSync('unzip', ['-q', installer, '-d', unpack]);
    const config = JSON.parse(await fs.readFile(path.join(unpack, 'manifest.json')));
    assert.equal(config.user_config, undefined);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(unpack, 'location.json'))), { id, file });
    await page.reload();
    await page.getByLabel('Stage', { exact: true }).selectOption('diligence');
    await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const brain = await B.load();
      B.capture(brain, { type: 'note', title: 'Followup', text: 'Meeting moved to Friday.' });
      await B.save(brain);
      const D = await import('./lib/deals.js');
      await D.createDeal('Second Deal');
    });
    async function waitForFile(check) {
      for (let i = 0; i < 100; ++i) {
        if (check(await read())) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw Error('Workspace file did not update: ' + JSON.stringify(await state()));
    }
    await waitForFile(r => r.deals.length === 2 && r.deals[0].stage === 'Diligence' && r.files.some(p => p.path === 'notes/followup.md'));
    assert.match(await page.evaluate(async () => {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('old-share');
      return JSON.parse(await (await (await folder.getFileHandle('kobo-deal.json')).getFile()).text()).brief;
    }), /Current stage: Screening/);
    if (process.env.KOBO_MCP_PYTHON) {
      execFileSync(process.env.KOBO_MCP_PYTHON, ['-c', `
import asyncio, json, sys
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
async def check():
    async with stdio_client(StdioServerParameters(command=sys.executable, args=[sys.argv[1]])) as (r, w):
        async with ClientSession(r, w) as session:
            await session.initialize()
            async def tool(name, args):
                result = await session.call_tool(name, args)
                assert not result.is_error, result.content
                return json.loads(result.content[0].text)
            assert set(t.name for t in (await session.list_tools()).tools) == {'brain_overview','brain_read','list_deals','prepare_next_call'}
            assert 'notes/followup.md' in (await tool('brain_overview', {}))['files']
            assert 'Friday' in (await tool('brain_read', {'path':'notes/followup.md'}))['text']
            assert len((await tool('list_deals', {}))['deals']) == 2
            assert 'Diligence' in (await tool('prepare_next_call', {'deal_id':sys.argv[2]}))['brief']
asyncio.run(check())
`, path.join(unpack, 'server.py'), dealId]);
    }
    await button('Manage Claude').click();
    await modal.getByLabel('Brain pages').uncheck();
    await modal.getByLabel('Deals to share').selectOption(dealId);
    await button('Save sharing').click();
    await modal.getByText('Sharing updated.').waitFor();
    await button('Done').click();
    await button('Manage Claude').click();
    assert.equal(await modal.getByLabel('Deals to share').inputValue(), dealId);
    const restricted = await read();
    assert.equal(restricted.files, null);
    assert.deepEqual(restricted.deals.map(d => d.id), [dealId]);
    assert.deepEqual(await fs.readdir(path.dirname(file)), ['kobo-workspace.json']);
    await modal.getByText('Advanced', { exact:true }).click();
    await button('Disconnect').click();
    await modal.getByText('Disconnected.', {exact:true}).waitFor();
    assert.equal(await modal.getByLabel('Deals to share').inputValue(), 'all');
    assert.deepEqual((await read()).deals, []);
    assert.equal((await read()).files, null);
    await page.evaluate(() => {
      window.showDirectoryPicker = () => navigator.storage.getDirectory();
    });
    await modal.getByText('Advanced', { exact:true }).click();
    await button('Choose a custom folder').click();
    await modal.getByText('Open KOBO Workspace.mcpb in Claude Desktop and click Install.').waitFor();
    const custom = await page.evaluate(async () => JSON.parse(await (await (await (await navigator.storage.getDirectory()).getFileHandle('kobo-workspace.json')).getFile()).text()));
    assert.equal(custom.deals.length, 2);
    assert.ok(custom.files.some(p => p.text.includes('Friday')));
    console.log('PASS unified Claude workspace, live Brain and deal edits, scope changes, disconnect and custom folder');
  } finally {
    if (ctx) await ctx.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
