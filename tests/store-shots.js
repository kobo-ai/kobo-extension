// Real, isolated extension views with fictional data. Never take screenshots of a user's profile.
const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs/promises');

async function run() {
  const root = path.join(__dirname, '..');
  const ext = path.resolve(process.argv[2] || path.join(root, 'extension'));
  const output = path.join(root, 'store', 'screenshots');
  await fs.mkdir(output, { recursive: true });
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 },
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const page = await ctx.newPage();
    page.setDefaultTimeout(7500);
    const shot = async name => {
      await page.mouse.move(1260, 780);
      await page.evaluate(async () => { await document.fonts.ready; document.activeElement?.blur(); });
      await page.screenshot({ path: path.join(output, name + '.png'), animations: 'disabled' });
    };
    await page.goto(new URL('/brain.html', sw.url()).href);
    await page.click('#start-own');
    await page.fill('#k-name', 'Lena');
    await page.fill('#k-company', 'Studio North');
    await page.fill('#k-website', 'studionorth.example');
    await page.click('#kick-next');
    for (const value of ['Claude', 'ChatGPT', 'Google Drive', 'Notion', 'Slack']) await page.check('#kick-form input[value="' + value + '"]');
    await page.click('#kick-next');
    await page.fill('#k-people', 'Mika, Jo, Alex');
    for (const value of ['Product', 'Engineering', 'Finance', 'Marketing']) await page.check('[name=departments][value=' + value + ']');
    await shot('02-setup');
    await page.click('#kick-next');
    await page.click('#open-brain');
    await page.selectOption('#layout','locked');
    await page.locator('#graph .node[aria-label="Open people.md"]').waitFor();
    await page.evaluate(async () => {
      const B = await import('./lib/brain.js');
      await B.changeBrain(brain => {
        B.setText(brain, 'people.md', '# People\n\nOur team works across Berlin and Copenhagen. We meet on Fridays to review new projects.');
        B.setText(brain, 'people/mika.md', '# Mika\n\nLeads technical research on grid flexibility and energy storage.\n\n## This week\n- Review customer interviews with Jo.\n- Prepare questions for the Cirrus team.\n\n## Team\n[[people]]');
      });
    });
    await page.locator('#graph .node[aria-label="Open people.md"]').click();
    await page.locator('.inspector h2').getByText('People').waitFor();
    await shot('01-brain');
    await page.locator('#files .point-row').filter({ hasText: 'Mika' }).click();
    await page.getByRole('button', { name: 'Open in Wiki' }).click();
    await page.locator('#wiki .doc h3').waitFor();
    await shot('03-wiki');
    await page.evaluate(async () => {
      const D = await import('./lib/deals.js');
      for (const [name, stage] of [['Cirrus', 'diligence'], ['Flux Grid', 'first-call'], ['Cedar Labs', 'screening'],
        ['Faraday Works', 'committee'], ['Orbit Power', 'partner-review'], ['Daylight', 'screening'], ['Ember', 'first-call']]) {
        const id = await D.createDeal(name);
        await D.moveDeal(id, stage);
        await D.saveDealNote(id, { title: 'Founder call', date: '2026-12-10', text: 'We have 12 paying customers. Our runway is 14 months.' });
        if (stage !== 'screening') await D.saveDealNote(id, { title: 'November investor update', date: '2026-12-03', text: 'We closed November with €240k ARR.' });
      }
    });
    await page.getByRole('tab', { name: 'Deals' }).click();
    await page.locator('.pipeline-board').waitFor();
    await shot('04-pipeline');
    await page.locator('.pipeline-board').getByText('Cirrus', { exact: true }).click();
    await page.getByRole('button', { name: 'Use Revenue from S2' }).waitFor();
    await shot('05-deal');
    // Render the same vector mark as the graph, at the exact sizes used by the manifest.
    const icon = await ctx.newPage();
    const vector = await page.evaluate(async () => {
      const { mark } = await import('./lib/mark.js');
      const svg = mark({ stroke: 22 });
      svg.setAttribute('viewBox', '28 -18 344 344');
      return svg.outerHTML;
    });
    await icon.setContent('<style>body{margin:0}svg{display:block;background:#fbfff2;border-radius:22%}</style>' + vector);
    for (const width of [16, 32, 48, 128]) {
      await icon.locator('svg').evaluate((svg, size) => {
        svg.setAttribute('width', size);
        svg.setAttribute('height', size);
      }, width);
      await icon.locator('svg').screenshot({ omitBackground: true, path: path.join(root, 'extension/icons/icon-' + width + '.png') });
    }
  } finally { await ctx.close(); }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
