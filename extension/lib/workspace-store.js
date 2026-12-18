// Only Brain and Share opt into the Mac workspace. The service worker, capture
// picker and browser integrations have no access to this in-memory view.
import { macEnabled, macRequest, macPort, MAC_KEY, disconnectMac } from './mac-capture.js';

let remote;
export const workspace = {
  get: keys => (remote || chrome.storage.local).get(keys),
  set: values => (remote || chrome.storage.local).set(values),
  remove: key => remote ? remote.set({[key]:null}) : chrome.storage.local.remove(key),
  listen: fn => remote ? remote.listen(fn) : chrome.storage.onChanged.addListener(fn),
};
export const usingMac = () => !!remote;

export function readFromMac(op, signal) {
  return new Promise((resolve,reject) => {
    const port = macPort();
    signal?.addEventListener('abort', () => { port.disconnect(); resolve({cancelled:true}); }, {once:true});
    const parts = [];
    const decoder = new TextDecoder();
    port.onMessage.addListener(message => {
      try {
        if (message.chunk) {
          parts.push(decoder.decode(Uint8Array.from(atob(message.chunk), c=>c.charCodeAt(0)),{stream:true}));
          return;
        }
        if (message.end) message = JSON.parse(parts.join('') + decoder.decode());
        resolve(message);
      } catch (e) { reject(e); }
      finally { if (!message.chunk) port.disconnect(); }
    });
    port.onDisconnect.addListener(() => reject(Error(chrome.runtime.lastError?.message || 'Mac disconnected.')));
    port.postMessage({op});
  });
}

async function snapshot() {
  const message = await readFromMac('snapshot');
  if (!message.revision || !message.json) throw Error(message.error || 'Update KOBO Brain on your Mac.');
  return {revision:message.revision, data:JSON.parse(message.json)};
}

function problem(text, allowDisconnect = true) {
  if (document.getElementById('mac-offline')) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'mac-offline';
  dialog.className = 'sheet';
  const heading = document.createElement('h2');
  heading.textContent = 'Mac Brain unavailable';
  const description = document.createElement('p');
  description.textContent = text;
  const button = (label, run) => {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = label;
    b.onclick = run;
    return b;
  };
  dialog.append(heading,description,button('Retry',()=>location.reload()));
  if (allowDisconnect) dialog.append(button('Disconnect and use browser copy',disconnectMac));
  if (!allowDisconnect) dialog.append(button('Back to draft',()=>dialog.close()));
  else dialog.oncancel = e=>e.preventDefault();
  document.body.append(dialog);
  dialog.showModal();
}

const editing = () => document.querySelector('#wiki:not([hidden]) textarea, #sheet:not([hidden]), #kickoff:not([hidden]), #topic-bar:not([hidden]), dialog[open]:not(#preferences):not(#mac-offline)');
const locked = fn => navigator.locks.request('kobo.brain',()=>navigator.locks.request('kobo.dealReviews',fn));

export async function connectWorkspace() {
  if (globalThis.koboMac) return;
  const connected = await macEnabled();
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area !== 'local' || !(MAC_KEY in changes) || !!changes[MAC_KEY].newValue === connected) return;
    if (editing()) {
      // A different tab switched workspaces. Keep the text available to copy,
      // but never send a draft to the newly selected destination.
      const blocked = async () => { throw Error('Workspace changed. Copy your draft and reload.'); };
      const prior = remote || chrome.storage.local;
      remote = {get:keys=>prior.get(keys),set:blocked};
      const draft = document.querySelector('dialog[open] textarea, #wiki textarea, #sheet textarea');
      if (draft) { draft.focus(); draft.select(); }
      problem('Workspace switched. Copy your draft, then reload KOBO.',false);
      return;
    }
    location.reload();
  });
  if (!connected) return;
  if (document.hidden) await new Promise(resolve=>document.addEventListener('visibilitychange',resolve,{once:true}));
  let current;
  try { current = await snapshot(); }
  catch (e) {
    problem('Open the latest Mac app and retry. ' + e.message);
    // Never initialize the page against the parked browser workspace.
    throw e;
  }
  let port, scheduled = false, dirty = false, writing = Promise.resolve();
  const listeners = new Set();
  function publish(next) {
    const changes = {};
    for (const key of new Set([...Object.keys(current.data),...Object.keys(next.data)])) {
      const oldValue = current.data[key], newValue = next.data[key];
      if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) changes[key] = {oldValue,newValue};
    }
    current = next;
    if (Object.keys(changes).length) for (const fn of listeners) fn(structuredClone(changes),'local');
  }
  async function write(values) {
    if (!await macEnabled()) throw Error('Mac disconnected. Reload KOBO.');
    try {
      const result = await macRequest({op:'edit',expected:current.revision,json:JSON.stringify(values)});
      if (!result.revision) throw Error('Check KOBO on your Mac and retry.');
      const data = {...current.data,...values};
      for (const key of Object.keys(values)) if (values[key] === null) delete data[key];
      publish({data,revision:result.revision});
    } catch (e) {
      if (e.message === 'workspace_changed') {
        invalidate();
        throw Error('The Mac Brain changed. Check the latest version before saving again.');
      }
      throw e;
    }
  }
  remote = {
    async get(keys) {
      const result = {};
      for (const key of [].concat(keys)) if (key in current.data) result[key] = structuredClone(current.data[key]);
      return result;
    },
    set(values) {
      const patch = structuredClone(values);
      const job = writing.then(()=>write(patch));
      writing = job.catch(()=>{});
      return job;
    },
    listen(fn) { listeners.add(fn); },
  };

  function offline() {
    if (editing()) {
      const label = document.getElementById('mac-label');
      if (label) label.firstChild.textContent = 'Mac offline · ';
      return;
    }
    problem('Open KOBO Brain on your Mac and retry. Your browser copy is still separate.');
  }
  function invalidate() {
    dirty = true;
    if (scheduled || editing() || document.hidden) return;
    scheduled = true;
    // Same lock order as restore. Never replace an in-progress read/edit/write.
    locked(async () => {
      await writing;
      if (editing()) return;
      dirty = false;
      const next = await snapshot();
      if (editing()) { dirty = true; return; }
      publish(next);
    }).catch(offline).finally(()=>{
      scheduled = false;
      if (dirty && !editing() && !document.hidden) invalidate();
    });
  }
  function watch() {
    port?.disconnect();
    port = null;
    if (document.hidden) return;
    let channel;
    try { channel = port = macPort(); }
    catch { offline(); return; }
    channel.onMessage.addListener(message => {
      if (channel !== port) return;
      if (message.error) { channel.disconnect(); port = null; offline(); }
      else {
        const label = document.getElementById('mac-label');
        if (label && label.firstChild.textContent !== 'Connected to Mac · ') label.firstChild.textContent = 'Connected to Mac · ';
        if (message.revision !== current.revision) invalidate();
      }
    });
    channel.onDisconnect.addListener(()=>{
      void chrome.runtime.lastError;
      if (channel === port) { port = null; offline(); }
    });
    channel.postMessage({op:'watch'});
  }
  // Wait for the current editor to close before redrawing it under the user.
  new MutationObserver(()=>{
    if (dirty && !scheduled && !editing()) invalidate();
    if (!port && !document.hidden && !editing()) offline();
  }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','open']});
  document.addEventListener('visibilitychange',watch);
  window.addEventListener('pagehide',()=>port?.disconnect());
  watch();
}
