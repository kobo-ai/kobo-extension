import { confirmPageRemoval, scannedFolders } from './lib/page-removal.js';
import { downloadBackup, readBackup, restoreBackup, snapshot } from './lib/backup.js';
import { dealPath, dealIndex, drawBrainGraph, graphSummary } from './lib/deal-wiki.js';
import { DEALS_KEY, currentStage, stageSummary, loadDeals, readDeals } from './lib/deals.js';
import { setupDealReview } from './lib/deal-review.js';
import { showUpdates } from './lib/updates.js';
import { setupDrive } from './lib/drive-ui.js';
// KOBO Brain page: the same Markdown files as a graph (Brain), as readable pages (Wiki), and the scan record (Trust).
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
const graph = new Graph($('graph'), { labels: true, onOpen(path) {
  if (!selectedDots) return openWiki(path);
  if (!Object.hasOwn(brain.files, path) || path === 'README.md' || B.isTopic(path) || connectedDots.has(path)) return;
  if (selectedDots.has(path)) selectedDots.delete(path);
  else selectedDots.add(path);
  paintTopicSelection();
} });
const toolbar = document.querySelector('.stage-top');
new ResizeObserver(() => {
  $('stage').style.setProperty('--toolbar-height', toolbar.offsetHeight + 'px');
}).observe(toolbar);
const brand = wordmark(); $('brand').append(brand);
for (const tool of ['Claude', 'ChatGPT', 'Grok', 'Gemini', 'Copilot', 'Slack', 'Notion', 'Google Workspace', 'Microsoft 365'])
  $('k-tools').append(el('label', {}, el('input', { type: 'checkbox', name: 'tools', value: tool }), ' ' + tool));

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
    tab.setAttribute('aria-selected', String(tab.dataset.view === view));
    tab.tabIndex = tab.dataset.view === view ? 0 : -1;
  }
  $('graph').hidden = view !== 'brain'; $('wiki').hidden = view !== 'wiki'; $('trust').hidden = view !== 'trust';
  $('tools-brain').hidden = view !== 'brain'; $('tools-wiki').hidden = view !== 'wiki' || !open;
  $('deals').hidden = view !== 'deals';
  $('stats').hidden = view !== 'brain';
  $('welcome').hidden = view === 'deals' || paths().length > 0 || dealGraph.deals > 0 || !$('kickoff').hidden;
  if (view === 'deals') dealReview.render();
  if (view === 'wiki') renderWiki();
  if (view === 'trust') renderTrust();
}

function sidebar() {
  const list = $('files'); list.replaceChildren();
  const query = $('search').value.trim().toLowerCase();
  const badge = (path) => { const s = B.trust(brain.files[path]); return el('i', { class: 'st ' + s, title: s === 'scanned' ? 'Scanned' : s === 'cleaned' ? 'Hidden text was removed' : 'Not scanned yet' }); };
  const row = (path, label, meta, cls = '') => el('li', {}, el('button', { class: `file-row ${cls}${path === open ? ' is-open' : ''}`, type: 'button', 'aria-current': path === open ? 'page' : 'false', onclick: () => openWiki(path) },
    el('b', {}, label, badge(path)), meta ? el('span', { text: meta }) : null));
  let visibleDeals = 0;
  for (const [path, page] of dealGraph.pages) {
    const { deal, note } = page;
    if (note) {
      if (query && [note.title, note.text, note.url].some(text => text?.toLowerCase().includes(query))) {
        visibleDeals++;
        list.append(el('li', {}, el('button', { type: 'button', class: 'file-row col' + (path === open ? ' is-open' : ''), 'aria-current': path === open ? 'page' : 'false', onclick: () => openWiki(path) },
          el('b', { text: note.title }), el('span', { text: deal.name + ' · ' + page.ref }))));
      }
      continue;
    }
    if (query && !(deal.name + ' ' + stageSummary(deal)).toLowerCase().includes(query)) continue;
    visibleDeals++;
    list.append(el('li', {}, el('button', { type: 'button', class: 'file-row' + (path === open ? ' is-open' : ''), 'aria-current': path === open ? 'page' : 'false', onclick: () => openWiki(path) },
      el('b', { text: deal.name }), el('span', { text: currentStage(deal).name }))));
  }
  if (query) {
    const hits = paths().filter((p) => p.toLowerCase().includes(query) || brain.files[p].text.toLowerCase().includes(query)).slice(0, 40);
    if (!hits.length && !visibleDeals) list.append(el('li', { class: 'muted' }, 'Nothing found. ',
      el('button', { type: 'button', class: 'quiet', text: 'Clear search', onclick: () => {
        $('search').value = ''; sidebar(); $('search').focus();
      } })));
    for (const p of hits) {
      const text = brain.files[p].text; const at = text.toLowerCase().indexOf(query);
      const snip = at < 0 ? '' : text.slice(Math.max(0, at - 30), at + 60).replace(/\s+/g, ' ').replace(/\[\[|\]\]/g, '');
      list.append(el('li', {}, el('button', { class: 'file-row col' + (p === open ? ' is-open' : ''), type: 'button', onclick: () => openWiki(p) }, el('b', { text: B.titleOf(brain, p) }), el('span', { class: 'snip', text: (p.includes('/') ? p.split('/')[0] + '/ · ' : '') + (snip ? '…' + snip + '…' : '') }))));
    }
    return;
  }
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
  $('deal-legend').hidden = !dealGraph.deals;
  graph.labels = paths().length + dealGraph.pages.size <= 60;
  drawBrainGraph(graph, brain, dealGraph, highlight);
  $('link-topic').disabled = !paths().some(p => p !== 'README.md' && !B.isTopic(p));
  if (selectedDots) paintTopicSelection();
  $('stats').textContent = graphSummary(brain, dealGraph);
  $('company').textContent = brain.company ? `${brain.company} · company brain` : 'Your company brain';
  sidebar();
  const empty = paths().length === 0;
  $('welcome').hidden = view === 'deals' || !empty || dealGraph.deals > 0 || !$('kickoff').hidden;
  if (view === 'deals') dealReview.render();
  $('export').disabled = empty && !dealGraph.deals;
  $('new-note').disabled = empty && !dealGraph.deals;
  $('new-note').textContent = empty && dealGraph.deals ? 'Create a brain' : '+ New note';
  if (view === 'wiki') renderWiki();
  if (view === 'trust') renderTrust();
}

// ---- wiki ------------------------------------------------------------
function openWiki(path, mode = 'push') {
  if (!Object.hasOwn(brain.files, path) && !dealGraph.pages.has(path)) return;
  open = path; editing = false; graph.select(path);
  const page = dealGraph.pages.get(path);
  if (page) dealReview.pick(page.deal.id);
  const target = page ? 'deals' : 'wiki';
  sidebar(); setView(target, mode); $(target).scrollTop = 0;
  $(target).focus({ preventScroll: true });
}

function trustBadge(file) {
  const s = B.trust(file);
  const text = s === 'unscanned' ? 'Not scanned yet · open Trust to scan' : s === 'cleaned' ? `Scanned · ${plural(file.scan.removed, 'hidden item')} removed · ${when(file.scan.at)}` : `Scanned · no hidden text found · ${when(file.scan.at)}`;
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

let ownWrites = 0; // storage events caused by this page's own saves
async function commit(next, { highlight = null } = {}) { ownWrites++; brain = await B.save(next); fail(''); draw({ highlight }); }

// ---- writes: every one of them goes through review() and then the gate in brain.js --------
async function saveEdit(text) {
  const path = open; const expected = brain.files[path]; const inspection = T.inspect(text);
  const how = await review({ title: 'Saving your edit', subject: path, checks: inspection.checks, findings: inspection.findings });
  if (!how) return;
  try {
    const saved = await B.changeBrain(next => {
      if (!B.samePage(next.files[path], expected)) throw new Error('This page changed. Reopen it before editing.');
      B.setText(next, path, text, 'edit', how === 'keep');
    });
    brain = saved.brain;
  } catch (err) { fail(err.message); return; }
  await T.record({ source: 'edit', title: path, found: inspection.findings.length, decision: outcome('Saved', inspection, how), findings: inspection.findings });
  editing = false; draw({ highlight: path }); blink();
}

function newNote(preset = {}) {
  let pasted = [];
  const type = el('select', { id: 'n-type' });
  const picker = categoryPicker(type, brain, preset.type || 'note');
  const title = el('input', { id: 'n-title', type: 'text', maxlength: '120' });
  const text = el('textarea', { id: 'n-text', maxlength: '4000', style: 'min-height:140px' });
  const hint = el('p', { class: 'muted', text: 'Do not save passwords, keys, bank details or ID numbers.' });
  text.addEventListener('paste', (e) => {
    const html = e.clipboardData && e.clipboardData.getData('text/html');
    if (!html) return;
    const read = F.readHtml(html); pasted = pasted.concat(read.hidden).slice(0, 30);
    if (read.hidden.length) { e.preventDefault(); document.execCommand('insertText', false, read.text); hint.textContent = `${plural(read.hidden.length, 'hidden piece')} in the copied page left out. The scan will list them.`; }
  });
  const close = sheet($('sheet'), { modal: true, title: 'New note', intro: 'KOBO scans your note on save.', body: [
    el('div', { class: 'field' }, el('label', { for: 'n-type', text: 'File under' }), type, picker.input),
    el('div', { class: 'field' }, el('label', { for: 'n-title', text: 'Title' }), title),
    el('div', { class: 'field' }, el('label', { for: 'n-text', text: 'Text' }), text), hint],
  actions: [{ label: 'Scan and save', primary: true, run: async (shut) => {
    if (!text.value.trim()) { text.focus(); return; }
    const category = picker.value();
    if (!category) return;
    const values = { type: category, title: title.value, text: text.value };
    shut();
    const inspection = T.inspect(values.text, { hidden: pasted.length ? pasted : null });
    const how = await review({ title: 'Saving your note', subject: values.title || 'New note', checks: inspection.checks, findings: inspection.findings });
    const body = how === 'keep' ? inspection.textKept : inspection.text;
    const removed = inspection.findings.length - (how === 'keep' ? inspection.wording : 0);
    if (!how || !body.trim()) return;
    try {
      const saved = await B.changeBrain(next => B.capture(next, { type: values.type, title: values.title, text: body, scan: { removed, kept: how === 'keep' }, keepWording: how === 'keep' }));
      const path = saved.result; brain = saved.brain;
      await T.record({ source: 'note', title: B.display(path), found: inspection.findings.length, decision: outcome('Saved', inspection, how), findings: inspection.findings });
      draw({ highlight: path }); blink(); openWiki(path);
    } catch (err) { fail(err.message === 'brain_full' ? 'This brain has reached 200 files. Export it and start a new one.' : 'That could not be saved. Nothing was changed.'); }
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
  const notChecked = report.items.filter((x) => !x.inspection);
  const kinds = {}; for (const x of notChecked) { const ext = (/\.([a-z0-9]{1,6})$/i.exec(x.name) || [, 'other'])[1].toLowerCase(); kinds[ext] = (kinds[ext] || 0) + 1; }
  const room = Math.max(0, B.MAX_FILES - paths().length - 1);
  const addable = report.items.filter((x) => x.inspection && x.text && x.text.trim()).slice(0, Math.min(room, 100));
  sheet($('sheet'), { title: `${name}: ${plural(report.total, 'file')}`, intro: `${report.checked} checked for hidden text, ${report.flagged} flagged. ${notChecked.length ? `${notChecked.length} listed only (${Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${n} .${k}`).join(', ')}): this version checks .md, .txt, .html and .docx.` : ''}`,
    body: [tree, findings.length ? el('h4', { class: 'sec', text: 'Hidden text found' }) : null, findings.length ? findingList(findings, 6) : null,
      el('p', { class: 'muted', text: addable.length ? `Adding puts the visible text of ${plural(addable.length, 'checked file')} into the brain as pages under documents/. Hidden text stays out. The originals are not changed.` : 'There is nothing to add from this folder.' })],
    actions: [...(addable.length ? [{ label: `Add ${plural(addable.length, 'file')} to the brain`, primary: true, run: (shut) => add(shut, false) }] : []),
      ...(addable.some((x) => x.inspection.wording) ? [{ label: 'Add, keeping flagged wording', run: (shut) => add(shut, true) }] : []),
      { label: 'Close', run: (shut) => { shut(); if (view === 'trust') renderTrust(); } }] });
  async function add(shut, keepWording) {
    shut();
    const folderScan = { id: crypto.randomUUID(), name: name.slice(0, 255), at: Date.now() };
    try {
      const saved = await B.changeBrain(next => {
        if (!Object.keys(next.files).length) next.company = name.slice(0, 80);
        let last = null;
        for (const item of addable) {
          const kept = keepWording && item.inspection.wording > 0;
          last = B.addDocument(next, { folderScan, name: item.name, relPath: item.path, text: kept ? item.textKept : item.text,
            removed: item.inspection.findings.length - (kept ? item.inspection.wording : 0), keepWording: kept });
        }
        return last;
      });
      brain = saved.brain; draw({ highlight: saved.result }); blink(); setView('brain');
    } catch (err) { fail(err.message === 'brain_full' ? 'Brain full. Free up space and scan again.' : err.message); }
  }
}

async function pickFolder() {
  fail('');
  if (!window.showDirectoryPicker) { $('folder-input').click(); return; }
  let handle;
  try { handle = await window.showDirectoryPicker({ mode: 'read' }); } catch { return; } // user closed the dialog
  const status = el('p', { class: 'muted', text: 'Listing files…' });
  const shut = sheet($('sheet'), { title: 'Scanning a folder', body: [status] });
  let list;
  try { list = await F.walk(handle, (n) => { status.textContent = `Listing files… ${n}`; }); } catch { shut(); fail('The folder could not be read.'); return; }
  shut();
  await folderScan(list, handle.name || 'Folder');
}
// Used by the automated tests, which cannot operate the system folder dialog.
window.koboScanHandle = async (handle) => folderScan(await F.walk(handle), handle.name || 'Folder');

function reviewRemoval(paths, group) {
  confirmPageRemoval($('sheet'), brain, paths, group, async reviewed => {
    const saved = await B.changeBrain(next => B.deletePages(next, reviewed));
    brain = saved.brain;
    if (view === 'wiki' && (!open || reviewed.has(open))) {
      open = null; editing = false; graph.select(null); setView('brain', 'replace');
    }
    draw();
  });
}

// ---- trust view ------------------------------------------------------
async function renderTrust() {
  entries = await T.log();
  const host = $('trust'); const inner = el('div', { class: 'trust-in' });
  const files = paths().filter((p) => p !== 'README.md');
  const count = (state) => files.filter((p) => B.trust(brain.files[p]) === state).length;
  inner.append(el('h1', { text: 'Trust checks' }),
    el('p', { text: 'Local rules check for hidden text and instructions aimed at AI.' }),
    el('div', { class: 'tiles' }, el('div', { class: 'tile' }, el('b', { text: String(count('scanned') + count('cleaned')) }), el('span', { text: 'files scanned' })), el('div', { class: 'tile cleaned' }, el('b', { text: String(count('cleaned')) }), el('span', { text: 'had hidden text removed' })), el('div', { class: 'tile' }, el('b', { text: String(count('unscanned')) }), el('span', { text: 'not scanned yet' }))),
    el('div', { class: 'row' }, el('button', { class: 'btn primary', id: 'scan-brain', type: 'button', onclick: scanBrain, ...(files.length ? {} : { disabled: '' }) }, 'Scan brain'), el('button', { class: 'btn', id: 'scan-folder', type: 'button', onclick: pickFolder }, 'Scan a folder'), el('button', { class: 'btn', id: 'try-sample', type: 'button', onclick: trySample }, 'Try a sample')),
    scannedFolders(brain, reviewRemoval) || document.createDocumentFragment(),
    el('h4', { class: 'sec', text: 'Checks' }),
    el('ul', { class: 'chk-list is-static' }, ...T.CHECKS.map((c) => el('li', { class: 'chk is-ok' }, el('span', { class: 'chk-mark', text: '✓' }), el('span', { class: 'chk-label' }, el('b', { text: c.label }), el('small', { text: c.hint + (c.id === 'styling' ? ' · on web pages, copied page content, .html and .docx' : ' · on all text') })), el('span')))),
    el('p', { class: 'muted', text: '“Scanned” means the checks ran. They can miss new wording and text in images.' }),
    el('h4', { class: 'sec', text: `Scan log · ${entries.length}` }));
  if (!entries.length) inner.append(el('p', { class: 'muted', text: 'No scans yet.' }));
  else inner.append(el('ul', { class: 'log' }, ...entries.slice(0, 100).map((e) => el('li', { class: e.found ? 'found' : '' },
    el('div', { class: 'top' }, el('b', {}, e.title || e.source, e.sample ? el('span', { class: 'sample', text: 'sample' }) : null), el('span', { class: 'meta', text: `${e.source}${e.origin ? ' · ' + e.origin : ''} · ${when(e.at)}` })),
    el('p', { class: 'dec', text: e.decision }), e.findings && e.findings.length ? el('details', {}, el('summary', { class: 'muted', text: `What was found (${e.findings.length})` }), findingList(e.findings, 12)) : null))),
    el('div', { class: 'row' }, el('button', { class: 'quiet', type: 'button', onclick: async () => { await T.clearLog(); renderTrust(); } }, 'Clear log'), el('span', { class: 'muted', text: 'Stored on this device.' })));
  host.replaceChildren(inner);
}

// ---- wiring ----------------------------------------------------------
for (const tab of document.querySelectorAll('.seg button')) tab.addEventListener('click', () => {
  if (tab.dataset.view === 'deals') {
    dealReview.openReview();
    return;
  }
  if (tab.dataset.view === 'wiki' && dealGraph.pages.has(open)) {
    open = brain.files['README.md'] ? 'README.md' : null;
    sidebar();
  }
  setView(tab.dataset.view);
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
  connectedDots = new Set();
  for (const [a, b] of graph.edges) {
    if (a === target) connectedDots.add(b);
    if (b === target) connectedDots.add(a);
  }
  for (const path of selectedDots) {
    if (connectedDots.has(path) || !brain.files[path]) selectedDots.delete(path);
  }
  $('graph-topics').replaceChildren(...topics.map(topic => el('option', { value: topic.name })));
  graph.topicSelection(selectedDots, connectedDots);
  $('topic-status').textContent = selectedDots.size ? selectedDots.size + ' selected' : 'Select note dots.';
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
    const saved = await B.changeBrain(next => B.linkTopic(next, name, members));
    brain = saved.brain;
    endTopicSelection();
    draw({ highlight: saved.result });
    showOnGraph(saved.result);
  } catch (error) {
    $('topic-error').textContent = error.message === 'brain_full' ? 'Brain full. Export before adding a topic.' : error.message;
    if (selectedDots) paintTopicSelection();
  }
};
function showOnGraph(path) {
  open = path; editing = false;
  setView('brain');
  graph.select(path);
  sidebar();
  $('graph').focus({ preventScroll: true });
}
$('show-in-brain').addEventListener('click', () => showOnGraph(open));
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
setupDrive($('drive'), $('drive-status'), $('sheet'));
setupClaude($('claude'), $('sheet'), () => brain);
$('welcome-restore').addEventListener('click', () => $('import-file').click());
$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) importFile(file).catch(err => {
  const messages = { workspace_changed: 'Your workspace changed during import. Open the backup again.', no_markdown_found: 'No Markdown files found in that ZIP.', brain_full: 'This archive exceeds the 200-file Brain limit.', zip_too_large: 'That ZIP is too large.', duplicate_path: 'Two files have the same path.' };
  fail(messages[err.message] || 'Could not restore this ZIP. Check the file and available browser storage.');
}); });
$('folder-input').addEventListener('change', (e) => { const list = F.fromInput(e.target.files); const first = e.target.files[0]; const name = first && first.webkitRelativePath ? first.webkitRelativePath.split('/')[0] : 'Folder'; e.target.value = ''; if (list.length) folderScan(list, name); });
$('capture-shortcut').addEventListener('click', async () => {
  const commands = await chrome.commands.getAll();
  const key = commands.find(c => c.name === 'capture-source')?.shortcut;
  sheet($('sheet'), { modal: true, title: 'Capture shortcut',
    intro: (key ? 'Press ' + key + ' on a web page. ' : 'Assign a shortcut in your browser. ') +
      'Select text to save a quote, or leave it unselected to save the page as a source. In Arc, choose Global beside the shortcut if In Arc doesn’t respond.',
    actions: [{ label: 'Set shortcut', primary: true, run: () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }) },
      { label: 'Done', run: close => close() }] });
});
$('update-extension').addEventListener('click', () => showUpdates($('sheet')));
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
$('start-own').addEventListener('click', () => { $('welcome').hidden = true; $('kickoff').hidden = false; $('k-company').focus(); });
$('kick-back').addEventListener('click', () => { $('kickoff').hidden = true; draw(); });

const form = $('kick-form');
function sync() {
  const isNew = form.kind.value === 'new';
  $('f-it').hidden = isNew; $('f-deciding').hidden = isNew; $('f-cofounders').hidden = !isNew; $('f-next').hidden = !isNew;
  $('l-what').textContent = isNew ? 'What are you building, and for whom?' : 'What does the company do?';
  $('f-investors').hidden = form.raising.value !== 'yes';
}
form.addEventListener('change', sync); sync();
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = new FormData(form);
  const answers = Object.fromEntries(['kind', 'company', 'what', 'name', 'role', 'storage', 'it', 'deciding', 'cofounders', 'nextStep', 'investors'].map((k) => [k, data.get(k) || '']));
  answers.tools = data.getAll('tools'); answers.raising = data.get('raising') === 'yes';
  const next = B.kickoff(answers);
  $('kickoff').hidden = true; open = null;
  await T.record({ source: 'kick-off', title: plural(Object.keys(next.files).length - 1, 'file'), found: 0, decision: 'Created from your answers' });
  await commit(next); blink(); setView('brain');
});

$('reset').addEventListener('click', async () => {
  const button = $('reset');
  if (button.dataset.armed !== '1') { button.dataset.armed = '1'; button.textContent = 'Click again to delete this brain (export first)'; setTimeout(() => { button.dataset.armed = ''; button.textContent = 'Start over'; }, 5000); return; }
  await B.reset(); await T.clearLog(); await chrome.storage.local.remove('kobo.pending'); brain = { files: {}, company: '' }; button.dataset.armed = ''; button.textContent = 'Start over'; open = null; editing = false; draw(); setView('brain');
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local') return;
  if (changes['kobo.trustlog'] && view === 'trust') renderTrust();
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
  if (ownWrites > 0 && changes['kobo.brain'].newValue) { ownWrites--; return; }
  const before = new Set(paths());
  brain = await B.load();
  const added = paths().find((p) => !before.has(p) && p !== 'README.md');
  if (open && !brain.files[open] && !dealGraph.pages.has(open)) {
    open = null; editing = false; graph.select(null);
    if (view === 'wiki') setView('brain', 'replace');
  }
  draw({ highlight: added || open });
  if (added) blink();
});

brain = await B.load();
const initialDeals = await loadDeals();
dealReview.setDeals(initialDeals);
dealGraph = dealIndex(initialDeals);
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
  const target = next || route;
  setView(['wiki', 'deals', 'trust'].includes(target) ? target : 'brain', 'replace');
  if (next === 'brain' && link && open === link) startTopicSelection(link);
}
draw();
restoreRoute();
window.addEventListener('hashchange', restoreRoute);
