import { readBackup, backupBlob } from '../../extension/lib/backup.js';
import * as B from '../../extension/lib/brain.js';
import { DEALS_KEY, loadDeals, putDealNote } from '../../extension/lib/deals.js';
import { dealIndex, sourcePath } from '../../extension/lib/deal-wiki.js';
import { addWebNote } from '../../extension/lib/web-note.js';

const receipts = 'kobo.webReceipts';

// The picker needs titles and IDs. Never return note text, URLs or deal fields.
function catalog(brain, deals) {
  const files = Object.fromEntries(Object.keys(brain.files).map(path => [path, {text:'# ' + B.titleOf(brain,path)}]));
  return {sharedWorkspace:true, brain:{files}, deals:deals.map(({id,name,notes}) => ({
    id, name, notes:notes.map(({id,number,title}) => ({id,number,title})),
  }))};
}

async function save(brain, deals, request) {
  const {id, details, parent, peers, dealId, topicName, forceRoot} = request;
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(id) || !details?.text?.trim() || details.text.length > 200000 ||
      !Array.isArray(peers) || typeof parent !== 'string') throw Error('Invalid capture.');
  const history = (await chrome.storage.local.get(receipts))[receipts] || [];
  const previous = history.find(item => item.id === id);
  if (previous) return previous;
  const patch = {};
  let result;
  if (dealId) {
    if (dealIndex(deals).pages.get(parent)?.deal?.id !== dealId) throw Error('missing_dot');
    const captureId = 'web-' + id;
    putDealNote(deals, dealId, {captureId, title:details.title.trim() || details.pageTitle || 'Web passage',
      text:details.text, pageTitle:details.pageTitle, url:B.sourceURL(details.url)}, details.keepWording);
    patch[DEALS_KEY] = deals;
    result = {path:sourcePath(dealId,captureId)};
  } else {
    result = addWebNote(brain, deals, {details,parent,peers,topicName,forceRoot});
    patch[B.BRAIN_KEY] = brain;
  }
  // Save the receipt in the same commit, so retry after a lost reply is safe.
  const receipt = {id,...result};
  await chrome.storage.local.set({...patch,[receipts]:[...history.slice(-255),receipt]});
  return receipt;
}

async function edit(request, brain, deals, apply) {
  const patch = JSON.parse(request.json);
  const keys = Object.keys(patch);
  if (!keys.length || keys.some(k => ![B.BRAIN_KEY,DEALS_KEY,'kobo.trustlog'].includes(k))) throw Error('Invalid workspace edit.');
  if (patch['kobo.trustlog'] && (!Array.isArray(patch['kobo.trustlog']) || patch['kobo.trustlog'].length > 300))
    throw Error('Invalid scan history.');
  if (B.BRAIN_KEY in patch || DEALS_KEY in patch) {
    const next = {[B.BRAIN_KEY]:brain, [DEALS_KEY]:deals, ...patch};
    // Validate the portable representation before accepting a complete change.
    const files = next[B.BRAIN_KEY]?.files || {};
    if (Object.keys(files).some(path => !B.PATH.test(path) || typeof files[path]?.text !== 'string') ||
        !Array.isArray(next[DEALS_KEY])) throw Error('Invalid workspace edit.');
    if (Object.keys(files).length || next[DEALS_KEY].length)
      await readBackup(await backupBlob(structuredClone(next)).arrayBuffer(), true);
  }
  for (const key of keys) if (patch[key] === null) patch[key] = undefined;
  return {revision:await apply(patch,request.expected)};
}

export async function browserRequest(request,apply) {
  try {
    if (request.op === 'open') {
      if (await window.macAction({kind:request.claude ? 'claude' : request.deals ? 'deals' : 'brain',path:request.path}) === 'brain')
        throw Error('Return to Brain from the sharing preview first.');
      return {ok:true};
    }
    return await navigator.locks.request(B.BRAIN_KEY, () => navigator.locks.request(DEALS_KEY, async () => {
      const brain = await B.load(), deals = await loadDeals();
      if (request.op === 'catalog') return catalog(brain,deals);
      if (!['save','edit','migrate'].includes(request.op)) throw Error('Unknown action.');
      if (document.querySelector('dialog[open]:not(#preferences), #sheet:not([hidden]), #kickoff:not([hidden]), #wiki:not([hidden]) textarea, #topic-bar:not([hidden])'))
        throw Error('Finish the open edit or close the dialog on your Mac, then retry.');
      if (request.op === 'edit' || request.op === 'migrate') return edit(request,brain,deals,apply);
      return save(brain,deals,request);
    }));
  } catch (error) {
    return {error:error.message || 'Check KOBO Brain on your Mac and retry.'};
  }
}
