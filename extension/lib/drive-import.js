import * as B from './brain.js';
import { inspect, record } from './trust.js';
import { readDocx, scanFolder } from './folder.js';
import { el, sheet } from './ui.js';
import { usingMac, readFromMac } from './workspace-store.js';

const subjects = [
  ['Finance', /\b(budget|forecast|invoice|revenue|runway|finance|financials?|buchhaltung|rechnung)\b/i],
  ['Product', /\b(product|roadmap|ux|prototype|onboarding|produkt)\b/i],
  ['Research', /\b(research|study|studie|interviews?|analysis|analyse)\b/i],
  ['Engineering', /\b(engineering|architecture|api|infrastructure|entwicklung)\b/i],
  ['Legal', /\b(contract|nda|legal|agreement|vertrag)\b/i],
  ['People', /\b(hiring|recruiting|payroll|team|people|personalwesen)\b/i],
  ['Sales', /\b(sales|pipeline|vertrieb|prospects?)\b/i],
  ['Marketing', /\b(campaign|marketing|content plan|kampagne)\b/i],
  ['Deals', /\b(pitch deck|deal memo|term sheet|due diligence)\b/i],
];
const key = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const source = id => 'https://drive.google.com/open?id=' + id;
const options = brain => Object.keys(brain.files).filter(p => p !== 'README.md')
  .map(path => ({ path, name: B.titleOf(brain, path) })).sort((a,b) => a.name.localeCompare(b.name));
const known = brain => new Set(Object.values(brain.files).map(f => f.driveId).filter(Boolean));

function suggest(item, dots) {
  const title = ' ' + key(item.name) + ' ';
  const matches = dots.filter(d => !d.path.startsWith('documents/') && key(d.name).length >= 3 &&
    title.includes(' ' + key(d.name) + ' ')).sort((a,b) => b.name.length - a.name.length);
  if (matches.length && matches[0].name.length !== matches[1]?.name.length) return matches[0].path;
  const branch = (subjects.find(([,re]) => re.test(item.name)) ||
    subjects.find(([,re]) => re.test(item.text.slice(0,2000))))?.[0] || 'Google Drive';
  const exact = dots.filter(d => key(d.name) === key(branch));
  return exact.length === 1 ? exact[0].path : '+' + branch;
}

async function prepare(file, seen) {
  const {id, modified, firstSheet} = file;
  const title = inspect(file.name || '').text.replace(/[\[\]\s]+/g,' ').trim().slice(0,120) || 'Untitled';
  const row = {name:title, id, firstSheet, modified:modified?.slice(0,10)};
  if (!/^[\w-]{1,200}$/.test(id || '')) return {name:title,error:'Missing file ID'};
  if (file.error) return {...row,error:file.error};
  if (seen.has(id)) return {...row,error:'Already in your Brain'};
  seen.add(id);
  try {
    const {text,hidden} = file.docx ? await readDocx(Uint8Array.from(atob(file.docx), c => c.charCodeAt(0)).buffer) : {text:file.body};
    if (!text?.trim()) return {...row,error:'No readable text'};
    const scan = inspect(text,{hidden});
    return {...row, text:scan.text, removed:scan.findings.length, error:scan.text.trim() ? '' : 'No text after checks'};
  } catch { return {...row,error:'Couldn’t read this file'}; }
}

function uniquePath(brain, folder, name) {
  const base = folder + '/' + B.slug(name).slice(0,55);
  let path = base + '.md';
  for (let n = 2; Object.hasOwn(brain.files,path); n++) path = base + '-' + n + '.md';
  return path;
}

export function addDriveFiles(brain, items) {
  const seen = known(brain);
  const created = new Map();
  const scan = {id:crypto.randomUUID(), name:'Google Drive', at:Date.now()};
  const branches = new Map(brain.branches);
  let focus;
  for (const item of items) {
    if (item.id && seen.has(item.id)) throw Error('A file was already imported. Reopen Drive to refresh the list.');
    if (item.id) seen.add(item.id);
    let parent = item.parent;
    if (parent.startsWith('+')) {
      const title = parent.slice(1);
      if (!created.has(title)) {
        const path = uniquePath(brain,'drive',title);
        B.setText(brain,path,'# ' + title + '\n','drive');
        created.set(title,path);
      }
      parent = created.get(title);
    }
    if (!brain.files[parent]) throw Error('A branch was removed. Choose another branch.');
    const title = item.name.replace(/\.(txt|md|docx|pdf|csv|markdown|html?)$/i,'') || item.name;
    const path = uniquePath(brain,'documents',title);
    const origin = ['Google Drive',item.firstSheet && 'first sheet',item.modified && 'modified ' + item.modified].filter(Boolean).join(' · ');
    const body = item.text.slice(0,60000).replace(/\[\[|\]\]/g,'').replace(/^Source URL:/gm,'Quoted URL:');
    const text = ['# ' + title, '', '[document: ' + origin + ']' + B.scanTag({removed:item.removed}),
      ...(item.id ? ['Source URL: ' + source(item.id)] : []), '', body, item.text.length > 60000 ? '\n[Excerpt · first 60,000 characters]' : ''].join('\n');
    B.setText(brain,path,text,'drive');
    B.noteRemoved(brain,path,item.removed);
    if (item.id) brain.files[path].driveId = item.id;
    brain.files[path].folderScan = {...scan, relativePath:item.name};
    branches.set(path,parent);
    focus ||= path;
  }
  brain.branches = [...branches];
  return {focus,count:items.length};
}

function review(overlay,brain,rows,done) {
  const dots = options(brain);
  const choices = rows.filter(r => !r.error);
  const list = el('div',{class:'drive-review'});
  const info = el('p',{class:'error',role:'status'});
  const proposed = new Set(choices.map(item => suggest(item,dots)).filter(p => p.startsWith('+')));
  for (const item of rows) {
    const name = el('strong',{text:item.name});
    const details = el('div',{class:'drive-file'},name);
    const row = el('div',{class:'drive-row'},details);
    list.append(row);
    if (item.error) { details.append(el('span',{class:'muted',text:item.error})); continue; }
    const check = el('input',{type:'checkbox',checked:'','aria-label':'Import ' + item.name});
    const select = el('select',{'aria-label':'Branch for ' + item.name},
      ...[...proposed].map(value => el('option',{value,text:value.slice(1) + ' (new)'})),
      ...dots.map(d => el('option',{value:d.path,text:d.name + (dots.filter(o => o.name === d.name).length > 1 ? ' · ' + d.path : '')})));
    select.value = suggest(item,dots);
    const flags = [item.modified, item.firstSheet && 'First sheet only', item.text.length > 60000 && 'First 60,000 characters',
      item.removed && item.removed + ' flagged items removed'].filter(Boolean);
    if (flags.length) details.append(el('span',{class:'muted',text:flags.join(' · ')}));
    details.append(el('details',{},el('summary',{text:'Preview'}),el('p',{text:item.text.slice(0,60000)})));
    row.prepend(check);
    row.append(select);
    item.check = check;
    item.select = select;
    check.onchange = () => { select.disabled = !check.checked; refresh(); };
    select.onchange = refresh;
  }
  const picked = () => choices.filter(r => r.check.checked).map(r => ({...r,parent:r.select.value}));
  const close = sheet(overlay,{modal:true,title:'Review Drive files',
    intro:'Choose a branch for each copy. Later edits in Drive stay in Drive.',
    body:[list,info],actions:[...(choices.length ? [{label:'Add to Brain',primary:true,run:save}] : []),
      {label:choices.length ? 'Cancel' : 'Done',run:close => close()}]});
  const dialog = overlay.querySelector('dialog');
  const button = dialog.querySelector('button.primary');
  function refresh() {
    if (!button) return;
    const selected = picked();
    const extra = new Set(selected.map(r => r.parent).filter(p => p.startsWith('+'))).size;
    const full = Math.max(1,Object.keys(brain.files).length) + selected.length + extra > B.MAX_FILES;
    button.disabled = full || !selected.length;
    button.textContent = 'Add ' + selected.length + (selected.length === 1 ? ' file' : ' files') + ' to Brain';
    info.textContent = full ? 'Choose fewer files. Each new branch also needs a free dot.' : '';
  }
  refresh();
  async function save() {
    const selected = picked();
    const prevent = e => { e.preventDefault(); e.stopImmediatePropagation(); };
    dialog.addEventListener('cancel',prevent,true);
    list.inert = true;
    dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
    let saved;
    try { saved = await B.changeBrain(next => addDriveFiles(next,selected)); }
    catch (e) {
      list.inert = false;
      dialog.removeEventListener('cancel',prevent,true);
      dialog.querySelectorAll('button').forEach(b=>b.disabled=false);
      info.textContent = e.message === 'brain_full' ? 'Brain full. Choose fewer files.' : e.message;
      return;
    }
    close();
    done(saved);
    record({source:'Google Drive',title:'Drive import',found:selected.reduce((n,r)=>n+r.removed,0),
      decision:'Imported ' + selected.length}).catch(()=>{});
  }
}

export async function importDrive(overlay,brain,done) {
  if (!globalThis.koboMac && !usingMac()) {
    const mac = navigator.userAgent.includes('Macintosh');
    const input = el('input',{type:'file',multiple:'',accept:'.docx,.txt,.md,.html',hidden:''});
    const close = sheet(overlay,{modal:true,title:'Import from Google Drive',
      intro:mac ? 'Connect the KOBO Mac app to choose files directly from Drive. Or choose downloaded documents.' :
        'Download documents from Drive as Word, text or Markdown, then choose the files here.',
      body:[input,el('a',{href:'https://drive.google.com/',target:'_blank',rel:'noopener noreferrer',class:'quiet',text:'Open Google Drive ↗'})],
      actions:[...(mac ? [{label:'Connect Mac',primary:true,run:shut=>{shut();document.getElementById('mac-toggle').click();}}] : []),
        {label:'Choose downloads',run:()=>input.click()},{label:'Cancel',run:shut=>shut()}]});
    input.onchange = async () => {
      const files = [...input.files];
      if (!files.length) return;
      const {items} = await scanFolder(files.map(f=>({name:f.name,path:f.name,get:()=>f})));
      if (!input.isConnected) return;
      close();
      review(overlay,brain,items.map(r=>({name:inspect(r.name).text.replace(/[\[\]\s]+/g,' ').slice(0,120) || 'Untitled',
        text:r.inspection?.text,removed:r.inspection?.findings.length,error:r.text?.trim() ? '' : 'No readable text'})),done);
    };
    return;
  }
  const controller = new AbortController();
  const status = el('p',{role:'status',text:'Sign in with an invited Google account. Choose up to 25 files, allow Google to reopen KOBO Brain and return here.'});
  const close = sheet(overlay,{modal:true,title:'Google Drive',body:[status,
    el('p',{class:'muted',text:'Docs, Word, PDF, Slides, Sheets (first sheet), CSV or text. Up to 5 MB each and 16 MB total.'})],
    actions:[{label:'Cancel',run:shut=>{controller.abort();shut();}}]});
  const dialog = overlay.querySelector('dialog');
  dialog.addEventListener('cancel',()=>controller.abort());
  controller.signal.addEventListener('abort',()=>globalThis.koboMac?.cancelDrive());
  try {
    const result = globalThis.koboMac ? await koboMac.pickDrive() : await readFromMac('pickDrive',controller.signal);
    if (controller.signal.aborted || !dialog.isConnected) return;
    if (result.cancelled) return close();
    if (result.error || !result.files) throw Error(result.error || 'Update KOBO Brain on your Mac to import from Drive.');
    status.textContent = 'Checking files…';
    const rows = [], seen = known(brain);
    for (const file of result.files) {
      if (controller.signal.aborted) return;
      rows.push(await prepare(file,seen));
    }
    if (!dialog.isConnected) return;
    close();
    if (rows.length) review(overlay,brain,rows,done);
  } catch (e) {
    status.textContent = e.message;
    dialog.querySelector('button').textContent = 'Close';
  }
}
