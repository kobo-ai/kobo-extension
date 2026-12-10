import { callBrief, loadDeals } from './deals.js';

export const STATUS_KEY = 'kobo.dealFolderStatus';
const filename = 'kobo-deal.json';
const format = 'kobo-deal-v1';

export async function binding(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('kobo-deal-connector', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('folders');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('folders', mode);
      const req = operation(tx.objectStore('folders'));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

function contents(deal) {
  return JSON.stringify({ format, id: deal.id, name: deal.name, updated: new Date().toISOString(), brief: callBrief(deal) });
}

async function mirror(folder, deal) {
  let file;

  try {
    file = await folder.getFileHandle(filename);
    const previous = JSON.parse(await (await file.getFile()).text());

    if (previous.format !== format || previous.id !== deal.id) throw new Error('Choose a separate folder for this deal.');
  } catch (error) {
    if (error.name !== 'NotFoundError') throw error;
    file = await folder.getFileHandle(filename, { create: true });
  }

  const stream = await file.createWritable();
  await stream.write(contents(deal));
  await stream.close();
}

// Chrome resolves the Downloads location, including a custom Downloads directory.
export async function writeDownload(relative, url) {
  if (!chrome.downloads) throw new Error('Allow downloads to resume sharing.');
  const id = await chrome.downloads.download({
    url,
    filename: relative, conflictAction: 'overwrite', saveAs: false,
  });
  try {
    for (let attempt = 0; attempt < 120; attempt++) {
      const [item] = await chrome.downloads.search({ id });
      if (!item || item.state === 'interrupted') throw new Error('The browser could not save the shared file. Try again.');
      if (item.state === 'complete') {
        if (!item.filename.replaceAll('\\', '/').endsWith('/' + relative)) {
          throw new Error('Chrome changed the file location. Use a custom folder under Advanced.');
        }
        return item.filename;
      }
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    await chrome.downloads.cancel(id);
    throw new Error('Chrome did not finish saving the deal. Try again.');
  } finally {
    // The local data URL contains the brief. Remove only this download's history entry.
    await chrome.downloads.erase({ id });
  }
}

function status(value) {
  return chrome.storage.local.set({ [STATUS_KEY]: value });
}

function syncStatus(active, result) {
  const location = active.relative ? { file: active.file } : { folder: active.folder.name };
  return status({ id: active.id, ...location, ...result });
}

// Keep existing deal-only installations current until their owner switches to the workspace.
export function refreshFolder(changes) {
  return navigator.locks.request(STATUS_KEY, async () => {
    const active = await binding('readonly', store => store.get('active'));

    if (!active || active.kind === 'workspace') return;
    const { id, folder } = active;
    const deal = (await loadDeals()).find(item => item.id === id);

    if (!deal) {
      await binding('readwrite', store => store.delete('active'));
      await status(null);

      return;
    }

    const previous = changes?.oldValue?.find(item => item.id === id);

    if (previous && JSON.stringify(previous) === JSON.stringify(deal)) return;

    try {
      if (active.relative) {
        const path = await writeDownload(active.relative, 'data:application/json;charset=utf-8,' + encodeURIComponent(contents(deal)));
        if (path !== active.file) throw new Error('Downloads moved. Reconnect and open the new connector in Claude.');
      } else {
        if (await folder.queryPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('Choose the folder again to resume updates.');
        await mirror(folder, deal);
      }
      await syncStatus(active, { updated: Date.now() });
    } catch (error) {
      await syncStatus(active, { error: error.message });
    }
  });
}
