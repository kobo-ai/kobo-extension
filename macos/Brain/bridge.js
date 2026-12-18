import { browserRequest } from './browser.js';
import { backupBlob } from '../../extension/lib/backup.js';
import { BRAIN_KEY } from '../../extension/lib/brain.js';
import { DEALS_KEY } from '../../extension/lib/deals.js';
import { STATUS_KEY } from '../../extension/lib/deal-folder.js';
import { workspaceData } from '../../extension/lib/workspace-data.js';
import workspace from '../../extension/assets/workspace.mcpb';
import snapshot from '../../extension/assets/snapshot-template.mcpb';

export const native = (op, payload = {}) => window.webkit.messageHandlers.kobo.postMessage({op, ...payload});
export const env = await native('read');
if (!localStorage.getItem('kobo.layout')) localStorage.setItem('kobo.layout','locked');
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
let state = JSON.parse(env.json);
let revision = env.revision;
const listeners = new Set();
const keys = [BRAIN_KEY, DEALS_KEY, STATUS_KEY, 'kobo.trustlog', 'kobo.pending', 'kobo.webReceipts'];
const base64 = blob => new Promise((resolve,reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(',')[1]);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

async function get(request) {
  const result = {};
  for (const key of [].concat(request ?? keys)) if (Object.hasOwn(state,key)) result[key] = structuredClone(state[key]);
  return result;
}

// Serialize commits from the graph, pipeline, scanner and connector. Publish changes
// only after the native store has atomically replaced the previous workspace.
let pending = Promise.resolve();
async function commit(patch) {
  const next = {...state}, changes = {};
  for (const [key,value] of Object.entries(patch)) {
    if (!keys.includes(key)) throw Error('Unknown workspace field.');
    if (value === undefined) delete next[key];
    else next[key] = value;
    changes[key] = {oldValue:state[key],newValue:value};
  }
  const changed = BRAIN_KEY in changes || DEALS_KEY in changes;
  const archive = changed && (next[BRAIN_KEY]?.files || next[DEALS_KEY]?.length)
    ? await base64(backupBlob(structuredClone(next))) : '';
  revision = await native('commit',{json:JSON.stringify(next), revision, archive});
  state = next;
  for (const fn of listeners) fn(structuredClone(changes),'local');
  if (changed && state[STATUS_KEY]) await refresh();
}
function update(values, expected) {
  const patch = structuredClone(values);
  const job = pending.then(async () => {
    if (expected !== undefined && expected !== revision) throw Error('workspace_changed');
    await commit(patch);
    return revision;
  });
  pending = job.catch(() => {});
  return job;
}
export async function refresh() {
  const config = state[STATUS_KEY];
  if (!config) return;
  let error;
  try {
    await native('publish',{json:await workspaceData(config)});
  } catch {
    error = 'Claude could not refresh. The connector may still show the last saved copy.';
    await native('alert',{text:error});
  }
  await commit({[STATUS_KEY]:{...config,updated:error ? config.updated : Date.now(),error}});
}
const assets = {'assets/workspace.mcpb':workspace, 'assets/snapshot-template.mcpb':snapshot};
globalThis.chrome = {
  storage:{local:{get, set:update, remove:key => update({[key]:undefined})}, onChanged:{addListener:fn => listeners.add(fn)}},
  runtime:{getManifest:() => ({version:env.version}), getURL:path => assets[path] || path},
  tabs:{create:({url}) => { if (/^share\.html(#.*)?$/.test(url)) location.assign(url); }},
};
globalThis.koboMac = {
  pickDrive: () => native('drivePick'),
  cancelDrive: () => native('driveCancel'),
  async save(blob,name) {
    try { return await native('save',{name,data:await base64(blob)}); }
    catch (e) { await native('alert',{text:'Could not save this file. ' + e.message}); }
  },
};
if (!navigator.locks) {
  const tasks = new Map();
  Object.defineProperty(navigator,'locks',{value:{request(key,fn) {
    const task = (tasks.get(key) || Promise.resolve()).then(fn);
    tasks.set(key,task.catch(() => {}));
    return task;
  }}});
}
export function ready(action) {
  globalThis.macAction = action;
  const sharedKeys = [BRAIN_KEY, DEALS_KEY, 'kobo.trustlog'];
  globalThis.macBrowser = async request => {
    if (request.op === 'snapshot') {
      await pending;
      const data = Object.fromEntries(sharedKeys.map(key => [key,state[key]]));
      return {revision,json:JSON.stringify(data)};
    }
    if (request.op === 'catalog') {
      await pending;
      const result = await browserRequest(request);
      return {...result, revision, canImport:!state[STATUS_KEY] &&
        !Object.keys(state[BRAIN_KEY]?.files || {}).length && !state[DEALS_KEY]?.length};
    }
    return browserRequest(request, (patch, expected) => {
      if (!expected || Object.keys(patch).some(k => !sharedKeys.includes(k))) throw Error('Invalid workspace edit.');
      if (request.op === 'migrate' && (state[STATUS_KEY] || Object.keys(state[BRAIN_KEY]?.files || {}).length ||
          state[DEALS_KEY]?.length || 'kobo.trustlog' in patch)) throw Error('Mac Brain is already in use.');
      return update(patch, expected);
    });
  };
  native('ready');
}
