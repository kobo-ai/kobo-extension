import { STATUS_KEY, binding, writeDownload } from './deal-folder.js';
import { workspaceData } from './workspace-data.js';

const filename = 'kobo-workspace.json';
const locked = fn => navigator.locks.request(STATUS_KEY, fn);
const active = () => binding('readonly', store => store.get('active'));
const status = (config, fields) => chrome.storage.local.set({ [STATUS_KEY]: {
  kind: 'workspace', id: config.id, scope: config.scope, file: config.file, folder: config.folder?.name, ...fields,
} });

async function write(config) {
  const data = await workspaceData(config);
  if (config.folder) {
    if (await config.folder.queryPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('Allow access to your custom folder again.');
    let handle;
    try {
      handle = await config.folder.getFileHandle(filename);
      const prior = JSON.parse(await (await handle.getFile()).text());
      if (prior.format !== 'kobo-workspace-v1' || (prior.id !== config.id && !prior.disconnected)) throw new Error('This folder contains another workspace.');
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
      handle = await config.folder.getFileHandle(filename, { create: true });
    }
    const stream = await handle.createWritable();
    await stream.write(data);
    await stream.close();
    return;
  }
  if (!await chrome.offscreen.hasDocument()) {
    await chrome.offscreen.createDocument({url: 'workspace-export.html', reasons: ['BLOBS'], justification: 'Save the shared KOBO workspace locally.'});
  }
  const channel = new BroadcastChannel('kobo-workspace-export');
  try {
    const ready = await chrome.runtime.sendMessage({ type: 'kobo.workspaceReady' });
    if (!ready) throw new Error('Could not prepare the workspace.');
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Workspace export timed out.')), 10000);
      channel.onmessage = event => { clearTimeout(timer); resolve(event.data); };
      channel.postMessage(new Blob([data], { type: 'application/json' }));
    });
    const file = await writeDownload('KOBO/' + config.id + '/' + filename, url);
    if (config.file && file !== config.file) throw new Error('Your Downloads folder moved. Disconnect, then reconnect Claude.');
    config.file = file;
  } finally { channel.close(); await chrome.offscreen.closeDocument(); }
}

export async function shareWorkspace(scope, previous, custom) {
  let folder;
  if (custom) folder = await window.showDirectoryPicker({ id: 'kobo-workspace', mode: 'readwrite' });
  else if (!previous?.folder || previous.kind !== 'workspace') {
    if (!await chrome.permissions.request({ permissions: ['downloads'] })) throw new Error('Allow downloads or choose a custom folder under Advanced.');
  }
  return locked(async () => {
    const old = await active();
    if (old?.id !== previous?.id) throw new Error('Sharing changed. Reopen Connect Claude.');
    const config = old?.kind === 'workspace' ? { ...old, scope } : { kind: 'workspace', id: crypto.randomUUID(), scope, folder };
    if (folder && old?.kind === 'workspace') {
      if (!old.folder || !await folder.isSameEntry(old.folder)) throw new Error('Choose your existing workspace folder.');
      config.folder = folder;
    }
    await write(config);
    await binding('readwrite', store => store.put(config, 'active'));
    await status(config, { updated: Date.now() });
    return config;
  });
}

export function refreshWorkspace() {
  return locked(async () => {
    const config = await active();
    if (config?.kind !== 'workspace') return;
    try { await write(config); await status(config, { updated: Date.now() }); }
    catch (error) { await status(config, { error: error.message }); }
  });
}

export function stopWorkspace(id) {
  return locked(async () => {
    const config = await active();
    if (config?.id !== id) return;
    let message = 'Disconnected.';
    if (config.kind === 'workspace') {
      try { await write({ ...config, disconnected: true, scope: { brain: false, deals: '' } }); }
      catch { message = 'Updates stopped. Delete the last workspace file to remove its contents.'; }
    }
    await binding('readwrite', store => store.delete('active'));
    await chrome.storage.local.remove(STATUS_KEY);
    return message;
  });
}
