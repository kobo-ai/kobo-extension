import { authorizeCaptureFrame } from './lib/inline-capture.js';
import { downloadBackup } from './lib/backup.js';
// KOBO Brain side panel: scan the marked passage, let the user decide and edit, then save.
import { dealIndex, dealPath, sourcePath, drawBrainGraph, graphSummary } from './lib/deal-wiki.js';
import { DEALS_KEY, readDeals, loadDeals, saveDealNote } from './lib/deals.js';
import * as B from './lib/brain.js';
import * as T from './lib/trust.js';
import { Graph } from './lib/graph.js';
import { wordmark } from './lib/mark.js';
import { categoryPicker, el, renderFile } from './lib/ui.js';
import { playScan, settle, findingList, receipt } from './lib/scanview.js';

const $ = (id) => document.getElementById(id);
const embedded = window !== window.top;
if (embedded) document.body.hidden = true;
const inlineTab = embedded ? await authorizeCaptureFrame() : null;
const shortcut = !embedded && location.search === '?shortcut';
const ownTab = await chrome.tabs.getCurrent();
const panelWindow = !ownTab && (await chrome.windows.getCurrent()).id;
const sessionKey = embedded ? 'kobo.inline.' + inlineTab : shortcut ? 'kobo.capture.' + ownTab.id : panelWindow ? 'kobo.panel.' + panelWindow : null;
let pendingKey = 'kobo.pending';
let pendingStore = chrome.storage.local;
if (embedded) {
  $('close-capture').hidden = false;
  $('close-capture').onclick = async () => {
    await chrome.storage.session.remove(sessionKey);
    parent.postMessage('kobo.close', location.ancestorOrigins[0]);
  };
}
if (shortcut || embedded) document.body.classList.add('shortcut-review');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
let brain = { files: {}, company: '' };
let pending = null;      // what the service worker handed over
let inspection = null;   // its scan
let handled = 0;         // `at` of the pending item already being shown
let step = 'idle';       // idle | scan | found | edit | saved
let savedTopic = null;
let shown = null;        // last saved path
let links = [];          // chosen link targets (paths)
let lastChecks = null;
let keep = false;         // the user chose to keep flagged wording
const graph = new Graph($('graph'), { labels: false, onOpen: (path) => chrome.tabs.create({ url: chrome.runtime.getURL('brain.html#' + encodeURI(path)) }) });
const brand = wordmark(); $('brand').append(brand);
let picker;
let dealList = [];
let dealGraph = dealIndex([]);
function destinations() {
  const menu = $('destination');
  const previous = menu.value; // Never redirect a pending save to the brain if another tab removes its deal.
  menu.replaceChildren(el('option', { value: '', text: 'Company brain' }), ...dealList.map(d => el('option', { value: d.id, text: 'Deal · ' + d.name })));
  if (previous && !dealList.some(d => d.id === previous)) menu.append(el('option', { value: previous, text: 'Removed deal' }));
  menu.value = previous;
  $('destination-field').hidden = !dealList.length && !previous;
  $('category-field').hidden = $('topic-field').hidden = $('links-field').hidden = Boolean(menu.value);
}
function captureDeal() {
  if (step === 'edit') return dealList.find(deal => deal.id === $('destination').value);
  if (step === 'saved') return dealGraph.pages.get(shown)?.deal;
}
$('destination').onchange = () => {
  $('category-field').hidden = $('topic-field').hidden = $('links-field').hidden = Boolean($('destination').value);
  show();
};
$('open-deals').onclick = () => {
  const deal = captureDeal();
  chrome.tabs.create({ url: chrome.runtime.getURL('brain.html#' + (deal ? encodeURI(dealPath(deal)) : 'deals')) });
};

const host = () => { try { return new URL(pending.url).hostname; } catch { return ''; } };
const fail = (m) => { $('error').textContent = m || ''; $('error').hidden = !m; };

function show() {
  $('stats').textContent = graphSummary(brain, dealGraph);
  $('open').textContent = step === 'saved' && shown ? (dealGraph.pages.has(shown) ? 'Open source' : 'Open note') : 'Open brain';
  $('open-deals').textContent = captureDeal() ? 'Open deal' : 'Deals';
  $('scan').hidden = step !== 'scan' && step !== 'found';
  $('found').hidden = step !== 'found';
  $('capture').hidden = step !== 'edit';
  $('graph').hidden = ['edit', 'scan', 'found'].includes(step);
  $('open').classList.toggle('primary', step === 'idle' || step === 'saved');
  $('saved').hidden = step !== 'saved';
  $('link-more').hidden = !savedTopic || !brain.files[savedTopic];
  $('empty').hidden = step !== 'idle';
  $('export').disabled = Object.keys(brain.files).length === 0 && !dealGraph.deals;
  document.querySelector('.panel').classList.toggle('busy', step !== 'idle');
  $('scan').classList.toggle('is-brief', step === 'found');
}

function updateTopics() {
  $('capture-topics').replaceChildren(...B.topicPages(brain).map(t => el('option', { value: t.name })));
}
$('link-more').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('brain.html#brain?link=' + encodeURIComponent(savedTopic)) });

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
  $('destination').value = ''; destinations();
  step = 'edit';
  $('links-field').open = false;
  $('capture-checks').open = false;
  $('capture-checks').querySelector('div').replaceChildren(receipt(inspection.checks));
  $('capture-topic').value = '';
  updateTopics();
  const whole = pending.kind === 'page';
  $('capture-kind').textContent = whole ? 'Save page as source' : 'Save passage';
  $('quote').textContent = body();
  $('origin').textContent = [pending.pageTitle, host()].filter(Boolean).join(' · ') + (pending.truncated ? ' · Partial capture (length limit)' : '') + (pending.pageScan ? '' : ' · text checked (page styling could not be checked)');
  $('c-title').value = (whole && pending.pageTitle || body().split(/\s+/).slice(0, 6).join(' ')).slice(0, 120);
  picker?.input.remove();
  picker = categoryPicker($('c-type'), brain);
  $('c-type').after(picker.input);
  links = B.suggest(brain, body(), '');
  chips(); show(); $('c-title').focus(); $('c-title').select();
}

async function begin() {
  const current = pending;
  handled = pending.at; fail(''); keep = false;
  inspection = T.inspect(pending.text, { hidden: pending.pageScan ? pending.hidden || [] : null });
  lastChecks = inspection.checks;
  if (!inspection.findings.length && inspection.textKept.trim()) { settle(); edit(); return; }
  step = 'scan'; show();
  const total = await playScan($('scan'), inspection.checks, { subject: [pending.pageTitle, host()].filter(Boolean).join(' · ') });
  if (pending !== current) return;
  if (!inspection.textKept.trim()) {
    $('found-head').textContent = 'Nothing visible to save';
    $('found-why').textContent = 'Select a passage with visible text.';
    $('found-list').replaceChildren(findingList(inspection.findings));
    $('keep-clean').disabled = true; $('keep-wording').hidden = true;
    step = 'found'; show(); return;
  }
  if (total) {
    const hidden = inspection.findings.length - inspection.wording;
    $('found-head').textContent = hidden ? 'Hidden text found' : 'Flagged wording';
    $('found-why').textContent = hidden && inspection.wording ? 'KOBO removes hidden text. Choose whether to keep the visible AI instructions.'
      : hidden ? 'KOBO removes hidden text before saving.'
        : 'This may be an AI instruction. Keep it if you intended to save it.';
    $('keep-clean').textContent = 'Continue with cleaned text';
    $('keep-wording').hidden = !inspection.wording;
    $('keep-clean').disabled = !inspection.text.trim(); $('found-list').replaceChildren(findingList(inspection.findings)); step = 'found'; show(); return;
  }
  if (pending === current) edit();
}

async function drop() {
  await pendingStore.remove(pendingKey);
  pending = null; inspection = null;
  $('quote').textContent = ''; $('origin').textContent = ''; $('c-title').value = '';
  $('found-list').replaceChildren(); $('scan').replaceChildren(); settle(); step = shown ? 'saved' : 'idle'; show();
}

$('keep-clean').addEventListener('click', () => { keep = false; settle(); edit(); });
$('keep-wording').addEventListener('click', () => { keep = true; settle(); edit(); });
$('cancel').addEventListener('click', drop);
$('discard').addEventListener('click', drop);

$('capture').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!pending || !inspection) return;
  const dealId = $('destination').value;
  const type = dealId ? 'note' : picker.value();
  if (!type) return;
  const removed = inspection.findings.length - (keep ? inspection.wording : 0);
  const submit = $('capture').querySelector('[type=submit]');
  if (submit.disabled) return;
  submit.disabled = true;
  try {
    if (dealId) {
      const deal = dealList.find(d => d.id === dealId);
      const captureId = 'web-' + pending.at;
      await saveDealNote(dealId, { captureId, pageTitle: pending.pageTitle, title: $('c-title').value.trim() || pending.pageTitle || 'Web passage', text: body(), url: B.sourceURL(pending.url) }, keep);
      await pendingStore.remove(pendingKey);
      pending = null; savedTopic = null; shown = sourcePath(dealId, captureId); step = 'saved';
      graph.select(shown);
      $('doc').replaceChildren(el('p', { text: 'Saved to ' + deal.name + '.' }));
      $('receipt').replaceChildren(receipt(lastChecks));
      settle(); show(); return;
    }
    const details = { type, wholePage: pending.kind === 'page', title: $('c-title').value, text: body(), url: pending.url, pageTitle: pending.pageTitle, links, scan: { removed, kept: keep && inspection.wording > 0, textOnly: !pending.pageScan }, keepWording: keep };
    const topicName = $('capture-topic').value.trim();
    const saved = await B.changeBrain(next => {
      const path = B.capture(next, details);
      const topic = topicName ? B.linkTopic(next, topicName, [path]) : null;
      return { path, topic };
    });
    brain = saved.brain;
    const { path, topic } = saved.result;
    savedTopic = topic;
    await T.record({ source: 'page', title: B.display(path), origin: host(), found: removed, decision: `Saved${removed ? ` without ${plural(removed, 'hidden item')}` : ''}${keep && inspection.wording ? `${removed ? ',' : ''} flagged wording kept` : ''}`, findings: inspection.findings });
    await pendingStore.remove(pendingKey);
    pending = null; shown = path; step = 'saved';
    drawBrainGraph(graph, brain, dealGraph, path);
    $('receipt').replaceChildren(receipt(lastChecks));
    $('doc').replaceChildren(renderFile(path, brain.files[path].text, { exists: (p) => p in brain.files, onOpen: (p) => chrome.tabs.create({ url: chrome.runtime.getURL('brain.html#' + encodeURI(p)) }) }));
    settle(); show(); graph.blink(); window.scrollTo(0, 0);
    brand.classList.remove('blink-now'); void brand.offsetWidth; brand.classList.add('blink-now');
  } catch (err) {
    if (dealId || err.message === 'Choose a plain-text topic name.') fail(err.message);
    else fail(err.message === 'brain_full' ? 'This brain has reached 200 files. Export it and start a new one.' : 'That could not be saved. Nothing was changed.');
  } finally { submit.disabled = false; }
});

$('open').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('brain.html#' + (step === 'saved' && shown ? encodeURI(shown) : 'brain')) }));
$('export').addEventListener('click', () => downloadBackup().catch(() => fail('Could not export the backup. Try again.')));

async function refresh() {
  brain = await B.load();
  dealList = await loadDeals(); destinations();
  dealGraph = dealIndex(dealList);
  drawBrainGraph(graph, brain, dealGraph, shown);
  const scoped = sessionKey && (await chrome.storage.session.get(sessionKey))[sessionKey];
  pendingStore = scoped || shortcut || embedded ? chrome.storage.session : chrome.storage.local;
  pendingKey = scoped || shortcut || embedded ? sessionKey : 'kobo.pending';
  const next = scoped || (!shortcut && !embedded && (await chrome.storage.local.get(pendingKey))[pendingKey]);
  document.body.classList.toggle('shortcut-review', Boolean(scoped || shortcut || embedded));
  $('shortcut-access').hidden = !next?.needsAccess;
  if (next?.needsAccess) {
    pending = null; step = 'idle'; show(); $('empty').hidden = true; fail('');
    if (next.url && !$('access-site').value) $('access-site').value = new URL(next.url).origin;
    return;
  }
  if (next?.error) { show(); $('empty').hidden = true; fail(next.error); return; }
  if (next && next.at !== handled) { pending = next; await begin(); }
  else if (!next && pending && step !== 'saved') { pending = null; step = shown ? 'saved' : 'idle'; }
  show();
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes['kobo.brain'] && step === 'edit') {
    brain = changes['kobo.brain'].newValue || { files: {}, company: '' };
    updateTopics();
  }
  if (area === 'local' && changes[DEALS_KEY]) {
    dealList = readDeals(changes[DEALS_KEY].newValue);
    dealGraph = dealIndex(dealList);
    if (shown?.startsWith('@deals/') && !dealGraph.pages.has(shown)) shown = null;
    destinations();
    drawBrainGraph(graph, brain, dealGraph, shown);
    show();
  }
  if (((area === 'session' && changes[sessionKey]) || (!shortcut && area === 'local' && changes['kobo.pending'])) || (area === 'local' && changes['kobo.brain'] && !['edit', 'found', 'scan'].includes(step))) refresh(); });
refresh();

async function allowShortcutSite(all) {
  const status = $('access-status');
  let origins = ['http://*/*', 'https://*/*'];
  if (!all) {
    try {
      const raw = $('access-site').value.trim();
      const site = new URL(raw.includes('://') ? raw : 'https://' + raw);
      if (!['http:', 'https:'].includes(site.protocol) || site.hostname.includes('*')) throw Error();
      origins = [site.protocol + '//' + site.hostname + '/*'];
    } catch { status.textContent = 'Enter a website address.'; return; }
  }
  status.textContent = 'Confirm site access in your browser.';
  try {
    const allowed = await chrome.permissions.request({ origins });
    if (!allowed) { status.textContent = 'Site access was declined. You can try again.'; return; }
    status.textContent = 'Opening your capture…';
    const result = await chrome.runtime.sendMessage({ type: 'kobo.resumeCapture', key: sessionKey });
    if (result?.error) status.textContent = result.error;
  } catch { status.textContent = 'Your browser could not grant site access.'; }
}
$('allow-site').onclick = () => allowShortcutSite(false);
$('allow-websites').onclick = () => allowShortcutSite(true);

if (embedded) {
  document.body.hidden = false;
  parent.postMessage('kobo.open', location.ancestorOrigins[0]);
}
