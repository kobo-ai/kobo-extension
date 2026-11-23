// KOBO Brain side panel: scan the marked passage, let the user decide and edit, then save.
import * as B from './lib/brain.js';
import * as T from './lib/trust.js';
import { Graph } from './lib/graph.js';
import { wordmark } from './lib/mark.js';
import { el, renderFile, download, summary } from './lib/ui.js';
import { playScan, settle, findingList, receipt } from './lib/scanview.js';

const $ = (id) => document.getElementById(id);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
let brain = { files: {}, company: '' };
let pending = null;      // what the service worker handed over
let inspection = null;   // its scan
let handled = 0;         // `at` of the pending item already being shown
let step = 'idle';       // idle | scan | found | edit | saved
let shown = null;        // last saved path
let links = [];          // chosen link targets (paths)
let lastChecks = null;
let keep = false;         // the user chose to keep flagged wording
const graph = new Graph($('graph'), { labels: false, onOpen: (path) => chrome.tabs.create({ url: chrome.runtime.getURL('brain.html#' + encodeURI(path)) }) });
const brand = wordmark(); $('brand').append(brand);
for (const [value, label] of Object.entries(B.TYPES)) $('c-type').append(el('option', { value, text: label }));

const host = () => { try { return new URL(pending.url).hostname; } catch { return ''; } };
const fail = (m) => { $('error').textContent = m || ''; $('error').hidden = !m; };

function show() {
  $('stats').textContent = summary(B.stats(brain));
  $('scan').hidden = step !== 'scan' && step !== 'found';
  $('found').hidden = step !== 'found';
  $('capture').hidden = step !== 'edit';
  $('saved').hidden = step !== 'saved';
  $('empty').hidden = step !== 'idle';
  $('export').disabled = Object.keys(brain.files).length === 0;
  document.querySelector('.panel').classList.toggle('busy', step !== 'idle');
  $('scan').classList.toggle('is-brief', step === 'found');
}

function chips() {
  const box = $('chips'); box.replaceChildren();
  for (const path of links) box.append(el('span', { class: 'chip' }, B.display(path), el('button', { type: 'button', 'aria-label': 'Remove link to ' + B.display(path), onclick: () => { links = links.filter((p) => p !== path); chips(); } }, '×')));
  const rest = Object.keys(brain.files).filter((p) => p !== 'README.md' && p !== 'AGENTS.md' && !links.includes(p)).sort();
  if (rest.length) {
    const add = el('select', { class: 'addlink', id: 'c-add', 'aria-label': 'Add a link' }, el('option', { value: '', text: '+ Add link' }), ...rest.map((p) => el('option', { value: p, text: p.replace(/\.md$/, '') })));
    add.addEventListener('change', () => { if (add.value) { links.push(add.value); chips(); } });
    box.append(add);
  }
}

const body = () => (keep ? inspection.textKept : inspection.text);
function edit() {
  step = 'edit';
  $('quote').textContent = body();
  $('origin').textContent = [pending.pageTitle, host()].filter(Boolean).join(' · ') + (pending.pageScan ? '' : ' · this page could not be checked for hidden styling, the text was checked');
  $('c-title').value = body().split(/\s+/).slice(0, 6).join(' ').slice(0, 120);
  $('c-type').value = 'note';
  links = B.suggest(brain, body(), '');
  chips(); show(); $('c-title').focus(); $('c-title').select();
}

async function begin() {
  handled = pending.at; fail(''); keep = false;
  inspection = T.inspect(pending.text, { hidden: pending.pageScan ? pending.hidden || [] : null });
  lastChecks = inspection.checks;
  step = 'scan'; show();
  const total = await playScan($('scan'), inspection.checks, { subject: [pending.pageTitle, host()].filter(Boolean).join(' · ') });
  if (!pending || handled !== pending.at) return;
  if (!inspection.text.trim()) { $('found-list').replaceChildren(findingList(inspection.findings), el('p', { class: 'muted', text: 'Nothing visible is left to save.' })); $('keep-clean').disabled = true; step = 'found'; show(); return; }
  if (total) {
    const hidden = inspection.findings.length - inspection.wording;
    $('found-head').textContent = hidden ? 'Hidden text found · nothing saved yet' : 'Flagged wording · nothing saved yet';
    $('found-why').textContent = hidden && inspection.wording ? 'This passage contains text you cannot see, and wording that reads like an instruction to an AI. Hidden text is always left out. The wording is visible on the page, so you decide.'
      : hidden ? 'This passage contains text you cannot see. A person reading the page never sees it. An AI reading your brain would.'
        : 'This wording reads like an instruction to an AI. The rule can be wrong: if it is an ordinary sentence, keep it.';
    $('keep-clean').textContent = hidden ? (inspection.wording ? 'Save without flagged text' : 'Save without hidden text') : 'Save without it';
    $('keep-wording').hidden = !inspection.wording;
    $('keep-clean').disabled = false; $('found-list').replaceChildren(findingList(inspection.findings)); step = 'found'; show(); return;
  }
  await new Promise((r) => setTimeout(r, 500));
  edit();
}

async function drop(decision) {
  if (pending && decision) await T.record({ source: 'page', title: pending.pageTitle || host() || 'Web page', origin: host(), found: inspection ? inspection.findings.length : 0, decision, findings: inspection ? inspection.findings : [] });
  await chrome.storage.local.remove('kobo.pending');
  pending = null; inspection = null; settle(); step = shown ? 'saved' : 'idle'; show();
}

$('keep-clean').addEventListener('click', () => { keep = false; settle(); edit(); });
$('keep-wording').addEventListener('click', () => { keep = true; settle(); edit(); });
$('cancel').addEventListener('click', () => drop('Cancelled, nothing stored'));
$('discard').addEventListener('click', () => drop(inspection && inspection.findings.length ? 'Discarded, nothing stored' : ''));

$('capture').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!pending || !inspection) return;
  const removed = inspection.findings.length - (keep ? inspection.wording : 0);
  try {
    const path = B.capture(brain, { type: $('c-type').value, title: $('c-title').value, text: body(), url: pending.url, pageTitle: pending.pageTitle, links, scan: { removed, kept: keep && inspection.wording > 0, textOnly: !pending.pageScan }, keepWording: keep });
    await B.save(brain);
    await T.record({ source: 'page', title: B.display(path), origin: host(), found: removed, decision: `Saved${removed ? ` without ${plural(removed, 'hidden item')}` : ''}${keep && inspection.wording ? `${removed ? ',' : ''} flagged wording kept` : ''}`, findings: inspection.findings });
    await chrome.storage.local.remove('kobo.pending');
    pending = null; shown = path; step = 'saved';
    graph.set(Object.keys(brain.files), B.links(brain), { highlight: path }); graph.status((p) => B.trust(brain.files[p]));
    $('receipt').replaceChildren(receipt(lastChecks));
    $('doc').replaceChildren(renderFile(path, brain.files[path].text, { exists: (p) => p in brain.files, onOpen: (p) => chrome.tabs.create({ url: chrome.runtime.getURL('brain.html#' + encodeURI(p)) }) }));
    settle(); show(); graph.blink(); window.scrollTo(0, 0);
    brand.classList.remove('blink-now'); void brand.offsetWidth; brand.classList.add('blink-now');
  } catch (err) {
    fail(err.message === 'brain_full' ? 'This brain has reached 200 files. Export it and start a new one.' : 'That could not be saved. Nothing was changed.');
  }
});

$('open').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('brain.html' + (shown ? '#' + encodeURI(shown) : '')) }));
$('export').addEventListener('click', () => download(B.exportZip(brain), 'kobo-brain.zip'));

async function refresh() {
  brain = await B.load();
  graph.set(Object.keys(brain.files), B.links(brain), { highlight: shown });
  graph.status((p) => B.trust(brain.files[p]));
  const next = (await chrome.storage.local.get('kobo.pending'))['kobo.pending'] || null;
  if (next && next.at !== handled) { pending = next; await begin(); }
  else if (!next && pending && step !== 'saved') { pending = null; step = shown ? 'saved' : 'idle'; }
  show();
}
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes['kobo.pending'] || (changes['kobo.brain'] && step !== 'edit' && step !== 'found' && step !== 'scan'))) refresh(); });
refresh();
