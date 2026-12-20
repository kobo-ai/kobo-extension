const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

async function run() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'kobo-topics-'));
  const extension = path.resolve(process.argv[2] || path.join(__dirname, '../extension'));
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true, reducedMotion: 'reduce',
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const base = new URL('/sidepanel.html', sw.url()).href;
    const panel = await ctx.newPage();
    await panel.goto(base);
    const originals = await panel.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const brain = await B.load();
      for (const title of ['Tibbir research', 'Tibbir product']) B.capture(brain, { title, type: 'note', text: 'Founder notes.', links: ['notes/tibbir-research.md'] });
      await B.save(brain);
      return brain.files;
    });
    async function stage(at) {
      await sw.evaluate(at => chrome.storage.local.set({ 'kobo.pending': { at, pageScan: true, hidden: [],
        pageTitle: 'Article ' + at, url: 'https://example.org/' + at, text: 'Research on artificial intelligence.' } }), at);
      await panel.getByLabel('Title', { exact: true }).fill('Article ' + at);
    }
    const topic = panel.getByLabel('Topic (optional)');
    await stage(1);
    await topic.fill('Discard me');
    await panel.getByRole('button', { name: 'Discard' }).click();
    const stored = () => sw.evaluate(async () => (await chrome.storage.local.get('kobo.brain'))['kobo.brain'].files);
    assert.deepEqual(await stored(), originals);
    await stage(2);
    await topic.fill('AI');
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    const opened = ctx.waitForEvent('page');
    await panel.getByRole('button', { name: 'Link more dots' }).click();
    const graph = await opened;
    graph.setDefaultTimeout(10000);
    await graph.locator('#topic-bar').waitFor();
    assert.equal(await graph.getByLabel('Topic', { exact: true }).inputValue(), 'AI');
    const dot = name => graph.getByRole('button', { name, exact: true });
    await dot('Select notes/tibbir-research.md').click();
    await dot('Select notes/tibbir-product.md').press('Enter');
    await graph.getByText('2 selected').waitFor();
    await dot('Cancel').click();
    assert.doesNotMatch((await stored())['topics/ai.md'].text, /tibbir/);
    assert.ok(await graph.locator('#link-topic').isHidden());
    await graph.evaluate(() => { location.hash = 'brain?link=topics%2Fai.md'; });
    await graph.locator('#topic-bar').waitFor();
    await dot('Select notes/tibbir-research.md').click();
    await dot('Select notes/tibbir-product.md').press('Enter');
    await graph.click('#save-links');
    await graph.locator('#topic-bar').waitFor({ state: 'hidden' });
    await graph.reload();
    await graph.locator('.node.is-selected[data-kind=topic]').waitFor();
    assert.equal(await graph.locator('.node.is-related').count(), 3);
    // Topic members have separate rows and the original note-to-note link remains inspectable.
    for (const width of [1280, 375]) {
      await graph.setViewportSize({ width, height: 820 });
      await graph.waitForFunction(() => {
        const g = document.querySelector('#graph');
        const rect = g.getBoundingClientRect();
        const labels = [...g.querySelectorAll('.node[data-member] .label')].map(e => e.getBoundingClientRect());
        return labels.length === 3 && labels.every((b, i) => b.width > 0 && b.left >= rect.left && b.right <= rect.right &&
          labels.every((c, j) => i === j || b.bottom <= c.top || b.top >= c.bottom));
      });
    }
    const graphView = graph.locator('#graph');
    assert.equal((await graphView.locator('.topic-crosslinks').getAttribute('d')).split('M').length - 1, 1);
    await graphView.locator('[data-member="notes/tibbir-product.md"]').focus();
    await graph.waitForFunction(() => document.querySelector('#graph .selected-links').getAttribute('d').split('M').length - 1 === 2);
    const files = await stored();
    assert.deepEqual(files['notes/tibbir-research.md'], originals['notes/tibbir-research.md']);
    assert.deepEqual(files['notes/tibbir-product.md'], originals['notes/tibbir-product.md']);
    await stage(3);
    assert.equal(await panel.locator('#capture-topics option').getAttribute('value'), 'AI');
    await topic.fill('ai');
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await panel.getByRole('button', { name: 'Link more dots' }).waitFor();
    const after = await stored();
    assert.deepEqual(Object.keys(after).filter(p => p.startsWith('topics/')), ['topics/ai.md']);
    assert.match(after['notes/article-3.md'].text, /https:\/\/example.org\/3/);
    const results = await graph.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const live = await B.load();
      const zip = await B.exportZip(live).arrayBuffer();
      const copy = (await B.importZip(zip)).brain;
      const before = copy.files['topics/ai.md'].text;
      B.linkTopic(copy, 'AI', ['notes/article-3.md','notes/article-3.md']);
      return { unchanged: before === copy.files['topics/ai.md'].text, members: B.links(copy).filter(e => e.includes('topics/ai.md')).flat().filter(p => p.startsWith('notes/')).sort() };
    });
    assert.ok(results.unchanged);
    assert.deepEqual(results.members, ['notes/article-2.md','notes/article-3.md','notes/tibbir-product.md','notes/tibbir-research.md']);
    const concurrent = await panel.evaluate(async () => {
      const B = await import('./lib/brain.js');
      await Promise.all(['notes/tibbir-product.md', 'notes/tibbir-research.md'].map(member =>
        B.changeBrain(next => B.linkTopic(next, 'Research', [member]))));
      return (await B.load()).files['topics/research.md'].text;
    });
    assert.match(concurrent, /tibbir-product/);
    assert.match(concurrent, /tibbir-research/);
    // A topic that exceeds the limit must leave the pending article and stored pages intact.
    await panel.evaluate(async () => {
      const B = await import('./lib/brain.js');
      const brain = await B.load();
      for (let n = 0; Object.keys(brain.files).length < B.MAX_FILES - 1; n++) {
        B.capture(brain, { title: 'Archive ' + n, type: 'note', text: 'Archived note.' });
      }
      await B.save(brain);
    });
    const beforeFailure = await stored();
    await stage(4);
    await topic.fill('Additional topic');
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await panel.locator('#error').filter({ hasText: /200 files/ }).waitFor();
    assert.deepEqual(await stored(), beforeFailure);
    assert.ok(await sw.evaluate(async () => Boolean((await chrome.storage.local.get('kobo.pending'))['kobo.pending'])));
    console.log('PASS create and reuse a topic, side-panel handoff, bulk graph linking, cancel, reload and Markdown round-trip');
  } finally { await ctx.close(); await fs.rm(profile, { recursive: true, force: true }); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
