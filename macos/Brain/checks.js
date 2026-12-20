import { native } from './bridge.js';
import { load, save, demo, zipEntries } from '../../extension/lib/brain.js';
import { createDeal, saveDealNote, moveDeal, loadDeals } from '../../extension/lib/deals.js';
import { backupBlob, snapshot, readBackup, restoreBackup } from '../../extension/lib/backup.js';
import { readBranch, branchDownload } from '../../extension/lib/branch-file.js';
import { workspaceInstaller } from '../../extension/lib/claude.js';
import { shareWorkspace, stopWorkspace } from './workspace.js';

export async function runChecks(action) {
  function check(ok,msg) { if (!ok) throw Error(msg); }
  const ask = phase => native('check',{phase});
  const decode = s => Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer;
  if (await ask('phase') === 0) {
    check(!document.querySelector('#welcome').hidden, 'First launch');
    const get = id => document.getElementById(id);
    const waitFor = async predicate => {
      for (let i=0; i<100 && !predicate(); i++) await new Promise(resolve=>setTimeout(resolve,30));
      check(predicate(), 'Setup did not finish');
    };
    check(get('welcome').querySelectorAll('button').length === 2 && !get('see-demo') && get('pair-browser'), 'Welcome actions');
    check(!Object.keys((await load()).files).length, 'Sample must stay in the preview');
    check(get('start-own').classList.contains('primary') && get('browser-hint').hidden, 'Manual fallback');
    await ask('discovery');
    get('start-own').click();
    get('kick-back').click();
    await waitFor(() => get('pair-browser').classList.contains('primary'));
    check(get('browser-hint').textContent === 'Found KOBO data in Dia and Chrome.' &&
      get('welcome').querySelector('button') === get('pair-browser') && !get('start-own').hidden, 'Browser offer');
    check(!document.querySelector('.kobo-pair').open && !(await native('read')).registered, 'Discovery cannot pair');
    get('start-own').click();
    get('k-name').value = 'Kai';
    get('k-company').value = 'Test Studio';
    get('k-website').value = 'example.org';
    get('kick-next').click();
    get('other-ai').value = 'Local model';
    get('kick-next').click();
    get('other-departments').value = 'Design';
    get('kick-next').click();
    await waitFor(() => !get('setup-ready').hidden);
    get('open-brain').click();
    const profile = await load();
    check(profile.files['company/website.md']?.text.includes('https://example.org/') &&
      profile.files['departments/design.md'] && profile.files['ai/local-model.md'] &&
      get('layout').value === 'organic', 'Personalized Brain');
    get('settings').click();
    get('preview-setup').click();
    get('exit-preview').click();
    check(JSON.stringify(await load()) === JSON.stringify(profile), 'Preview must not change workspace');
    get('open-import').click();
    await waitFor(() => !!get('import-drive'));
    const original = koboMac.pickDrive;
    koboMac.pickDrive = async () => ({files:[{id:'sample-doc',name:'Budget',body:'Test document'}]});
    get('import-drive').click();
    await new Promise(resolve=>setTimeout(resolve,80));
    check(document.querySelector('.drive-review select')?.value === '+Finance','Drive branch preview');
    document.querySelector('#sheet dialog button.primary').click();
    for (let i=0;i<60 && !document.querySelector('#sheet').hidden;i++) await new Promise(resolve=>setTimeout(resolve,50));
    check((await load()).files['documents/budget.md']?.driveId === 'sample-doc','Drive import');
    koboMac.pickDrive = original;
    await save(demo());
    const id = await createDeal('Test company');
    await saveDealNote(id,{title:'Source',text:'Proof',url:'example.org'});
    for (let i=0;i<9;i++) await moveDeal(id, i%2 ? 'screening' : 'first-call');
    await action({kind:'deals'});
    check(document.querySelector('#deals').textContent.includes('Test company'),'Deal pipeline');
    const config = await shareWorkspace({brain:true,deals:'all'});
    const installer = await workspaceInstaller(config);
    check((await zipEntries(await installer.arrayBuffer(),n=>n==='location.json')).length===1,'Installer');
    await moveDeal(id,'diligence');
    await ask('connector');
    await stopWorkspace(config.id);
    await ask('reload');
    return;
  }
  if (await ask('phase') === 1) {
    document.querySelector('#share-branches').click();
    return;
  }
  const deals = await loadDeals();
  check(deals[0]?.stage === 'diligence' && deals[0]?.notes[0].url === 'https://example.org/', 'Relaunch');
  try {
    await native('commit',{json:'{}',revision:'stale',archive:''});
    throw Error('A stale edit was accepted.');
  } catch (e) { check(String(e).includes('Workspace changed'), 'Stale edit protection'); }
  const previous = await readBackup(decode(await ask('latest')));
  check(previous.deals[0].stage === 'diligence','Automatic backup');
  await action({kind:'brain'});
  await action({kind:'capture',text:'A selection'});
  check(document.querySelector('#n-text').value === 'A selection','Capture');
  document.querySelector('#sheet dialog .row button:last-child').click();
  const draft = {items:[{id:'one',title:'Note',text:'Text',group:'Research',quote:'Quote',url:'https://example.org/',date:'2026-01-01'}],edges:[]};
  const {blob,name} = branchDownload(draft);
  check((await readBranch(blob)).items.length===1,'Branch file');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await action({kind:'open',name,data:btoa(String.fromCharCode(...bytes))});
  await new Promise(resolve=>setTimeout(resolve,200));
  check(document.querySelector('#sheet').textContent.includes('Add to Brain'),'Branch review');
  document.querySelector('#sheet dialog button.primary').click();
  await new Promise(resolve=>setTimeout(resolve,250));
  check(Object.values((await load()).files).some(f=>f.sharedKey),'Branch import');
  const send = request => native('check',{phase:'browser',request});
  const catalog = await send({op:'catalog'});
  check(catalog.deals?.[0]?.name==='Test company' && !JSON.stringify(catalog).includes('Proof'), 'Mac destinations');
  const quote = {op:'save',id:'test-quote',parent:'company.md',peers:[],topicName:'Research',
    details:{title:'Browser quote',text:'Quote test content',url:'https://example.org/quote',type:'note'}};
  const receipt = await send(quote);
  check(receipt.path,receipt.error || 'Quote save');
  check((await send(quote)).path===receipt.path, 'Duplicate');
  const after = await load();
  check(after.files[receipt.path].text.includes('https://example.org/quote') &&
    Object.keys(after.files).filter(p=>p.startsWith('notes/browser-quote')).length===1 &&
    after.branches.some(([a,b])=>a===receipt.path && b==='company.md'), 'Parent and URL');
  const page = {...quote,id:'test-page',parent:'',details:{...quote.details,wholePage:true,title:'Full page',text:'A'.repeat(7000)+' last paragraph'}};
  const saved = await send(page);
  check((await load()).files[saved.path].text.includes('last paragraph'),'Full page');
  const deal = {...page,id:'test-deal',dealId:deals[0].id,parent:'@deals/'+deals[0].id+'/test-company.md'};
  check((await send(deal)).path && (await send(deal)).path && (await loadDeals())[0].notes.length===2, 'Deal capture');
  check((await send({...quote,id:'invalid',parent:'removed.md'})).error==='missing_dot','Stale parent');
  const input = await ask('backup');
  const data = input ? decode(input) : await backupBlob(await snapshot()).arrayBuffer();
  const restored = await readBackup(data);
  check(restored.deals,'Full backup');
  await restoreBackup(restored,await snapshot());
  const again = await readBackup(await backupBlob(await snapshot()).arrayBuffer());
  check(JSON.stringify(again.deals) === JSON.stringify(restored.deals),'Deal round trip');
  check(Object.keys(again.brain.files).length === Object.keys(restored.brain.files).length,'Page count');
  for (const [path,file] of Object.entries(restored.brain.files)) check(again.brain.files[path].text === file.text,'Page text changed');
  check(JSON.stringify(again.brain.branches)===JSON.stringify(restored.brain.branches),'Branches');
  check(JSON.stringify(again.brain.connections)===JSON.stringify(restored.brain.connections),'Links');
  const sourceCount = again.deals.reduce((n,d)=>n+d.notes.length,0);
  await native('check',{phase:'finish',result:'WebKit, native quote/page/deal captures and retries, persistence, pipeline, Claude, .kobo, backups. Restored ' +
    Object.keys(again.brain.files).length + ' pages, ' + again.deals.length + ' deal(s), ' + sourceCount + ' source(s). Scan findings: ' + restored.found.length});
}
