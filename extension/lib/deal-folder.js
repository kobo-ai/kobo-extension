import { callBrief, loadDeals } from './deals.js';

export const STATUS_KEY = 'kobo.dealFolderStatus';
const filename = 'kobo-deal.json';
const format = 'kobo-deal-v1';

async function binding(mode, operation) {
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
  await stream.write(JSON.stringify({ format, id: deal.id, name: deal.name, updated: new Date().toISOString(), brief: callBrief(deal) }));
  await stream.close();
}

function status(value) {
  return chrome.storage.local.set({ [STATUS_KEY]: value });
}

export async function connectFolder(id) {
  const folder = await window.showDirectoryPicker({ mode: 'readwrite', id: 'kobo-deal' });
  await navigator.locks.request(STATUS_KEY, async () => {
    const existing = await binding('readonly', store => store.get('active'));

    if (existing && existing.id !== id) throw new Error('Disconnect the other deal before connecting this one.');
    const deal = (await loadDeals()).find(item => item.id === id);

    if (!deal) throw new Error('This deal was removed.');
    await mirror(folder, deal);
    await binding('readwrite', store => store.put({ id, folder }, 'active'));
    await status({ id, folder: folder.name, updated: Date.now() });
  });
}

export function disconnectFolder(id) {
  return navigator.locks.request(STATUS_KEY, async () => {
    const active = await binding('readonly', store => store.get('active'));

    if (active?.id !== id) return;
    await binding('readwrite', store => store.delete('active'));
    await status(null);
  });
}

export function refreshFolder(changes) {
  return navigator.locks.request(STATUS_KEY, async () => {
    const active = await binding('readonly', store => store.get('active'));

    if (!active) return;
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
      if (await folder.queryPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('Choose the folder again to resume updates.');
      await mirror(folder, deal);
      await status({ id, folder: folder.name, updated: Date.now() });
    } catch (error) {
      await status({ id, folder: folder.name, error: error.message });
    }
  });
}
