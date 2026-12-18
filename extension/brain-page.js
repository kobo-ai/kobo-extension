import { connectWorkspace, workspace, usingMac } from './lib/workspace-store.js';
import { setupMacCapture, macRequest } from './lib/mac-capture.js';
import { reviewBranch } from './lib/branch-import.js';
import { pickDots } from './lib/dot-picker.js';
import { connectDots, dotMap, moveDot, neighbors } from './lib/dot-links.js';
import { confirmPageRemoval, scannedFolders } from './lib/page-removal.js';
import { downloadBackup, readBackup, restoreBackup, snapshot } from './lib/backup.js';
import { dealPath, dealIndex, drawBrainGraph, graphSummary } from './lib/deal-wiki.js';
import { DEALS_KEY, currentStage, stageSummary, loadDeals, readDeals } from './lib/deals.js';
import { setupDealReview } from './lib/deal-review.js';
import { setupOnboarding } from './lib/onboarding.js';
import { brainSidebar, exportPages } from './lib/brain-sidebar.js';
import { importDrive } from './lib/drive-import.js';
import { setupDrive } from './lib/drive-ui.js';
// KOBO Brain page: the same Markdown files as a graph (Brain), as readable pages (Wiki), and scanned imports.
import { setupClaude } from './lib/workspace-ui.js';
import * as B from './lib/brain.js';
import * as T from './lib/trust.js';
import * as F from './lib/folder.js';
import { Graph } from './lib/graph.js';
import { wordmark } from './lib/mark.js';
import { categoryPicker, el, renderFile, download, when, sheet } from './lib/ui.js';
import { playScan, settle, findingList } from './lib/scanview.js';

// Where "Feedback" sends the user's own e-mail. The extension itself sends nothing.
const FEEDBACK_TO = 'team@kobonow.com';
await connectWorkspace();
const VERSION = chrome.runtime.getManifest().version;
const $ = (id) => document.getElementById(id);
const pref = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* optional */ } } };

let brain = { files: {}, company: '' };
let view = 'brain';
const dealReview = setupDealReview($('deals'), $('sheet'), () => brain, {
  openPage: openWiki,
  selectDeal(mode) {
    const deal = dealReview.currentDeal();
    open = deal ? dealPath(deal) : null;
    graph.select(open);
    sidebar();
    setView('deals', mode);
  },
  showBrain: showOnGraph,
  sourcePage: () => dealGraph.pages.get(open)?.note ? dealGraph.pages.get(open) : null,
});
let dealGraph = dealIndex([]);
let open = null;
let editing = false;
let entries = [];
let selectedDots = null;
let connectedDots = new Set();
const graph = new Graph($('graph'), { labels: true, onMove: movePoint, onOpen(path) {
  if (!selectedDots) return showOnGraph(path === 'README.md' ? null : path);
  if (!graph.nodes.has(path) || connectedDots.has(path)) return;
  if (selectedDots.has(path)) selectedDots.delete(path);
  else selectedDots.add(path);
  paintTopicSelection();
} });
const toolbar = document.querySelector('.stage-top');
new ResizeObserver(() => requestAnimationFrame(() => {
  $('stage').style.setProperty('--toolbar-height', toolbar.offsetHeight + 'px');
})).observe(toolbar);
const brand = wordmark(); $('brand').append(brand);
const fail = (message) => { $('error').textContent = message || ''; $('error').hidden = !message; };
const paths = () => Object.keys(brain.files);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
function blink() { graph.blink(); brand.classList.remove('blink-now'); void brand.offsetWidth; brand.classList.add('blink-now'); setTimeout(() => brand.classList.remove('blink-now'), 700); }

// ---- drawing ---------------------------------------------------------
function setView(next, mode = 'push') {
  if (next !== 'brain' && selectedDots) endTopicSelection();
  let route = next;
  if (next === 'wiki' && open) route = encodeURI(open);
  if (next === 'brain' && open) route = 'brain?at=' + encodeURIComponent(open);
  const dealId = next === 'deals' && dealReview.currentDeal()?.id;
  if (next === 'deals' && dealGraph.pages.get(open)?.note) route = encodeURI(open);
  else if (dealId) {
    const params = new URLSearchParams({ id: dealId });
    if (dealReview.stageId()) params.set('stage', dealReview.stageId());
    route = 'deals?' + params;
  }
  if (location.hash !== '#' + route) {
    history[mode === 'replace' ? 'replaceState' : 'pushState'](null, '', '#' + route);
  }
  $('stage').dataset.view = next;
  $('library-menu').setAttribute('aria-expanded', 'false');
  view = next; pref.set('kobo.view', next);
  for (const tab of document.querySelectorAll('.seg button')) {
    tab.setAttribute('aria-selected', String(tab.dataset.view === (view === 'import' ? 'brain' : view)));
    tab.tabIndex = tab.dataset.view === (view === 'import' ? 'brain' : view) ? 0 : -1;
  }
  sidebar();
  $('graph').hidden = view !== 'brain'; $('wiki').hidden = view !== 'wiki'; $('trust').hidden = view !== 'import';
  $('tools-brain').hidden = view !== 'brain'; $('tools-wiki').hidden = view !== 'wiki' || !open;
  $('deals').hidden = view !== 'deals';
  $('stats').hidden = view !== 'brain';
  $('welcome').hidden = ['deals', 'import'].includes(view) || paths().length > 0 || dealGraph.deals > 0 || !$('kickoff').hidden;
  if (view === 'deals') dealReview.render();
  if (view === 'wiki') renderWiki();
  if (view === 'import') renderImport();
}

function sidebar() {
  const list = $('files'); list.replaceChildren();
  const query = $('search').value.trim().toLowerCase();
  if (!query && (view === 'brain' || view === 'import')) {
    brainSidebar(list, brain, dealGraph, open, {
      select: showOnGraph, open: openWiki, add: newNote, edit: editPoint, remove: reviewRemoval, link: linkPoint,
      editSource: dealReview.editSource, removeSource: dealReview.removeSource,
    });
    return;
  }
  const navigate = path => ['brain', 'import'].includes(view) ? showOnGraph(path) : openWiki(path);
  const badge = (path) => { const s = B.trust(brain.files[path]); return el('i', { class: 'st ' + s, title: s === 'scanned' ? 'Scanned' : s === 'cleaned' ? 'Hidden text was removed' : 'Not scanned yet' }); };
  const row = (path, label, meta, cls = '') => el('li', {}, el('button', { class: `file-row ${cls}${path === open ? ' is-open' : ''}`, type: 'button', 'aria-current': path === open ? 'page' : 'false', onclick: () => navigate(path) },
    el('b', {}, label, badge(path)), meta ? el('span', { text: meta }) : null));
  let visibleDeals = 0;
  for (const [path, page] of dealGraph.pages) {
    const { deal, note } = page;
    if (note) {
      if (query && [note.title, note.text, note.url].some(text => text?.toLowerCase().includes(query))) {
        visibleDeals++;
        list.append(el('li', {}, el('button', { type: 'button', class: 'file-row col' + (path === open ? ' is-open' : ''), 'aria-current': path === open ? 'page' : 'false', onclick: () => navigate(path) },
          el('b', { text: note.title }), el('span', { text: deal.name + ' · ' + page.ref }))));
      }
      continue;
    }
    if (query && !(deal.name + ' ' + stageSummary(deal)).toLowerCase().includes(query)) continue;
    visibleDeals++;
    list.append(el('li', {}, el('button', { type: 'button', class: 'file-row' + (path === open ? ' is-open' : ''), 'aria-current': path === open ? 'page' : 'false', onclick: () => navigate(path) },
      el('b', { text: deal.name }), el('span', { text: currentStage(deal).name }))));
  }
  if (query) {
    const hits = paths().filter(p => (p !== 'README.md' || view === 'wiki') && (p.toLowerCase().includes(query) || brain.files[p].text.toLowerCase().includes(query))).slice(0, 40);
    if (!hits.length && !visibleDeals) list.append(el('li', { class: 'muted' }, 'Nothing found. ',
      el('button', { type: 'button', class: 'quiet', text: 'Clear search', onclick: () => {
        $('search').value = ''; sidebar(); $('search').focus();
      } })));
    for (const p of hits) {
      const text = brain.files[p].text; const at = text.toLowerCase().indexOf(query);
      const snip = at < 0 ? '' : text.slice(Math.max(0, at - 30), at + 60).replace(/\s+/g, ' ').replace(/\[\[|\]\]/g, '');
      list.append(el('li', {}, el('button', { class: 'file-row col' + (p === open ? ' is-open' : ''), type: 'button', onclick: () => navigate(p) }, el('b', { text: B.titleOf(brain, p) }), el('span', { class: 'snip', text: (p.includes('/') ? p.split('/')[0] + '/ · ' : '') + (snip ? '…' + snip + '…' : '') }))));
    }
    return;
  }
  if (view !== 'wiki') return;
  if ('README.md' in brain.files) list.append(row('README.md', 'README.md', 'index'));
  const folders = Object.create(null);
  for (const p of paths().filter((p) => p.includes('/')).sort()) (folders[p.split('/')[0]] ||= []).push(p);
  for (const [name, items] of Object.entries(folders)) {
    const box = el('details', {}, el('summary', {}, el('div', { class: 'file-row' }, el('b', { text: name + '/' }), el('span', { text: String(items.length) }))));
    box.open = pref.get('kobo.fold.' + name, items.length <= 6 ? '1' : '0') === '1' || items.includes(open);
    box.addEventListener('toggle', () => pref.set('kobo.fold.' + name, box.open ? '1' : '0'));
    const inner = el('ul', { class: 'files', style: 'overflow:visible' });
    for (const p of items) inner.append(row(p, B.display(p), '', 'sub'));
    box.append(inner); list.append(el('li', {}, box));
  }
  for (const p of paths().filter((p) => !p.includes('/') && p !== 'README.md').sort()) list.append(row(p, p, ''));
}

function draw({ highlight = open } = {}) {
  graph.labels = paths().length + dealGraph.pages.size <= 60;
  drawBrainGraph(graph, brain, dealGraph, highlight);
  $('link-topic').disabled = graph.nodes.size === 0;
  if (selectedDots) paintTopicSelection();
  $('stats').textContent = graphSummary(brain, dealGraph);
  $('company').textContent = brain.company ? brain.company + ' Brain' : 'My Brain';
  sidebar();
  const empty = paths().length === 0;
  $('welcome').hidden = ['deals', 'import'].includes(view) || !empty || dealGraph.deals > 0 || !$('kickoff').hidden;
  if (view === 'deals') dealReview.render();
  $('share-pages').disabled = empty;
  $('export').disabled = empty && !dealGraph.deals;
  $('new-note').disabled = empty && !dealGraph.deals;
  $('new-note').textContent = empty && dealGraph.deals ? 'Create a brain' : '+ New note';
  if (view === 'wiki') renderWiki();
  if (view === 'import') renderImport();
}

// ---- wiki ------------------------------------------------------------
function openWiki(path, mode = 'push') {
  if (!Object.hasOwn(brain.files, path) && !dealGraph.pages.has(path)) return;
  open = path; editing = false; graph.select(path);
  const page = dealGraph.pages.get(path);
  if (page) dealReview.pick(page.deal.id);
  const target = page ? 'deals' : 'wiki';
  setView(target, mode); $(target).scrollTop = 0;
  $(target).focus({ preventScroll: true });
}

function trustBadge(file) {
  const s = B.trust(file);
  const text = s === 'unscanned' ? 'Not scanned yet · open Import to scan' : s === 'cleaned' ? `Scanned · ${plural(file.scan.removed, 'hidden item')} removed · ${when(file.scan.at)}` : `Scanned · no hidden text found · ${when(file.scan.at)}`;
  return el('span', { class: 'badge ' + s, text });
}

function renderWiki() {
  const host = $('wiki'); const file = open && brain.files[open];
  $('tools-wiki').hidden = view !== 'wiki' || !file;
  $('delete-page').hidden = !file || open === 'README.md' || editing;
  $('edit').textContent = editing ? 'Cancel edit' : 'Edit';
  if (!file) { host.replaceChildren(el('div', { class: 'wiki-in' }, el('h2', { text: 'Pick a page' }), el('p', { class: 'muted', text: 'Open a library item or a Brain node.' }))); return; }
  const inner = el('div', { class: 'wiki-in' });
  if (editing) {
    const area = el('textarea', { class: 'raw', 'aria-label': 'Markdown of ' + open, spellcheck: 'false' }); area.value = file.text;
    inner.append(el('p', { class: 'eyebrow', text: 'Editing · ' + open }), area,
      el('p', { class: 'muted', text: 'Link pages with [[folder/name]]. KOBO scans edits on save.' }),
      el('div', { class: 'row' }, el('button', { class: 'btn primary', type: 'button', onclick: () => saveEdit(area.value) }, 'Save'), el('button', { class: 'btn', type: 'button', onclick: () => { editing = false; renderWiki(); } }, 'Cancel')));
    host.replaceChildren(inner); area.focus(); return;
  }
  inner.append(trustBadge(file), renderFile(open, file.text, { exists: (p) => p in brain.files, onOpen: openWiki }));
  const related = neighbors(dotMap(brain, dealGraph).connections, open);
  if (related.length) inner.append(el('h4', { class: 'sec', text: 'Brain connections' }),
    el('div', { class: 'back' }, ...related.map(path => el('button', { class: 'bk', type: 'button',
      text: dealGraph.pages.get(path)?.label || B.titleOf(brain, path), onclick: () => showOnGraph(path) }))));
  const back = B.backlinks(brain, open);
  inner.append(el('h4', { class: 'sec', text: `Linked from · ${back.length}` }));
  if (!back.length) inner.append(el('p', { class: 'muted', text: 'No backlinks yet.' }));
  else inner.append(el('div', { class: 'back' }, ...back.map((b) => el('button', { class: 'bk', type: 'button', onclick: () => openWiki(b.path) }, el('b', { text: B.titleOf(brain, b.path) }), el('span', { text: b.path === 'README.md' ? 'index' : `${b.path.includes('/') ? b.path.split('/')[0] + '/ · ' : ''}${b.line}` })))));
  host.replaceChildren(inner); host.scrollTop = 0;
}

// ---- the visible scan and the user's decision ------------------------
/**
 * Show the scan for an inspection (or a combined check list) and, if something was found, let the user decide.
 * Resolves true when the text may be stored (without the flagged parts), false when the user cancels.
 */
async function review({ title, subject, checks, findings, saveLabel = 'Save without flagged text', cancelLabel = 'Cancel', keepLabel = 'Keep the wording', extra = null }) {
  const host = el('div'); const after = el('div', { class: 'stack' });
  let decide;
  const decision = new Promise((resolve) => { decide = resolve; });
  const close = sheet($('sheet'), { title, body: [host, after], actions: [] });
  const total = await playScan(host, checks, { title: 'Checking text', subject });
  if (!total) { await new Promise((r) => setTimeout(r, 650)); close(); settle(); return 'clean'; }
  const wording = findings.filter((f) => f.check === 'instruction').length; const hidden = findings.length - wording;
  const explain = hidden && wording ? 'KOBO removes hidden text. Choose whether to keep the visible AI instructions.'
    : hidden ? 'KOBO removes hidden text before saving.'
      : 'This may be an AI instruction. Keep it if you intended to save it.';
  after.append(el('p', { text: explain }), findingList(findings), ...(extra ? [extra] : []),
    el('div', { class: 'row' }, el('button', { class: 'btn primary', type: 'button', onclick: () => decide('clean') }, hidden && !wording ? saveLabel.replace('flagged', 'hidden') : saveLabel),
      wording ? el('button', { class: 'btn', type: 'button', onclick: () => decide('keep') }, keepLabel) : null, el('button', { class: 'btn', type: 'button', onclick: () => decide(false) }, cancelLabel)));
  const ok = await decision;
  close(); settle();
  return ok;
}
const outcome = (verb, inspection, how) => { const kept = how === 'keep' ? inspection.wording : 0; const removed = inspection.findings.length - kept; return `${verb}${removed ? ` without ${plural(removed, 'hidden item')}` : ''}${kept ? `${removed ? ',' : ''} flagged wording kept` : ''}`; };

function editPoint(path) {
  const expected = brain.files[path];
  const text = el('textarea', { class: 'raw', 'aria-label': 'Page text', spellcheck: 'true' });
  text.value = expected.text;
  sheet($('sheet'), { modal: true, title: 'Edit ' + B.titleOf(brain, path), body: [text],
    actions: [{ label: 'Save', primary: true, run: close => { close(); saveEdit(text.value, path, expected); } },
      { label: 'Cancel', run: close => close() }] });
  text.focus();
}

function changeMap(edit) {
  return B.changeBrain(async next => edit(next, dealIndex(await loadDeals())));
}

async function movePoint(child, parent, expected, undo = false) {
  try {
    const saved = await changeMap((next, index) => moveDot(next, index, child, parent, expected));
    brain = saved.brain;
    draw();
    if (view !== 'brain') return;
    showOnGraph(child);
    const name = p => dealGraph.pages.get(p)?.label || B.titleOf(brain, p);
    if (undo) return notify('Move undone.');
    notify(parent === 'README.md' ? 'Moved to Brain.' : 'Moved under ' + name(parent) + '.');
    $('notice').append(el('button', { type: 'button', class: 'quiet', text: 'Undo', onclick: event => {
      event.currentTarget.disabled = true;
      movePoint(child, saved.result, parent === 'README.md' ? undefined : parent, true);
    } }));
  } catch (error) {
    notify(error.message || 'Could not move this dot.');
  }
}

function linkPoint(path) {
  pickDots($('sheet'), brain, dealGraph, path, async (targets, nest) => {
    const saved = await changeMap((next, index) => connectDots(next, index, path, targets, nest));
    brain = saved.brain;
    draw();
    showOnGraph(path);
  });
}

async function saveEdit(text, path = open, expected = brain.files[path]) {
  const inspection = T.inspect(text);
  const how = await review({ title: 'Saving your edit', subject: path, checks: inspection.checks, findings: inspection.findings });
  if (!how) return;
  try {
    const saved = await B.changeBrain(next => {
      if (!B.samePage(next.files[path], expected)) throw new Error('This page changed. Reopen it before editing.');
      B.setText(next, path, text, 'edit', how === 'keep');
    });
    brain = saved.brain;
  } catch (err) {
    if (usingMac() && !editing) recoverDraft(text,err.message);
    else fail(err.message);
    return;
  }
  await T.record({ source: 'edit', title: path, found: inspection.findings.length, decision: outcome('Saved', inspection, how), findings: inspection.findings });
  editing = false; draw({ highlight: path }); blink();
}

function recoverDraft(text, message) {
  const box = el('textarea', {class:'raw',readOnly:'', 'aria-label':'Unsaved text'});
  box.value = text;
  sheet($('sheet'), {modal:true,title:'Text not saved',intro:message + ' Copy your text before closing.',body:[box],
    actions:[{label:'Close',run:close=>close()}]});
  box.select();
}

function newNote(preset = {}) {
  let pasted = [];
  const type = el('select', { id: 'n-type' });
  const picker = categoryPicker(type, brain, preset.type || 'note');
  // A question appends to a shared page. A child always needs its own dot.
  if (preset.parent) type.querySelector('option[value="question"]')?.remove();
  const title = el('input', { id: 'n-title', type: 'text', maxlength: '120' });
  const text = el('textarea', { id: 'n-text', maxlength: '4000', style: 'min-height:140px' });
  const hint = el('p', { class: 'muted', text: 'Do not save passwords, keys, bank details or ID numbers.' });
  text.addEventListener('paste', (e) => {
    const html = e.clipboardData && e.clipboardData.getData('text/html');
    if (!html) return;
    const read = F.readHtml(html); pasted = pasted.concat(read.hidden).slice(0, 30);
    if (read.hidden.length) { e.preventDefault(); document.execCommand('insertText', false, read.text); hint.textContent = `${plural(read.hidden.length, 'hidden piece')} in the copied page left out. The scan will list them.`; }
  });
  const close = sheet($('sheet'), { modal: true, title: preset.type === 'person' ? 'Add teammate' : preset.parent ? 'Add child' : 'New note', intro: preset.parent ? 'Under ' + (dealGraph.pages.get(preset.parent)?.label || B.titleOf(brain, preset.parent)) : 'KOBO scans your note on save.', body: [
    el('div', { class: 'field' }, el('label', { for: 'n-type', text: 'File under' }), type, picker.input),
    el('div', { class: 'field' }, el('label', { for: 'n-title', text: 'Title' }), title),
    el('div', { class: 'field' }, el('label', { for: 'n-text', text: preset.parent ? 'Text (optional)' : 'Text' }), text), hint],
  actions: [{ label: 'Scan and save', primary: true, run: async (shut) => {
    if (preset.parent && !title.value.trim()) { title.focus(); return; }
    if (!text.value.trim() && !preset.parent) { text.focus(); return; }
    const category = picker.value();
    if (!category) return;
    const values = { type: category, title: title.value, text: text.value.trim() || (preset.type === 'person' ? 'Teammate' : '') };
    shut();
    const inspection = T.inspect(values.text, { hidden: pasted.length ? pasted : null });
    const how = await review({ title: 'Saving your note', subject: values.title || 'New note', checks: inspection.checks, findings: inspection.findings });
    const body = how === 'keep' ? inspection.textKept : inspection.text;
    const removed = inspection.findings.length - (how === 'keep' ? inspection.wording : 0);
    if (!how || (!body.trim() && (!preset.parent || values.text))) return;
    try {
      const saved = await changeMap((next, index) => {
        const links = preset.parent ? [preset.parent] : undefined;
        const path = B.capture(next, { type: values.type, title: values.title, text: body, links,
          separate: Boolean(preset.parent), scan: { removed, kept: how === 'keep' }, keepWording: how === 'keep' });
        if (preset.parent) connectDots(next, index, preset.parent, [path], true);
        return path;
      });
      const path = saved.result; brain = saved.brain;
      await T.record({ source: 'note', title: B.display(path), found: inspection.findings.length, decision: outcome('Saved', inspection, how), findings: inspection.findings });
      draw({ highlight: path }); blink();
      if (view === 'brain') showOnGraph(path); else openWiki(path);
    } catch (err) {
      if (usingMac()) recoverDraft([values.title,values.text].filter(Boolean).join('\n\n'),err.message);
      else fail(err.message === 'brain_full' ? 'This brain has reached 200 files. Export it and start a new one.' : 'That could not be saved. Nothing was changed.');
    }
  } }, { label: 'Cancel', run: (shut) => shut() }] });
  title.focus();
  return close;
}

async function importFile(file) {
  const buffer = await file.arrayBuffer();
  const result = await readBackup(buffer);
  const current = await snapshot();
  const full = Array.isArray(result.deals);
  const currentFiles = Object.keys(current[B.BRAIN_KEY]?.files || {}).length;
  const currentDeals = current[DEALS_KEY] || [];
  const files = Object.keys(result.brain.files).length;
  const describe = (files, deals) => [plural(files, 'file'), plural(deals.length, 'deal'),
    plural(deals.reduce((total, deal) => total + deal.notes.length, 0), 'source')].join(', ');
  const contents = full ? describe(files, result.deals) : plural(files, 'file');
  const findings = result.found.flatMap(f => T.fromScan(f.findings).map(x => ({ ...x, label: f.path + ' · ' + x.label })));
  const how = await review({ title: full ? 'Restoring a backup' : 'Importing Brain notes', subject: file.name + ' · ' + contents,
    checks: T.summarize([{ findings }]), findings, saveLabel: 'Import without flagged text' });
  if (!how) return;
  if (currentFiles || (full && currentDeals.length)) {
    const replace = await new Promise(resolve => {
      sheet($('sheet'), { title: full ? 'Replace your workspace?' : 'Replace your current brain?',
        intro: full ? 'Replace ' + describe(currentFiles, currentDeals) + ' with ' + contents + ' from this backup?'
          : 'Replace ' + plural(currentFiles, 'file') + ' with ' + contents + '? Your deals stay in place.',
        actions: [
          { label: 'Cancel', run: close => { close(); resolve(false); } },
          { label: 'Back up current workspace', run: exportWorkspace },
          { label: full ? 'Replace workspace' : 'Replace brain', primary: true, run: close => { close(); resolve(true); } }
        ] });
    });
    if (!replace) return;
  }
  const restored = how === 'keep' ? await readBackup(buffer, true) : result;
  await restoreBackup(restored, current);
  open = null; brain = restored.brain;
  if (full) {
    dealReview.setDeals(restored.deals);
    dealGraph = dealIndex(restored.deals);
  }
  fail(''); draw(); blink(); setView(full && !files && restored.deals.length ? 'deals' : 'brain');
  notify(contents + ' imported', null);
  const inspection = { findings, wording: findings.filter(f => f.check === 'instruction').length };
  await T.record({ source: 'import', title: contents, origin: file.name, found: findings.length, decision: outcome('Imported', inspection, how), findings });

}

async function scanBrain() {
  if (!paths().length) return;
  const reviewed = structuredClone(brain.files);
  const found = T.rescan(brain);
  const findings = found.flatMap((f) => f.inspection.findings.map((x) => ({ ...x, label: `${f.path} · ${x.label}` })));
  const linked = found.length ? el('p', { class: 'muted', text: 'Pages that link to the affected files: ' + ([...new Set(found.flatMap((f) => B.backlinks(brain, f.path).map((b) => b.path)))].filter((p) => p !== 'README.md').map(B.display).join(', ') || 'none') + '.' }) : null;
  const count = paths().length - 1;
  const how = await review({ title: 'Scanning the whole brain', subject: plural(count, 'file'), checks: T.summarize(found.map((f) => f.inspection)), findings, saveLabel: `Remove from ${plural(found.length, 'file')}`, cancelLabel: 'Leave as is', extra: linked });
  if (how) {
    try {
      const saved = await B.changeBrain(next => {
        for (const [path, file] of Object.entries(reviewed)) {
          if (path === 'README.md') continue;
          if (!B.samePage(next.files[path], file)) throw new Error('The Brain changed. Scan it again.');
          B.setText(next, path, file.text, 'brain scan', how === 'keep');
        }
      });
      brain = saved.brain;
    } catch (err) { fail(err.message); return; }
  }
  const inspection = { findings, wording: findings.filter((f) => f.check === 'instruction').length };
  await T.record({ source: 'brain scan', title: plural(count, 'file'), found: findings.length, decision: !findings.length ? 'No hidden text found' : how ? outcome('Cleaned', inspection, how) : 'Left as is', findings });
  draw(); if (how) blink();
}

async function trySample() {
  const s = T.SAMPLE; const inspection = T.inspect(s.text, { hidden: s.hidden });
  const how = await review({ title: 'Sample: saving a passage with hidden text', subject: s.pageTitle, checks: inspection.checks, findings: inspection.findings });
  const removed = inspection.findings.length;
  if (!how) return;
  const saved = await B.changeBrain(next => B.capture(next, { type: 'note', title: s.title, text: inspection.text,
    url: s.url, pageTitle: s.pageTitle, scan: { removed } }));
  brain = saved.brain;
  await T.record({ source: 'page', title: s.title, origin: 'sample', found: removed,
    decision: outcome('Saved', inspection, 'clean'), findings: inspection.findings, sample: true });
  draw({ highlight: saved.result }); blink();
}

// ---- folder scan -----------------------------------------------------
async function folderScan(list, name) {
  const status = el('p', { class: 'muted', text: 'Reading the folder…' });
  const shut = sheet($('sheet'), { title: 'Scanning a folder', intro: 'Read-only scan on this device.', body: [status] });
  document.body.classList.add('scanning');
  let report;
  try { report = await F.scanFolder(list, (done, total) => { status.textContent = `Checked ${done} of ${total} files…`; }); }
  catch (err) { shut(); settle(); fail('The folder could not be read.'); return; }
  shut();
  const flagged = report.items.filter((x) => x.status === 'flagged');
  const findings = flagged.flatMap((x) => x.inspection.findings.map((f) => ({ ...f, label: `${x.path} · ${f.label}` })));
  const checked = report.items.filter((x) => x.inspection);
  await playScanSheet(`${name} · ${plural(report.total, 'file')} found · ${report.checked} checked · ${report.flagged} with hidden text`, T.summarize(checked.map((x) => x.inspection), { styling: checked.some((x) => x.kind !== 'text') }));
  await T.record({ source: 'folder', title: name, origin: `${plural(report.total, 'file')}, ${report.checked} checked`, found: findings.length, decision: findings.length ? `${plural(report.flagged, 'file')} with hidden text` : 'No hidden text found', findings });
  folderReport(report, name, findings);
}

async function playScanSheet(subject, checks) {
  const host = el('div');
  const shut = sheet($('sheet'), { title: 'Scanning a folder', body: [host] });
  await playScan(host, checks, { title: 'Checking the files', subject });
  await new Promise((r) => setTimeout(r, 500)); shut(); settle();
}

function folderReport(report, name, findings) {
  const groups = Object.create(null);
  for (const item of report.items) { const dir = item.path.includes('/') ? item.path.slice(0, item.path.lastIndexOf('/')) : '(top level)'; (groups[dir] ||= { n: 0, checked: 0, flagged: 0 }); groups[dir].n++; if (item.inspection) groups[dir].checked++; if (item.status === 'flagged') groups[dir].flagged++; }
  const tree = el('div', { class: 'folders' }, ...Object.entries(groups).sort().slice(0, 200).map(([dir, g]) => el('div', {}, el('span', { text: dir }), el('span', { text: `${g.n} · ${g.checked} checked${g.flagged ? ` · ${g.flagged} flagged` : ''}` }))));
  const notChecked = report.items.filter(x => !x.inspection);
  const unreadable = notChecked.filter(x => x.status === 'unreadable' || x.status === 'inaccessible folder');
  const unsupported = notChecked.filter(x => x.status === 'listed');
  const kinds = {}; for (const x of unsupported) { const ext = (/\.([a-z0-9]{1,6})$/i.exec(x.name) || [, 'other'])[1].toLowerCase(); kinds[ext] = (kinds[ext] || 0) + 1; }
  const room = Math.max(0, B.MAX_FILES - Math.max(paths().length, 1));
  const addable = report.items.filter((x) => x.inspection && x.text && x.text.trim()).slice(0, Math.min(room, 100));
  const reason = [];
  if (unsupported.length) reason.push(unsupported.length + ' unsupported (' + Object.keys(kinds).slice(0, 5).map(k => '.' + k).join(', ') + ')');
  if (unreadable.length) reason.push(unreadable.length + ' inaccessible');
  const other = report.total - addable.length - unsupported.length - unreadable.length;
  if (other) reason.push(other + ' empty or over the limit');
  if (report.total >= F.LIMITS.files) reason.push('File listing limit reached');
  sheet($('sheet'), { title: name + ' · ' + plural(report.total, 'file'),
    intro: report.checked + ' checked · ' + report.flagged + ' flagged',
    body: [tree, reason.length ? el('p', { text: 'Skipped · ' + reason.join(' · ') }) : null,
      findings.length ? el('h4', { class: 'sec', text: 'Review findings' }) : null, findings.length ? findingList(findings, 6) : null,
      el('p', { class: 'muted', text: addable.length ? 'Only visible text is copied. Original files stay on disk.' :
        room ? 'No readable documents found. Choose a smaller folder or individual files.' : 'Brain full. Free up space before importing.' })],
    actions: [...(addable.length ? [{ label: `Add ${plural(addable.length, 'file')} to the brain`, primary: true, run: (shut) => add(shut, false) }] : []),
      ...(addable.some((x) => x.inspection.wording) ? [{ label: 'Add, keeping flagged wording', run: (shut) => add(shut, true) }] : []),
      { label: 'Close', run: (shut) => { shut(); if (view === 'import') renderImport(); } }] });
  async function add(shut, keepWording) {
    shut();
    const folderScan = { id: crypto.randomUUID(), name: name.slice(0, 255), at: Date.now() };
    try {
      const saved = await B.changeBrain(next => {
        if (!Object.keys(next.files).length && name !== 'Selected files') next.company = name.slice(0, 80);
        let last = null;
        for (const item of addable) {
          const kept = keepWording && item.inspection.wording > 0;
          last = B.addDocument(next, { folderScan, name: item.name, relPath: item.path, text: kept ? item.textKept : item.text,
            removed: item.inspection.findings.length - (kept ? item.inspection.wording : 0), keepWording: kept });
        }
        return last;
      });
      brain = saved.brain; draw({ highlight: saved.result }); blink(); showOnGraph(saved.result);
      notify(plural(addable.length, 'file') + ' imported · ' + (report.total - addable.length) + ' skipped', saved.result);
    } catch (err) { fail(err.message === 'brain_full' ? 'Brain full. Free up space and scan again.' : err.message); }
  }
}

let noticeTimer;
function notify(message, imported) {
  clearTimeout(noticeTimer);
  $('notice').textContent = message;
  if (imported !== undefined) $('notice').append(el('button', { class: 'quiet', type: 'button',
    text: 'Open Brain', onclick: () => { $('notice').hidden = true; showOnGraph(imported); } }));
  $('notice').hidden = false;
  noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 5000);
}

function folderHelp() {
  sheet($('sheet'), { modal: true, title: 'Choose a smaller folder',
    intro: 'Your browser blocked this folder. Choose a subfolder or select individual files. For iCloud, download the files to your Mac first.',
    actions: [{ label: 'Choose files', primary: true, run: close => { close(); $('document-input').click(); } },
      { label: 'Cancel', run: close => close() }] });
}
async function pickFolder() {
  fail('');
  if (!window.showDirectoryPicker) { $('folder-input').click(); return; }
  let handle;
  try { handle = await window.showDirectoryPicker({ mode: 'read' }); } catch (err) { if (err.name !== 'AbortError') folderHelp(); return; }
  const status = el('p', { class: 'muted', text: 'Listing files…' });
  const shut = sheet($('sheet'), { title: 'Scanning a folder', body: [status] });
  let list;
  try { list = await F.walk(handle, (n) => { status.textContent = `Listing files… ${n}`; }); } catch { shut(); folderHelp(); return; }
  shut();
  if (!list.length) { fail('No documents found. Choose a folder with text, HTML or Word files.'); return; }
  await folderScan(list, handle.name || 'Folder');
}
// Used by the automated tests, which cannot operate the system folder dialog.
window.koboScanHandle = async (handle) => folderScan(await F.walk(handle), handle.name || 'Folder');

function reviewRemoval(paths, group) {
  confirmPageRemoval($('sheet'), brain, paths, group, async reviewed => {
    const saved = await B.changeBrain(next => B.deletePages(next, reviewed));
    brain = saved.brain;
    if (open && reviewed.has(open)) {
      open = null; editing = false; graph.select(null); if (view !== 'import') setView('brain', 'replace');
    }
    draw();
  });
}

// ---- import and scan history ------------------------------------------------------
function chooseDrive() {
  importDrive($('sheet'), brain, saved => {
    brain = saved.brain;
    draw({ highlight: saved.result.focus });
    blink();
    showOnGraph(saved.result.focus);
    notify(plural(saved.result.count, 'file') + ' imported', saved.result.focus);
  });
}
$('welcome-drive').onclick = chooseDrive;

async function renderImport() {
  entries = await T.log();
  const host = $('trust'); const inner = el('div', { class: 'trust-in' });
  const files = paths().filter((p) => p !== 'README.md');
  const count = (state) => files.filter((p) => B.trust(brain.files[p]) === state).length;
  inner.append(el('section', { class: 'import-options' },
    el('h1', { text: 'Import documents' }),
    el('div', { class: 'row' },
      el('button', { class: 'btn primary', type: 'button', id: 'import-drive', onclick: chooseDrive }, 'Import from Google Drive'),
      el('span', { class: 'muted', text: 'Choose files and review suggested branches.' })),
    el('div', { class: 'row' },
      el('button', { class: 'btn', type: 'button', id: 'import-branch', onclick: () => $('branch-input').click() }, 'Import .kobo'),
      el('span', { class: 'muted', text: 'Preview shared branches before adding them.' })),
    el('p', { text: 'Drop TXT, Markdown, HTML or DOCX files here. KOBO checks them before saving.' }),
    el('div', { class: 'row' },
      el('button', { class: 'btn', id: 'scan-folder', type: 'button', onclick: pickFolder }, 'Choose folder'),
      el('button', { class: 'btn', type: 'button', onclick: () => $('document-input').click() }, 'Choose files')),
    el('p', { class: 'muted', text: 'Folder blocked? Try a subfolder or download cloud files first.' }),
    el('p', { class: 'muted', text: 'For a backup ZIP, use Settings → Restore backup.' })),
    scannedFolders(brain, reviewRemoval) || document.createDocumentFragment());
  const history = el('details', { class: 'import-history' }, el('summary', { text: 'Scan history and checks' }));
  const detail = el('div', { class: 'trust-in' });
  detail.append(
    el('div', { class: 'tiles' }, el('div', { class: 'tile' }, el('b', { text: String(count('scanned') + count('cleaned')) }), el('span', { text: 'files scanned' })), el('div', { class: 'tile cleaned' }, el('b', { text: String(count('cleaned')) }), el('span', { text: 'had hidden text removed' })), el('div', { class: 'tile' }, el('b', { text: String(count('unscanned')) }), el('span', { text: 'not scanned yet' }))),
    el('div', { class: 'row' }, el('button', { class: 'btn primary', id: 'scan-brain', type: 'button', onclick: scanBrain, ...(files.length ? {} : { disabled: '' }) }, 'Scan brain'), el('button', { class: 'btn', id: 'try-sample', type: 'button', onclick: trySample }, 'Try a sample')),
    el('h4', { class: 'sec', text: 'Checks' }),
    el('ul', { class: 'chk-list is-static' }, ...T.CHECKS.map((c) => el('li', { class: 'chk is-ok' }, el('span', { class: 'chk-mark', text: '✓' }), el('span', { class: 'chk-label' }, el('b', { text: c.label }), el('small', { text: c.hint + (c.id === 'styling' ? ' · on web pages, copied page content, .html and .docx' : ' · on all text') })), el('span')))),
    el('p', { class: 'muted', text: '“Scanned” means the checks ran. They can miss new wording and text in images.' }),
    el('h4', { class: 'sec', text: `Scan log · ${entries.length}` }));
  if (!entries.length) detail.append(el('p', { class: 'muted', text: 'No scans yet.' }));
  else detail.append(el('ul', { class: 'log' }, ...entries.slice(0, 100).map((e) => el('li', { class: e.found ? 'found' : '' },
    el('div', { class: 'top' }, el('b', {}, e.title || e.source, e.sample ? el('span', { class: 'sample', text: 'sample' }) : null), el('span', { class: 'meta', text: `${e.source}${e.origin ? ' · ' + e.origin : ''} · ${when(e.at)}` })),
    el('p', { class: 'dec', text: e.decision }), e.findings && e.findings.length ? el('details', {}, el('summary', { class: 'muted', text: `What was found (${e.findings.length})` }), findingList(e.findings, 12)) : null))),
    el('div', { class: 'row' }, el('button', { class: 'quiet', type: 'button', onclick: async () => { await T.clearLog(); renderImport(); } }, 'Clear log'), el('span', { class: 'muted', text: 'Stored on this device.' })));
  history.open = Boolean(host.querySelector('details.import-history[open]'));
  history.append(detail); inner.append(history);
  host.replaceChildren(inner);
}

// ---- wiring ----------------------------------------------------------
for (const tab of document.querySelectorAll('.seg button')) tab.addEventListener('click', () => {
  if (tab.dataset.view === 'deals') {
    dealReview.openReview();
    return;
  }
  if (tab.dataset.view === 'wiki' && (!open || dealGraph.pages.has(open))) {
    open = brain.files['README.md'] ? 'README.md' : null;
    sidebar();
  }
  if (tab.dataset.view === 'brain' && open === 'README.md') open = null;
  setView(tab.dataset.view);
  graph.select(open);
});
document.querySelector('.seg').addEventListener('keydown', event => {
  const tabs = [...event.currentTarget.querySelectorAll('[role=tab]')];
  const index = tabs.indexOf(event.target);
  const target = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
  if (index < 0 || target === undefined) return;
  event.preventDefault();
  const tab = tabs[(target + tabs.length) % tabs.length];
  tab.focus();
  tab.click();
});
$('library-menu').onclick = () => {
  const toggle = $('library-menu');
  toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
};
$('search').addEventListener('input', sidebar);
$('delete-page').onclick = () => reviewRemoval([open]);
$('edit').addEventListener('click', () => { editing = !editing; renderWiki(); });
function paintTopicSelection() {
  const name = $('graph-topic').value.trim().toLowerCase();
  const topics = B.topicPages(brain);
  const target = topics.find(topic => topic.name.toLowerCase() === name)?.path;
  connectedDots = new Set(target ? [target] : []);
  for (const [a, b] of graph.edges) {
    if (a === target) connectedDots.add(b);
    if (b === target) connectedDots.add(a);
  }
  for (const path of selectedDots) {
    if (connectedDots.has(path) || !graph.nodes.has(path)) selectedDots.delete(path);
  }
  $('graph-topics').replaceChildren(...topics.map(topic => el('option', { value: topic.name })));
  graph.topicSelection(selectedDots, connectedDots);
  $('topic-status').textContent = selectedDots.size ? selectedDots.size + ' selected' : 'Select dots.';
  $('save-links').disabled = !name || !selectedDots.size;
}

function startTopicSelection(path) {
  selectedDots = new Set();
  $('graph-topic').value = B.isTopic(path) && brain.files[path] ? B.titleOf(brain, path) : '';
  $('topic-error').textContent = '';
  $('link-topic').setAttribute('aria-expanded', 'true');
  $('topic-bar').hidden = false;
  paintTopicSelection();
  $('graph-topic').focus();
}

function endTopicSelection() {
  selectedDots = null;
  graph.topicSelection(null);
  $('topic-bar').hidden = true;
  $('link-topic').setAttribute('aria-expanded', 'false');
}

function cancelTopicSelection() { endTopicSelection(); $('link-topic').focus(); }
$('link-topic').onclick = () => selectedDots ? cancelTopicSelection() : startTopicSelection(open);
$('cancel-links').onclick = cancelTopicSelection;
$('graph-topic').oninput = paintTopicSelection;
document.addEventListener('keydown', event => {
  if (selectedDots && event.key === 'Escape') cancelTopicSelection();
});
$('topic-bar').onsubmit = async event => {
  event.preventDefault();
  if ($('save-links').disabled) return;
  $('save-links').disabled = true;
  const name = $('graph-topic').value;
  const members = [...selectedDots];
  try {
    const saved = await changeMap((next, index) => {
      const topic = B.linkTopic(next, name, members.filter(p => !index.pages.has(p)));
      connectDots(next, index, topic, members);
      return topic;
    });
    brain = saved.brain;
    endTopicSelection();
    draw({ highlight: saved.result });
    showOnGraph(saved.result);
  } catch (error) {
    $('topic-error').textContent = error.message === 'brain_full' ? 'Brain full. Export before adding a topic.' : error.message;
    if (selectedDots) paintTopicSelection();
  }
};
export function showOnGraph(path) {
  if (path && !brain.files[path] && !dealGraph.pages.has(path)) return;
  $('search').value = '';
  open = path; editing = false;
  setView('brain');
  graph.select(path);
  $('files').scrollTop = 0;
  if (path && window.matchMedia('(max-width:760px)').matches) $('library-menu').setAttribute('aria-expanded', 'true');
  $('graph').focus({ preventScroll: true });
}
$('show-in-brain').addEventListener('click', () => showOnGraph(open));
function setLayout(mode) {
  $('layout').value = mode;
  graph.setLocked(mode === 'locked');
  $('pause').hidden = graph.locked;
  pref.set('kobo.layout', mode);
}
$('layout').onchange = () => setLayout($('layout').value);
$('pause').addEventListener('click', () => { const on = $('pause').getAttribute('aria-pressed') !== 'true'; setPaused(on); });
function setPaused(on) { $('pause').setAttribute('aria-pressed', String(on)); $('pause').textContent = on ? 'Resume motion' : 'Pause motion'; document.body.classList.toggle('motion-paused', on); graph.pause(on); pref.set('kobo.paused', on ? '1' : '0'); }
$('new-note').addEventListener('click', () => {
  if (paths().length) newNote();
  else $('start-own').click();
});
async function exportWorkspace() {
  try { await downloadBackup(); } catch { fail('Could not export the backup. Try again.'); }
}
$('export').addEventListener('click', exportWorkspace);
if (usingMac()) {
  $('open-mac').onclick = () => macRequest({op:'open',path:open,deals:view === 'deals'}).catch(e=>fail(e.message));
  $('claude').textContent = 'Claude on Mac';
  $('claude').onclick = () => macRequest({op:'open',claude:true}).catch(e => fail(e.message));
} else {
  setupDrive($('drive'), $('drive-status'), $('sheet'));
  setupClaude($('claude'), $('sheet'), () => brain);
}
$('welcome-restore').addEventListener('click', () => $('import-file').click());
$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) importFile(file).catch(err => {
  const messages = { workspace_changed: 'Your workspace changed during import. Open the backup again.', no_markdown_found: 'No Markdown files found in that ZIP.', brain_full: 'This archive exceeds the 200-file Brain limit.', zip_too_large: 'That ZIP is too large.', duplicate_path: 'Two files have the same path.' };
  fail(messages[err.message] || 'Could not restore this ZIP. Check the file and available browser storage.');
}); });
$('folder-input').addEventListener('change', (e) => { const list = F.fromInput(e.target.files); const first = e.target.files[0]; const name = first && first.webkitRelativePath ? first.webkitRelativePath.split('/')[0] : 'Folder'; e.target.value = ''; if (list.length) folderScan(list, name); else fail('No documents found. Choose another folder.'); });
$('welcome-branch').onclick = () => $('branch-input').click();
$('branch-input').onchange = event => {
  importDocuments(event.target.files);
  event.target.value = '';
};
$('document-input').onchange = event => {
  importDocuments(event.target.files);
  event.target.value = '';
};
function importDocuments(files) {
  const branches = [...files].filter(file => /\.kobo$/i.test(file.name));
  if (branches.length) {
    if (files.length !== 1) return fail('Import one .kobo file at a time.');
    fail('');
    reviewBranch(branches[0], $('sheet'), saved => {
      brain = saved.brain;
      draw({ highlight: saved.result.focus });
      showOnGraph(saved.result.focus);
      blink();
      notify(plural(saved.result.added, 'dot') + ' added',saved.result.focus);
    }).catch(err => fail(err.message || 'Couldn’t read this .kobo file.'));
    return;
  }
  const list = F.fromInput(files);
  if (list.length) folderScan(list, 'Selected files');
  else fail('No documents found. Choose other files.');
}
document.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = canImport() ? 'copy' : 'none';
  document.body.classList.toggle('file-drop', canImport());
});
function canImport() {
  return ['brain', 'import'].includes(view) && $('sheet').hidden && !$('preferences').open &&
    $('welcome').hidden && $('kickoff').hidden && !selectedDots && !editing;
}
document.addEventListener('dragleave', event => {
  if (!event.relatedTarget) document.body.classList.remove('file-drop');
});
document.addEventListener('drop', event => {
  document.body.classList.remove('file-drop');
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  if (canImport()) importDocuments(event.dataTransfer.files);
});
$('capture-shortcut').addEventListener('click', async () => {
  const commands = await chrome.commands.getAll();
  const key = commands.find(c => c.name === 'capture-source')?.shortcut;
  sheet($('sheet'), { modal: true, title: 'Capture shortcut',
    intro: (key ? 'Press ' + key + ' on a web page. ' : 'Assign a shortcut in your browser. ') +
      'Select text to save a quote, or leave it unselected to save the page as a source. In Arc, choose Global beside the shortcut if In Arc doesn’t respond.',
    actions: [{ label: 'Set shortcut', primary: true, run: () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }) },
      { label: 'Done', run: close => close() }] });
});
$('edition').textContent = (chrome.runtime.getManifest().oauth2 ? 'Drive' : 'Local') + ' · ' + VERSION;
setupMacCapture();
$('settings').onclick = () => $('preferences').showModal();
$('close-settings').onclick = () => $('preferences').close();
$('preferences').onclose = () => {
  $('reset').dataset.armed = '';
  $('reset').textContent = 'Start over';
};
$('preferences').addEventListener('click', event => {
  if (event.target.closest('#export, #import, #demo, #capture-shortcut, #share-pages')) $('preferences').close();
}, true);
$('share-branches').onclick = () => {
  const selection = open && open !== 'README.md' ? '#at=' + encodeURIComponent(open) : '';
  chrome.tabs.create({ url: chrome.runtime.getURL('share.html' + selection) });
};
$('share-pages').onclick = () => exportPages($('sheet'), brain);
$('open-import').onclick = () => setView('import');
$('feedback').addEventListener('click', () => {
  const body = ['What I tried:', '', 'What worked:', '', 'What did not work or was unclear:', '', 'What I would use this for:', '', `(KOBO Brain ${VERSION}, ${paths().length} files in my brain)`].join('\n');
  window.open(`mailto:${FEEDBACK_TO}?subject=${encodeURIComponent('KOBO Brain ' + VERSION + ' feedback')}&body=${encodeURIComponent(body)}`);
});

async function loadDemo() {
  // Read at click time as another tab can save a passage while this page is open.
  const current = await B.load();
  const replace = async () => {
    const sample = B.demo();
    const saved = await B.changeBrain(next => {
      if (JSON.stringify(next) !== JSON.stringify(current)) throw new Error('Your Brain changed. Open the example again to review.');
      Object.assign(next, sample);
    });
    brain = saved.brain;
    open = null; $('kickoff').hidden = true;
    await T.setLog(B.demoLog());
    draw(); setView('brain');
  };
  if (!Object.keys(current.files).length) { await replace().catch(err => fail(err.message)); return; }
  sheet($('sheet'), { modal: true, title: 'Replace your Brain with the example?',
    intro: 'This replaces your Brain notes, topics and scan log. Your deals stay saved.',
    actions: [
      { label: 'Cancel', run: close => close() },
      { label: 'Export Brain notes', run: () => download(B.exportZip(current), 'kobo-brain.zip') },
      { label: 'Replace with example', run: async close => { close(); await replace().catch(err => fail(err.message)); } },
    ] });
}
$('see-demo').addEventListener('click', loadDemo);
$('demo').addEventListener('click', loadDemo);
$('start-deal').addEventListener('click', () => { dealReview.pick(); setView('deals'); });
setupOnboarding({
  cancel: () => { draw(); setView('brain'); },
  async create(profile) {
    try {
      const saved = await B.changeBrain(next => {
        if (Object.keys(next.files).length) throw new Error('A Brain already exists. Reopen KOBO to see it.');
        Object.assign(next, profile);
      });
      brain = saved.brain;
      $('kickoff').hidden = true; open = null;
      setLayout('locked');
      draw(); blink(); setView('brain');
      await T.record({ source: 'kick-off', title: plural(paths().length - 1, 'page'), found: 0, decision: 'Created from your answers' });
    } catch (err) { fail(err.message); return false; }
  },
});

$('reset').addEventListener('click', async () => {
  const button = $('reset');
  if (button.dataset.armed !== '1') { button.dataset.armed = '1'; button.textContent = 'Click again to delete this brain (export first)'; setTimeout(() => { button.dataset.armed = ''; button.textContent = 'Start over'; }, 5000); return; }
  $('preferences').close();
  await B.reset(); await T.clearLog(); if (!usingMac()) await chrome.storage.local.remove('kobo.pending'); brain = { files: {}, company: '' }; button.dataset.armed = ''; button.textContent = 'Start over'; open = null; editing = false; draw(); setView('brain');
});

workspace.listen(async (changes, area) => {
  if (area !== 'local') return;
  if (changes['kobo.trustlog'] && view === 'import') renderImport();
  if (changes[DEALS_KEY]) {
    const previous = dealGraph.pages.get(open);
    const records = readDeals(changes[DEALS_KEY].newValue);
    dealReview.setDeals(records);
    dealGraph = dealIndex(records);
    if (previous && !dealGraph.pages.has(open)) {
      open = dealGraph.pages.has(previous.parent) ? previous.parent : null;
      if (view === 'deals') dealReview.pick(dealGraph.pages.get(open)?.deal.id);
      setView(view, 'replace');
    }
    if (view === 'deals' && new URLSearchParams(location.hash.split('?')[1]).has('id')) setView('deals', 'replace');
    draw();
  }
  if (!changes['kobo.brain']) return;
  const before = new Set(paths());
  brain = await B.load();
  const added = paths().find((p) => !before.has(p) && p !== 'README.md');
  if (open && !brain.files[open] && !dealGraph.pages.has(open)) {
    open = null; editing = false; graph.select(null);
    if (view === 'wiki') setView('brain', 'replace');
  }
  draw();
  if (added) blink();
});

brain = await B.load();
const initialDeals = await loadDeals();
dealReview.setDeals(initialDeals);
dealGraph = dealIndex(initialDeals);
setLayout(pref.get('kobo.layout', 'organic'));
setPaused(pref.get('kobo.paused', '0') === '1');
function restoreRoute() {
  if (selectedDots) endTopicSelection();
  let route;
  try { route = decodeURI(location.hash.slice(1)); } catch { route = 'brain'; }
  if (!route) route = pref.get('kobo.view', 'brain');
  const validPage = path => Object.hasOwn(brain.files, path) || dealGraph.pages.has(path);
  if (validPage(route)) { openWiki(route, 'replace'); return; }
  const [next, query] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(query);
  const link = params.get('link');
  editing = false;
  open = next === 'brain' && validPage(params.get('at')) ? params.get('at') : null;
  if (next === 'brain' && B.isTopic(link) && validPage(link)) open = link;
  if ((next || route) === 'deals') {
    dealReview.pick(params.get('id'), params.get('stage'));
    const deal = dealReview.currentDeal();
    open = deal ? dealPath(deal) : null;
  }
  sidebar(); graph.select(open);
  const target = (next || route) === 'trust' ? 'import' : next || route;
  setView(['wiki', 'deals', 'import'].includes(target) ? target : 'brain', 'replace');
  if (view === 'brain') requestAnimationFrame(() => graph.reveal());
  if (next === 'brain' && link && open === link) startTopicSelection(link);
  if (next === 'brain' && params.has('settings')) $('preferences').showModal();
}
draw();
restoreRoute();
window.addEventListener('hashchange', restoreRoute);

// The Mac shell routes Finder documents and Services through the same review flow.
export { importDocuments, importFile, newNote, exportWorkspace, setView };
