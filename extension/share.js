import { connectWorkspace } from './lib/workspace-store.js';
await connectWorkspace();
import { reviewBranch } from './lib/branch-import.js';
import { branchDownload } from './lib/branch-file.js';
import { branchPicker } from './lib/branch-picker.js';
import { load, sourceURL } from './lib/brain.js';
import { dealIndex } from './lib/deal-wiki.js';
import { loadDeals } from './lib/deals.js';
import { el, download } from './lib/ui.js';
import { wordmark } from './lib/mark.js';
import { draftPrefix, catalog, descendants, snapshot, groups } from './lib/share.js';
import { mapView, number, drawCard, color } from './lib/share-art.js';

const $ = selector => document.querySelector(selector);
const dialog = $('dialog');
const paper = $('#paper');
const button = (text, onclick, style = '') => el('button', { type:'button', text, onclick, class: style });
const label = text => el('span', { class: 'label', text });
const count = (n, item) => n + ' ' + item + (n === 1 ? '' : 's');
const date = value => value && /^\d{4}-\d\d-\d\d$/.test(value)
  ? new Date(value + 'T12:00Z').toLocaleDateString('en-GB',{day:'numeric', month:'short',year:'numeric',timeZone:'UTC'}) : '';
const read = id => JSON.parse(localStorage.getItem(draftPrefix + id));
let draft, active, mode = 'desktop';

function modal(title, content, ...buttons) {
  const close = button('×', () => dialog.close());
  close.setAttribute('aria-label','Close');
  dialog.replaceChildren(el('header', {}, el('h2',{id:'dialog-title',text:title}),close),
    content, el('footer',{},...buttons));
  if (!dialog.open) dialog.showModal();
  content.scrollTop = 0;
  (content.querySelector('input, button') || close).focus();
}

function show(next) {
  draft = next;
  active = draft?.items[0];
  $('#welcome').hidden = !!draft;
  $('.modes').hidden = $('#export-branch').hidden = $('#edit').hidden = !draft;
  history.replaceState(null,'', draft ? '#draft=' + draft.id : 'share.html');
  $('#status').textContent = draft ? 'Local draft' : 'Local preview';
  document.title = draft ? draft.title + ' · KOBO' : 'Share · KOBO Brain';
  dialog.close();
  switchMode('desktop');
}

function save(next) {
  try {
    localStorage.setItem(draftPrefix + next.id, JSON.stringify(next));
  } catch {
    const error = el('p',{role:'alert',text:'Couldn’t save locally. Free up browser storage and try again.'});
    dialog.querySelector('footer').replaceChildren(error);
    return;
  }
  show(next);
}

function drafts() {
  const box = el('div', {class:'scroll'});
  const entries = Object.keys(localStorage).filter(key => key.startsWith(draftPrefix))
    .map(key => JSON.parse(localStorage.getItem(key))).sort((a,b) => b.created.localeCompare(a.created));
  box.append(el('p',{text:'Drafts stay in this browser, separate from your Brain backup.'}));
  for (const entry of entries) {
    const remove = button('Delete', () => {
      if (!confirm('Delete this local draft? Your original notes will stay in the Brain.')) return;
      localStorage.removeItem(draftPrefix + entry.id);
      if (draft?.id === entry.id) show(null);
      drafts();
    },'remove');
    box.append(el('div', {class:'saved'}, button(entry.title,() => show(entry)),remove));
  }
  if (!entries.length) box.append(el('p',{text:'No drafts yet.'}));
  modal('Local drafts', box, button('New page',() => choose(null),'primary'));
}

async function choose(previous, initial) {
  const data = catalog(await load(), dealIndex(await loadDeals()));
  const selected = new Set(previous?.items.map(i => i.path || i.id) || []);
  if (initial && data.rows.has(initial)) {
    for (const key of descendants(data.rows,initial)) selected.add(key);
  }
  const rows = new Map();
  for (const item of previous?.items || []) {
    const key = item.path || item.id;
    if (!data.rows.has(key)) rows.set(key,{title:item.group + ' · ' + item.title,depth:0,kids:[]});
  }
  for (const [path,row] of data.rows) rows.set(path,row);
  const search = el('input',{type:'search',placeholder:'Find a dot or deal','aria-label':'Find a dot or deal'});
  const list = el('div',{class:'scroll dots'});
  const proceed = button('Continue',() => edit(snapshot(data,selected,previous)), 'primary');
  const total = el('span',{role:'status'});
  const selectedOnly = button('Selected only', () => {
    selectedOnly.setAttribute('aria-pressed',selectedOnly.getAttribute('aria-pressed') !== 'true');
    search.oninput();
  });
  selectedOnly.setAttribute('aria-pressed','false');
  const inputs = new Map();
  function update() {
    total.textContent = count(selected.size,'dot') + ' selected';
    proceed.disabled = !selected.size;
    for (const [path, input] of inputs) input.checked = selected.has(path);
    if (selectedOnly.getAttribute('aria-pressed') === 'true') search.oninput();
  }
  for (const [path,row] of rows) {
    const check = el('input',{type:'checkbox',onchange:() => {
      for (const key of descendants(rows,path)) {
        if (check.checked) selected.add(key); else selected.delete(key);
      }
      update();
    }});
    inputs.set(path,check);
    const line = el('label',{},check,el('span',{text:row.title}),row.kids.length ? label('Branch') : null);
    line.style.paddingLeft = Math.min(row.depth,6) * 15 + 'px';
    list.append(line);
  }
  const empty = el('p',{text:rows.size ? 'No matching dots.' : 'Add a dot in Brain to get started.'});
  list.append(empty);
  empty.hidden = !!rows.size;
  search.oninput = () => {
    let matches = 0;
    for (const [key,input] of inputs) {
      input.parentElement.hidden = (selectedOnly.getAttribute('aria-pressed') === 'true' && !selected.has(key)) ||
        !rows.get(key).title.toLowerCase().includes(search.value.trim().toLowerCase());
      if (!input.parentElement.hidden) matches++;
    }
    empty.hidden = matches > 0;
  };
  update();
  const panel = el('div',{class:'picker'},el('p',{text:'Choosing a branch selects its children. Uncheck any dot to leave it out.'}),search,list);
  modal('Choose dots',panel,total,selectedOnly,proceed);
}

function edit(next) {
  const form = el('form',{class:'scroll editor'});
  function field(obj,key,name,max,lines=0) {
    const input = el(lines ? 'textarea' : 'input',{ maxlength:max, oninput:() => {
      obj[key] = input.value.trim();
      input.setCustomValidity('');
    }});
    if (lines) input.rows = lines;
    if (key === 'title') input.required = true;
    input.value = obj[key] || '';
    input.addEventListener('change',() => {
      if (key === 'url' && obj[key] && !sourceURL(obj[key])) input.setCustomValidity('Enter an http or https link.');
      if (key === 'title' && !obj[key]) input.setCustomValidity('Enter a title.');
    });
    return el('label',{},name,input);
  }
  form.append(field(next,'title','Headline',120),field(next,'intro','Introduction',600,3),field(next,'author','Byline',80),
    el('div',{class:'saved'},el('h3',{text:count(next.items.length,'dot')}),button('Change selection',() => choose(next))),
    el('p',{text:'Edit the highlights and check each source before sharing. Only this copy changes.'}));
  for (const [i,item] of next.items.entries()) {
    const summary = el('summary',{text:number(i+1) + '   ' + item.title});
    const title = field(item,'title','Note title',160);
    title.oninput = () => { summary.textContent = number(i+1) + '   ' + item.title; };
    form.append(el('details',{},summary,title,field(item,'group','Branch label',100),
      field(item,'text','Highlight',1400,4),field(item,'quote','Source excerpt',600,3),
      field(item,'url','Source URL',2048),field(item,'date','Source date (YYYY-MM-DD)',10)));
  }
  form.addEventListener('invalid',e => { if (e.target.closest('details')) e.target.closest('details').open = true; },true);
  form.onsubmit = e => {
    e.preventDefault();
    for (const item of next.items) item.url = sourceURL(item.url);
    save(next);
  };
  modal('Edit page',form,button('Cancel',() => dialog.close()),button('Save preview',() => form.requestSubmit(),'primary'));
}

function source(item) {
  const url = sourceURL(item.url);
  if (!url) return null;
  return el('a',{href:url,target:'_blank',rel:'noopener noreferrer',
    text:new URL(url).hostname.replace(/^www\./,'') + (date(item.date) ? ' · ' + date(item.date) : '') + ' ↗'});
}

function render() {
  const { items, title, author, intro, edges, created } = draft;
  const grouped = groups(items);
  const links = items.filter(item => sourceURL(item.url));
  const sources = new Set(links.map(item => item.url));
  const hero = el('section',{class:'hero'});
  const nav = el('nav',{'aria-label':'Research notes'});
  const detail = el('section',{class:'detail',tabindex:'-1','aria-live':'polite'});
  const points = new Map();
  function pick(item, jump = true) {
    active = item;
    const adjacent = new Set(edges.flatMap(([a,b]) => a === item.id ? [b] : b === item.id ? [a] : []));
    const related = items.filter(other => adjacent.has(other.id));
    for (const [point, btn] of points) btn.setAttribute('aria-pressed',point === item);
    const map = mapView(draft,active,pick);
    hero.querySelector('.map')?.remove();
    hero.append(map);
    detail.replaceChildren(...[label(number(items.indexOf(item)+1) + '  /  ' + (item.group || 'Notes')),
      el('h2',{text:item.title}),item.text ? el('p',{text:item.text}) : null,
      item.quote ? el('blockquote',{text:item.quote}) : null,source(item),
      related.length ? el('div',{class:'related'},label('Linked notes'),
        ...related.map(other => button(number(items.indexOf(other)+1) + '  ' + other.title + '  →',() => pick(other)))) : null].filter(Boolean));
    if (jump) {
      detail.focus({preventScroll:true});
      const rect = detail.getBoundingClientRect();
      if (rect.top < 74 || rect.bottom > innerHeight) detail.scrollIntoView({block:'start'});
    }
  }
  hero.append(el('div',{class:'lead'},label('Research notes  /  ' + date(created)),
    el('h1',{text:title}),intro ? el('p',{text:intro}) : null,
    el('div',{class:'byline'}, author ? el('strong',{text:author}) : null,
      el('span',{text:count(items.length,'dot') + '  ·  ' + count(sources.size,'source')}))));
  for (const [i,[name,notes]] of grouped.entries()) {
    const group = el('div',{class:'branch'},label(name));
    group.style.setProperty('--accent',color(i));
    for (const item of notes) {
      const row = button('',() => pick(item));
      row.append(label(number(items.indexOf(item)+1)),el('span',{text:item.title}));
      points.set(item,row);
      group.append(row);
    }
    nav.append(group);
  }
  pick(active,false);
  const references = el('section',{class:'sources'},label('Sources'));
  for (const item of links) references.append(el('div',{},button(number(items.indexOf(item)+1) + '  ' + item.title,() => pick(item)),source(item)));
  paper.replaceChildren(...[hero,el('div',{class:'reading'},nav,detail),links.length ? references : null,
    el('footer',{},'Made with ',wordmark())].filter(Boolean));
}

async function switchMode(next) {
  mode = next;
  for (const btn of document.querySelectorAll('[data-mode]')) btn.setAttribute('aria-pressed',btn.dataset.mode === mode);
  paper.hidden = !draft || mode === 'card';
  $('#social').hidden = !draft || mode !== 'card';
  paper.classList.toggle('mobile',mode === 'mobile');
  if (draft && mode === 'card') {
    $('#download').disabled = true;
    await drawCard($('#social canvas'),draft);
    $('#download').disabled = false;
  } else if (draft) render();
  window.scrollTo(0,0);
}

function exportBranches() {
  const {panel,selected} = branchPicker(draft.items);
  const byline = el('input',{type:'checkbox'});
  byline.checked = !!draft.author;
  const intro = el('p',{text:'Only selected dots, their excerpts, sources and links are included. Anyone with the file can read it.'});
  const summary = el('span',{class:'branch-summary',role:'status'});
  const error = el('span',{class:'branch-summary',role:'alert'});
  const createFile = () => branchDownload({...draft,author:byline.checked ? draft.author : ''},selected);
  const preview = button('Preview import',async () => {
    try {
      const file = createFile();
      await reviewBranch(new File([file.blob],file.name),$('#import-preview'),saved => {
        location.assign('brain.html#brain?at=' + encodeURIComponent(saved.result.focus));
      });
    } catch (e) { error.textContent = e.message; }
  });
  const submit = button('Download .kobo',() => {
    try {
      const file = createFile();
      download(file.blob,file.name);
      dialog.close();
    } catch (e) { error.textContent = e.message; }
  },'primary');
  function update() {
    preview.disabled = submit.disabled = !selected.size;
    summary.textContent = count(selected.size,'dot') + ' selected';
    error.textContent = '';
  }
  panel.addEventListener('selection',update);
  update();
  modal('Export branches',el('div',{class:'scroll export-options'},intro,panel,
    draft.author ? el('label',{},byline,'Include byline · ' + draft.author) : null,error),summary,preview,submit);
}

$('#export-branch').onclick = exportBranches;
$('#brand a').append(wordmark());
$('#drafts').onclick = drafts;
$('#start').onclick = () => choose(null);
$('#edit').onclick = () => edit(structuredClone(draft));
for (const btn of document.querySelectorAll('[data-mode]')) btn.onclick = () => switchMode(btn.dataset.mode);
$('#download').onclick = () => $('#social canvas').toBlob(blob => download(blob,'kobo-research.png'));

await Promise.all([document.fonts.load('700 22px "Space Grotesk"'),document.fonts.load('600 14px Inter'),document.fonts.load('400 14px "JetBrains Mono"')]);
const params = new URLSearchParams(location.hash.slice(1));
const saved = params.get('draft') && read(params.get('draft'));
show(saved || null);
if (!saved) {
  if (!params.has('at') && Object.keys(localStorage).some(k => k.startsWith(draftPrefix))) drafts();
  else await choose(null,params.get('at'));
}
