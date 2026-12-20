const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

(async () => {
  const ext = path.resolve('extension');
  const ctx = await chromium.launchPersistentContext('', {
    channel:'chromium',headless:true,args:['--disable-extensions-except='+ext,'--load-extension='+ext],
  });
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror',err=>errors.push(err.message));
    page.setDefaultTimeout(5000);
    await page.goto(new URL('/brain.html',sw.url()).href);
    const button = name => page.getByRole('button',{name,exact:true});
    const state = () => page.evaluate(async ()=>(await chrome.storage.local.get('kobo.brain'))['kobo.brain']);
    await page.evaluate(() => { location.hash = 'import'; });
    await page.click('#import-drive');
    await button('Choose downloads').waitFor();
    await button('Cancel').click();
    await page.evaluate(docx=>{
      window.rows = [
        {id:'one',name:'Budget 2027',body:'Budget overview\n[[company]]\nHidden\u200b text<!-- removed -->',modified:'2026-01-03T00:00:00Z'},
        {id:'two',name:'Forecast',body:'Revenue',firstSheet:true},
        {id:'three',name:'Contract.docx',docx},
        {id:'four',name:'Research',error:'Unavailable'},
        {id:'five',name:'Roadmap',body:'Product'},
      ];
      window.koboMac = {pickDrive:async()=>({files:window.rows}),cancelDrive:()=>{}};
    },fs.readFileSync('tests/fixtures/contract.docx').toString('base64'));
    await page.click('#import-drive');
    await button('Add 4 files to Brain').waitFor();
    assert.match(await page.innerText('.drive-review'),/First sheet only/);
    await page.keyboard.press('Escape');
    assert.equal(await state(),undefined);
    await page.click('#import-drive');
    await page.getByLabel('Import Roadmap').uncheck();
    await button('Add 3 files to Brain').click();
    await page.waitForSelector('#graph .node');
    const brain = await state();
    assert.equal(Object.keys(brain.files).length,6);
    const docs = Object.entries(brain.files).filter(([,f])=>f.driveId);
    assert.deepEqual(docs.map(([,f])=>f.driveId).sort(),['one','three','two']);
    assert.equal(brain.branches.filter(([,p])=>p==='drive/finance.md').length,2);
    assert.equal(brain.branches[2][1],'drive/legal.md');
    assert.match(docs[0][1].text,/Source URL: https:\/\/drive.google.com\/open\?id=one/);
    assert.doesNotMatch(docs[0][1].text,/\[\[|\u200b/);
    assert.ok(docs[0][1].scan.removed);
    assert.equal(new Set(docs.map(([,f])=>f.folderScan.id)).size,1);
    const restored = await page.evaluate(async()=>{
      const b = await import('./lib/backup.js');
      return (await b.readBackup(await b.backupBlob(await b.snapshot()).arrayBuffer())).brain;
    });
    assert.deepEqual(restored.branches,brain.branches);
    assert.equal(restored.files[docs[0][0]].driveId,'one');
    await page.click('#open-import');
    await page.click('#import-drive');
    await button('Add 1 file to Brain').waitFor();
    assert.equal(await page.getByText('Already in your Brain').count(),3);
    await page.getByLabel('Branch for Roadmap').selectOption('drive/legal.md');
    await button('Add 1 file to Brain').click();
    await page.waitForSelector('#sheet',{state:'hidden'});
    assert.equal((await state()).branches.at(-1)[1],'drive/legal.md');
    assert.deepEqual(errors,[]);
    console.log('PASS Import, cancellation, Drive checks, DOCX, grouping, override, duplicate protection and ZIP restore');
  } finally { await ctx.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
