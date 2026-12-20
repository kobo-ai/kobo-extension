// macOS integration check. Run from the repo root with a built app path.
// No browser profile, host registration or workspace from a real install is reused.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawn,execFileSync} = require('node:child_process');
const readline = require('node:readline');
const {once} = require('node:events');

async function run() {
  const temp = fs.mkdtempSync('/tmp/kobo-capture-');
  const app = path.join(temp,'KOBO Check.app');
  const bin = path.join(app,'Contents/MacOS');
  const source = path.resolve('macos/Brain');
  const ext = path.join(temp,'extension');
  const pairing = process.argv.includes('--pair');
  const testPort = 50000 + process.pid % 10000;
  const name = 'com.kobonow.check' + process.pid;
  let ctx, child, workspace, socket;
  try {
    execFileSync('ditto',[process.argv[2],app]);
    const pairSource = temp+'/Pairing.swift';
    fs.writeFileSync(pairSource,fs.readFileSync(source+'/Pairing.swift','utf8').replaceAll('com.kobonow.brain',name).replaceAll('49723',String(testPort)));
    const driveSource = temp+'/Drive.swift';
    // Replace only the interactive Google boundary in the disposable test app.
    fs.writeFileSync(driveSource,fs.readFileSync(source+'/Drive.swift','utf8').replace(
      'func start(_ callback:@escaping(Object)->Void) {',
      'func start(_ callback:@escaping(Object)->Void) { callback(["files":[["id":"fixture","name":"Travel budget","body":"Sample text"]]]) }; func unused(_ callback:@escaping(Object)->Void) {'));
    execFileSync('xcrun',['swiftc','-D','CAPTURE_TEST','main.swift','Store.swift','Checks.swift','IPC.swift','Server.swift','BrowserDiscovery.swift',pairSource,driveSource,'-o',bin+'/KOBOBrain'],{cwd:source});
    execFileSync('codesign',['--force','--sign','-',app]);
    child = spawn(bin+'/KOBOBrain',['--self-test',pairing?'--pair':'--capture'],{stdio:['pipe','pipe','inherit']});
    const lines = readline.createInterface({input:child.stdout})[Symbol.asyncIterator]();
    socket = (await lines.next()).value;
    workspace = (await lines.next()).value;
    assert.match(socket,/^\/tmp\/kobo-[A-F0-9-]+\.sock$/);
    assert.match(workspace,/\/KOBO-check-[A-F0-9-]+\/Workspace\.json$/);
    const read = () => JSON.parse(fs.readFileSync(workspace));
    fs.cpSync('extension',ext,{recursive:true});
    const manifest = JSON.parse(fs.readFileSync(ext+'/manifest.json'));
    manifest.optional_permissions = manifest.optional_permissions.filter(p=>p!=='nativeMessaging');
    manifest.permissions.push('nativeMessaging');
    manifest.host_permissions = ['https://article.example/*'];
    fs.writeFileSync(ext+'/manifest.json',JSON.stringify(manifest));
    const modulePath = ext+'/lib/mac-capture.js';
    fs.writeFileSync(modulePath,fs.readFileSync(modulePath,'utf8').replace('com.kobonow.brain',name).replace('49723',String(testPort)));
    ctx = await chromium.launchPersistentContext(temp+'/profile',{channel:'chromium',env:{...process.env,KOBO_TEST_SOCKET:socket},headless:true,reducedMotion:'reduce',
      args:['--disable-extensions-except='+ext,'--load-extension='+ext]});
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const base = sw.url().replace(/background.js$/,'');
    if (pairing) {
      // Only this disposable profile can see the registration created by the test app.
      const dir = path.join(path.dirname(workspace),'NativeMessagingHosts');
      fs.mkdirSync(dir,{recursive:true});
      const file = path.join(dir,name+'.json');
      fs.mkdirSync(temp+'/profile/NativeMessagingHosts',{recursive:true});
      fs.symlinkSync(file,temp+'/profile/NativeMessagingHosts/'+name+'.json');
      const p = await ctx.newPage();
      p.setDefaultTimeout(7500);
      p.on('pageerror',console.error);
      p.on('console',m=>{ if (m.type()==='error') console.error(m.text()); });
      await p.goto(base+'brain.html');
      await p.click('#existing-brain');
      await p.locator('#sheet').getByText('Connect Mac',{exact:true}).waitFor();
      await p.keyboard.press('Escape');
      const original = await p.evaluate(async()=>{
        const B=await import('./lib/brain.js'),D=await import('./lib/deals.js');
        const brain=B.createProfile({company:'Test Studio'});
        B.capture(brain,{title:'Article',text:'Quote',url:'https://example.org/quote',links:[]});
        await B.save(brain);
        const id=await D.createDeal('Acorn');
        await D.saveDealNote(id,{title:'Pitch',text:'Local',url:'example.org'});
        return chrome.storage.local.get(['kobo.brain','kobo.dealReviews']);
      });
      await p.reload();
      const ready=(await lines.next()).value;
      assert.equal(ready,'waiting');
      const pairURL = 'http://127.0.0.1:'+testPort+'/kobo/pair/345123';
      for (const origin of ['https://example.com','null','chrome-extension://invalid']) {
        await assert.rejects(fetch(pairURL,{method:'POST',headers:{Origin:origin}}));
        assert.equal(fs.existsSync(file),false);
      }
      const connect = ()=>p.locator('.side-actions').getByText('Connect Mac',{exact:true}).click();
      await connect();
      const code=await p.locator('.pair-code:visible').innerText();
      assert.equal((await lines.next()).value,code);
      assert.equal(fs.existsSync(file),false);
      child.stdin.write('approve\n');
      const approve = p.getByText('Copy and connect',{exact:true});
      try { await approve.waitFor(); } catch(e) { console.error(await p.locator('.kobo-pair').innerText()); throw e; }
      assert.equal(fs.existsSync(workspace),false);
      assert.deepEqual(JSON.parse(fs.readFileSync(file)).allowed_origins,[base]);
      await approve.click();
      await p.locator('#mac-label:visible').waitFor();
      assert.deepEqual(read()['kobo.brain'],original['kobo.brain']);
      assert.deepEqual(read()['kobo.dealReviews'],original['kobo.dealReviews']);
      assert.deepEqual(await p.evaluate(()=>chrome.storage.local.get(['kobo.brain','kobo.dealReviews'])),original);
      const full = fs.readFileSync(workspace,'utf8');
      await p.evaluate(()=>chrome.storage.local.remove('kobo.macCapture'));
      await p.locator('#mac-label:visible').waitFor({state:'hidden'});
      await connect();
      await p.getByText('Use Mac Brain',{exact:true}).waitFor();
      await p.locator('.kobo-pair').getByText('Cancel',{exact:true}).click();
      assert.equal(fs.readFileSync(workspace,'utf8'),full);
      await p.evaluate(async()=>{
        const {macRequest}=await import('./lib/mac-capture.js');
        const {revision}=await macRequest({op:'catalog'});
        const error=await macRequest({op:'migrate',expected:revision,json:JSON.stringify({'kobo.brain':{files:{},company:''}})}).catch(e=>e.message);
        if (!String(error).includes('already in use')) throw Error('Should reject migration over existing data: '+error);
      });
      assert.equal(fs.readFileSync(workspace,'utf8'),full);
      console.log('PASS Mac setup, rejected web origins, matching code, native registration, consent, exact migration, preserved browser copy, reconnect and overwrite protection');
      return;
    }
    const wrapper = temp+'/check';
    fs.writeFileSync(wrapper,'#!/bin/sh\nexport KOBO_TEST_SOCKET="'+socket+'"\nexec "'+bin+'/KOBOHost" "$@"\n',{mode:0o700});
    {
      const dir = temp+'/profile/NativeMessagingHosts';
      fs.mkdirSync(dir,{recursive:true});
      const file = path.join(dir,name+'.json');
      fs.writeFileSync(file,JSON.stringify({name,description:'KOBO test',path:wrapper,type:'stdio',allowed_origins:[base]}),{flag:'wx',mode:0o600});
    }
    const panel = await ctx.newPage();
    panel.setDefaultTimeout(6000);
    panel.on('pageerror',console.error);
    await panel.goto(base+'sidepanel.html?shortcut');
    const key = await panel.evaluate(async()=>{
      await chrome.storage.local.set({'kobo.macCapture':true});
      return 'kobo.capture.'+(await chrome.tabs.getCurrent()).id;
    });
    const brain = await ctx.newPage();
    brain.setDefaultTimeout(7500);
    brain.on('pageerror',console.error);
    brain.on('console',m=>{ if (m.type()==='error') console.error(m.text()); });
    await brain.goto(base+'brain.html#brain');
    await brain.locator('#mac-label:visible').waitFor();
    await brain.locator('#welcome:visible').waitFor();
    await brain.evaluate(() => { location.hash = 'import'; });
    await brain.click('#import-drive');
    await brain.getByRole('button',{name:'Add 1 file to Brain'}).waitFor();
    assert.equal(await brain.locator('.drive-review select').inputValue(),'+Finance');
    await brain.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(fs.existsSync(workspace),false);
    console.log('PASS paired browser → native host → Mac Drive review and cancellation');
    const web = await ctx.newPage();
    await web.route('https://article.example/',route=>route.fulfill({contentType:'text/html',body:'<p>Selected claim</p><p>'+'data '.repeat(1400)+'final sentence</p>'}));
    await web.goto('https://article.example/');
    const stage = async selected => {
      await web.evaluate(select=>{
        const selection = getSelection();
        selection.removeAllRanges();
        if (select) selection.selectAllChildren(document.querySelector('p'));
      },selected);
      const capture = await panel.evaluate(async()=>{
        const [tab] = await chrome.tabs.query({url:'https://article.example/*'});
        const [{result}] = await chrome.scripting.executeScript({target:{tabId:tab.id},func:(await import('./scan-page.js')).readPage,args:[true]});
        return result;
      });
      assert.equal(capture.kind,selected?'quote':'page');
      await panel.evaluate(({key,capture})=>chrome.storage.session.set({[key]:{...capture,pageScan:true,at:Date.now(),captureId:crypto.randomUUID(),pageTitle:'Test article'}}),{key,capture});
      await panel.locator('#capture:visible, #error:visible').first().waitFor();
      if (await panel.locator('#error').isVisible()) throw Error(await panel.locator('#error').innerText());
    };
    const save = async()=>{
      await panel.getByRole('button',{name:'Save to Mac',exact:true}).click();
      await panel.getByText('Saved on Mac',{exact:true}).waitFor();
    };
    await stage(true);
    await panel.fill('#c-title','Test quote');
    // Simulate an unavailable host between review and save.
    fs.renameSync(wrapper,wrapper+'.off');
    await panel.locator('#capture button[type=submit]').click();
    await panel.waitForSelector('#error:visible');
    assert.equal(await panel.inputValue('#c-title'),'Test quote');
    assert.equal(fs.existsSync(workspace),false);
    fs.renameSync(wrapper+'.off',wrapper);
    await save();
    const quote = read()['kobo.brain'].files['notes/test-quote.md'].text;
    assert.match(quote,/Selected claim/);
    assert.doesNotMatch(quote,/final sentence/);
    assert.match(quote,/https:\/\/article.example\//);
    await stage(false);
    await panel.click('#destination');
    await panel.getByLabel('Find dots').fill('Test quote');
    await panel.getByLabel('Find dots').press('Enter');
    await save();
    await brain.bringToFront();
    await brain.click('.seg [data-view=brain]');
    await brain.locator('[aria-label="Open notes/test-article.md"]').waitFor();
    const stored = read()['kobo.brain'];
    assert.match(stored.files['notes/test-article.md'].text,/final sentence/);
    assert.deepEqual(stored.branches,[['notes/test-article.md','notes/test-quote.md']]);
    assert.deepEqual(await panel.evaluate(()=>chrome.storage.local.get(['kobo.brain','kobo.dealReviews'])),{});
    await brain.click('#new-note');
    await brain.fill('#n-title','From the browser');
    await brain.fill('#n-text','This should be on the Mac.');
    await brain.getByRole('button',{name:'Save'}).click();
    await brain.locator('[aria-label="Open notes/from-the-browser.md"]').waitFor();
    assert.match(read()['kobo.brain'].files['notes/from-the-browser.md'].text,/This should be on the Mac/);
    const id = await brain.evaluate(async()=>{
      const D = await import('./lib/deals.js');
      const id = await D.createDeal('Acorn');
      await D.moveDeal(id,'first-call');
      await D.saveDealNote(id,{title:'Proposal',text:'Research',url:'example.org'});
      return id;
    });
    assert.equal(read()['kobo.dealReviews'][0].notes[0].title,'Proposal');
    const sync = async request=>panel.evaluate(async req=>(await import('./lib/mac-capture.js')).macRequest(req),request);
    const stale = read()['kobo.brain'];
    await sync({op:'save',id:'external-edit',details:{title:'External change',text:'Other window',type:'note'},parent:'',peers:[]});
    await brain.locator('[aria-label="Open notes/external-change.md"]').waitFor();
    // Playwright forces all pages visible. Simulate only the visibility signal.
    // The Mac write, watcher disconnect, resubscription and refresh are real.
    const hide = hidden => brain.evaluate(value=>{
      if (value) Object.defineProperty(document,'hidden',{value:true, configurable:true});
      else delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    },hidden);
    await hide(true);
    await sync({op:'save',id:'tab-away',details:{title:'While away',text:'Background change',type:'note'},parent:'',peers:[]});
    assert.equal(await brain.locator('[aria-label="Open notes/while-away.md"]').count(),0);
    await hide(false);
    await brain.locator('[aria-label="Open notes/while-away.md"]').waitFor();
    console.log('PASS resubscription catches up with Mac edits after simulated tab hide/show');
    const before = await brain.evaluate(async()=> {
      const {backupBlob,snapshot,readBackup}=await import('./lib/backup.js');
      const copy=await readBackup(await backupBlob(await snapshot()).arrayBuffer());
      return [copy.deals[0].stage,copy.deals[0].notes.length,copy.brain.files['notes/external-change.md'].text];
    });
    assert.deepEqual(before.slice(0,2),['first-call',1]);
    assert.match(before[2],/Other window/);
    await assert.rejects(sync({op:'edit',expected:'stale',json:JSON.stringify({'kobo.brain':stale})}),/workspace_changed/);
    assert.ok(read()['kobo.brain'].files['notes/external-change.md']);
    await brain.evaluate(async()=>{
      const B=await import('./lib/brain.js');
      await B.changeBrain(b=>{
        for(let i=0;i<4;i++) B.setText(b,'notes/large-'+i+'.md','# Long note '+i+'\n'+'ABC '.repeat(70000));
      });
    });
    await brain.reload();
    await brain.locator('[aria-label="Open notes/large-3.md"]').waitFor();
    assert.equal(await brain.evaluate(async()=>(await (await import('./lib/brain.js')).load()).files['notes/large-3.md'].text.length),280014);
    assert.deepEqual(await brain.evaluate(()=>chrome.storage.local.get(['kobo.brain','kobo.dealReviews'])),{});
    // A disconnected tab should resume its own data, never a cached Mac snapshot.
    await panel.evaluate(async local=>{
      await chrome.storage.local.set({'kobo.brain':local});
      await chrome.storage.local.remove('kobo.macCapture');
    },stored);
    await brain.locator('#mac-label').waitFor({state:'hidden'});
    await brain.locator('[aria-label="Open notes/test-quote.md"]').waitFor();
    assert.equal(await brain.locator('[aria-label="Open notes/external-change.md"]').count(),0);
    assert.deepEqual(await brain.evaluate(()=>chrome.storage.local.get(['kobo.brain','kobo.dealReviews'])),{'kobo.brain':stored});
    assert.ok(read()['kobo.brain'].files['notes/external-change.md']);
    assert.equal(read()['kobo.dealReviews'][0].id,id);
    console.log('PASS shared Brain, live refresh, Mac commits, deal stage and source, backup, conflict, large snapshot and disconnect');
    console.log('PASS Chromium selection and full page → extension → native host → WebKit → workspace, retry, parent, source URL and no browser write');
  } finally {
    if (ctx) await ctx.close();
    if (child && child.exitCode===null) { const done=once(child,'exit');child.kill();await done; }
    if (/^\/tmp\/kobo-[A-F0-9-]+\.sock$/.test(socket)) fs.rmSync(socket,{force:true});
    if (/\/KOBO-check-[A-F0-9-]+\/Workspace\.json$/.test(workspace)) fs.rmSync(path.dirname(workspace),{recursive:true,force:true});
    fs.rmSync(temp,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
