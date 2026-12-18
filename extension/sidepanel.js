import { chooseCaptureDots, dotChoices, suggestParent } from './lib/capture-dots.js';
import { addWebNote } from './lib/web-note.js';
import { macEnabled, macRequest, MAC_KEY } from './lib/mac-capture.js';
import { authorizeCaptureFrame } from './lib/inline-capture.js';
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
let mac = false;
let generation = 0;
async function openMac(path, deals = false) {
  try { await macRequest({ op:'open', path, deals }); }
  catch (error) { fail(error.message); }
}
function openBrain(path) {
  if (mac) return openMac(path);
  const route = path && path !== 'README.md' ? 'brain?at=' + encodeURIComponent(path) : 'brain';
  chrome.tabs.create({ url: chrome.runtime.getURL('brain.html#' + route) });
}
const graph = new Graph($('graph'), { labels: false, onOpen: openBrain });
const brand = wordmark(); $('brand').append(brand);
let picker;
let dealList = [];
let dealGraph = dealIndex([]);
let choices = new Map();
let parentPath = '';
let manualParent = false;
function destinations() {
  choices = dotChoices(brain, dealGraph);
  const target = choices.get(parentPath);
  const deal = Boolean(target?.dealId);
  $('destination').textContent = !parentPath ? 'Brain' : target?.label || 'Choose a new dot';
  $('suggested').hidden = !target || manualParent;
  $('capture-hint').hidden = !parentPath;
  $('capture-hint').textContent = deal ? 'Save as a deal source' : target?.kind || 'This dot was removed.';
  $('category-field').hidden = $('topic-field').hidden = deal;
  $('links-field').hidden = deal || (!links.length && choices.size <= Number(Boolean(target)));
  chips();
}
function captureDeal() {
  if (step === 'edit') return dealList.find(deal => deal.id === choices.get(parentPath)?.dealId);
  if (step === 'saved') return dealGraph.pages.get(shown)?.deal;
}
$('destination').onclick = () => chooseCaptureDots($('capture-picker'), choices, parentPath, null, path => {
  parentPath = path;
  manualParent = true;
  links = links.filter(p => p !== path);
  fail('');
  destinations();
  show();
});
$('c-add').onclick = () => chooseCaptureDots($('capture-picker'), choices, parentPath, links, selected => {
  links = selected;
  fail('');
  chips();
});
$('open-deals').onclick = () => {
  const deal = captureDeal();
  if (mac) return openMac(deal && dealPath(deal), !deal);
  chrome.tabs.create({ url: chrome.runtime.getURL('brain.html#' + (deal ? encodeURI(dealPath(deal)) : 'deals')) });
};

const host = () => { try { return new URL(pending.url).hostname; } catch { return ''; } };
const fail = (m) => { $('error').textContent = m || ''; $('error').hidden = !m; };

function show() {
  $('stats').textContent = mac ? 'Mac Brain' : graphSummary(brain, dealGraph);
  $('mac-settings').hidden = !mac || !document.body.classList.contains('shortcut-review');
  $('storage-label').textContent = mac ? 'Web captures go to KOBO Brain on your Mac.' : 'Checked and saved in this browser.';
  $('capture').querySelector('[type=submit]').textContent = mac ? 'Save to Mac' : 'Save';
  $('saved').querySelector('.eyebrow').textContent = mac ? 'Saved on Mac' : 'Saved';
  $('open').textContent = step === 'saved' && shown ? (dealGraph.pages.has(shown) ? 'Open source' : 'Open note') : 'Open brain';
  $('open-deals').textContent = captureDeal() ? 'Open deal' : 'Deals';
  $('scan').hidden = step !== 'scan' && step !== 'found';
  $('found').hidden = step !== 'found';
  $('capture').hidden = step !== 'edit';
  $('graph').hidden = mac || ['edit', 'scan', 'found'].includes(step);
  $('open').classList.toggle('primary', step === 'idle' || step === 'saved');
  $('saved').hidden = step !== 'saved';
  $('link-more').hidden = mac || !savedTopic || !brain.files[savedTopic];
  $('empty').hidden = step !== 'idle';
  $('settings').disabled = !mac && Object.keys(brain.files).length === 0 && !dealGraph.deals;
  document.querySelector('.panel').classList.toggle('busy', step !== 'idle');
  $('scan').classList.toggle('is-brief', step === 'found');
}

function updateTopics() {
  $('capture-topics').replaceChildren(...B.topicPages(brain).map(t => el('option', { value: t.name })));
}
$('saved-brain').onclick = () => openBrain(shown);
$('link-more').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('brain.html#brain?link=' + encodeURIComponent(savedTopic)) });

function chips() {
  const box = $('chips'); box.replaceChildren();
  for (const path of links) {
    const name = choices.get(path)?.label || 'Removed dot';
    box.append(el('span', { class: 'chip' }, name,
      el('button', { type: 'button', 'aria-label': 'Remove link to ' + name, onclick: () => {
        links = links.filter(p => p !== path);
        chips();
      } }, '×')));
  }
}

const body = () => (keep ? inspection.textKept : inspection.text);
function edit() {
  $('capture-picker').querySelector('dialog')?.close();
  $('capture-picker').replaceChildren();
  $('capture-picker').hidden = true;
  manualParent = false;
  parentPath = suggestParent(brain, pending, body());
  step = 'edit';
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
  links = B.suggest(brain, body(), '').filter(path => path !== parentPath);
  destinations(); show(); $('c-title').focus(); $('c-title').select();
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
  const parent = parentPath;
  if (parent && !choices.has(parent)) { fail('Choose a new parent. This dot was removed.'); return; }
  const dealId = choices.get(parent)?.dealId;
  const type = dealId ? 'note' : picker.value();
  if (!type) return;
  const removed = inspection.findings.length - (keep ? inspection.wording : 0);
  const submit = $('capture').querySelector('[type=submit]');
  if (submit.disabled) return;
  submit.disabled = true;
  $('discard').disabled = true;
  const draft = pending;
  const destinationMac = mac;
  try {
    if (destinationMac !== await macEnabled() || pending !== draft || destinationMac !== mac) throw Error('Capture destination changed. Reopen this panel.');
    if (dealId && !mac) {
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
    const peers = [...links];
    const details = { type, wholePage: pending.kind === 'page', title: $('c-title').value, text: body(), url: pending.url, pageTitle: pending.pageTitle, scan: { removed, kept: keep && inspection.wording > 0, textOnly: !pending.pageScan }, keepWording: keep };
    const topicName = $('capture-topic').value.trim();
    // Legacy maps infer parents from top-level and topic references. A peer
    // chosen in Also link to must never become the parent by inference.
    const forceRoot = !parent && (manualParent || (!topicName && peers.some(p => !p.includes('/') || B.isTopic(p))));
    if (mac) {
      const current = pending;
      const key = pendingKey, store = pendingStore;
      const result = await macRequest({op:'save', id:current.captureId || String(current.at),
        details, parent, peers, topicName, forceRoot, dealId});
      if (!result.path) throw Error('Check KOBO Brain on your Mac and retry.');
      if (current !== pending) return;
      const latest = (await store.get(key))[key];
      if (latest?.at !== current.at) return;
      shown = result.path;
      const target = choices.get(parent);
      if (dealId) {
        const deal = dealList.find(d => d.id === dealId);
        dealGraph.pages.set(shown, {deal});
      }
      pending = null; savedTopic = null; step = 'saved';
      $('doc').replaceChildren(el('p', {text:target ? 'Saved under ' + target.label + '.' : details.title}));
      $('receipt').replaceChildren(receipt(lastChecks));
      fail(''); settle(); show(); window.scrollTo(0,0);
      await store.remove(key);
      return;
    }
    const saved = await B.changeBrain(async next => {
      return addWebNote(next, await loadDeals(), { details, parent, peers, topicName, forceRoot });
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
    if (err.message === 'missing_dot') fail('A dot was removed. Check your parent and links, then save again.');
    else if ((mac && err.message !== 'brain_full') || dealId || err.message === 'Choose a plain-text topic name.') fail(err.message);
    else fail(err.message === 'brain_full' ? 'This brain has reached 200 files. Export it and start a new one.' : 'That could not be saved. Nothing was changed.');
  } finally { submit.disabled = false; $('discard').disabled = false; }
});

$('open').addEventListener('click', () => {
  if (mac) return openMac(step === 'saved' ? shown : null);
  if (step === 'saved' && shown && dealGraph.pages.has(shown)) {
    chrome.tabs.create({ url: chrome.runtime.getURL('brain.html#' + encodeURI(shown)) });
  } else openBrain(step === 'saved' ? shown : null);
});
for (const id of ['settings', 'mac-settings']) {
  $(id).onclick = () => chrome.tabs.create({url:chrome.runtime.getURL('brain.html#brain?settings=1')});
}

async function refresh() {
  const run = ++generation;
  const connected = await macEnabled();
  if (run !== generation) return;
  mac = connected;
  $('retry-mac').hidden = true;
  const scoped = sessionKey && (await chrome.storage.session.get(sessionKey))[sessionKey];
  if (run !== generation) return;
  pendingStore = scoped || shortcut || embedded ? chrome.storage.session : chrome.storage.local;
  pendingKey = scoped || shortcut || embedded ? sessionKey : 'kobo.pending';
  const next = scoped || (!shortcut && !embedded && (await chrome.storage.local.get(pendingKey))[pendingKey]);
  if (run !== generation) return;
  document.body.classList.toggle('shortcut-review', Boolean(scoped || shortcut || embedded));
  $('shortcut-access').hidden = !next?.needsAccess;
  if (next?.needsAccess) {
    pending = null; step = 'idle'; show(); $('empty').hidden = true; fail('');
    if (next.url && !$('access-site').value) $('access-site').value = new URL(next.url).origin;
    return;
  }
  if (next?.error) { show(); $('empty').hidden = true; fail(next.error); return; }
  if (mac && next && next.at !== handled) {
    try {
      const result = await macRequest({op:'catalog'});
      if (run !== generation) return;
      brain = result.brain;
      dealList = result.deals;
    } catch (error) {
      if (run !== generation) return;
      step = 'idle'; show(); $('empty').hidden = true;
      $('retry-mac').hidden = false; fail(error.message); return;
    }
  } else if (!mac) {
    const [local, deals] = await Promise.all([B.load(),loadDeals()]);
    if (run !== generation) return;
    brain = local; dealList = deals;
  }
  if (!mac || next) {
    dealGraph = dealIndex(dealList);
    destinations();
    if (!mac) drawBrainGraph(graph, brain, dealGraph, shown);
  }
  if (next && next.at !== handled) { pending = next; await begin(); }
  else if (!next && pending && step !== 'saved') { pending = null; step = shown ? 'saved' : 'idle'; }
  show();
}
$('retry-mac').onclick = refresh;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[MAC_KEY]) {
    handled = 0; shown = pending = null; step = 'idle'; fail('');
    refresh(); return;
  }
  if (mac && area === 'local' && !changes['kobo.pending']) return;
  if (area === 'local' && changes['kobo.brain'] && step === 'edit') {
    brain = changes['kobo.brain'].newValue || { files: {}, company: '' };
    updateTopics();
    destinations();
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
