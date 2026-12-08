// One service worker owns the destination and serializes writes to it.
import { driveDocument } from './drive-document.js';

const KEY = 'kobo.drive';
const BRAIN = 'kobo.brain';
const ALARM = 'kobo.drive.retry';
const API = 'https://www.googleapis.com';
const MIME = 'application/vnd.google-apps.document';

class DriveError extends Error {
  constructor(status, text) { super(text); this.status = status; }
}

async function token() {
  try {
    const { token } = await chrome.identity.getAuthToken({ interactive: false });
    if (token) return token;
  } catch (error) {
    if (!navigator.onLine || /network|connection|offline/i.test(error.message)) throw new Error('Google is offline.');
  }
  throw new DriveError('auth', 'Reconnect your Google account to resume saving.');
}

async function request(path, options, signal) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const access = await token();
    const response = await fetch(API + path, { ...options, signal, redirect: 'error', credentials: 'omit', cache: 'no-store',
      headers: { ...options.headers, Authorization: 'Bearer ' + access } });
    if (response.ok) return response.json();
    if (response.status === 401) {
      await chrome.identity.removeCachedAuthToken({ token: access });
      continue;
    }
    if (response.status === 404) throw new DriveError('missing', 'The document is unavailable. Check your Google account or disconnect and create a new copy.');
    const details = await response.json().catch(() => ({}));
    const reason = details.error?.errors?.[0]?.reason;
    if (response.status === 429 || (response.status === 403 && ['rateLimitExceeded', 'userRateLimitExceeded'].includes(reason))) {
      throw new DriveError('throttled', 'Drive is rate limited. KOBO will retry.');
    }
    if (response.status === 403) {
      throw new DriveError('blocked', 'Google denied access. Check Drive API access, storage and permission to edit this document.');
    }
    if (response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) {
      throw new DriveError('blocked', 'Google could not save this document. Your local pages are intact.');
    }
    throw new Error('Drive is unavailable. KOBO will retry.');
  }
  throw new DriveError('auth', 'Reconnect your Google account to resume saving.');
}

async function destination(state, signal, save) {
  // A worker can stop after Google creates the file but before its ID is stored.
  // Search for our persisted marker before creating, including on the first retry.
  const query = new URLSearchParams({ q: `trashed = false and mimeType = '${MIME}' and appProperties has { key='koboSync' and value='${state.key}' }`,
    fields: 'files(id)', pageSize: '1' });
  const result = await request('/drive/v3/files?' + query, {}, signal);
  if (result.files.length) return result.files[0].id;
  if (state.creating) {
    throw new DriveError('retry', 'Waiting for Google to confirm the new document. KOBO will check again. Disconnect and reconnect to start a new copy.');
  }
  state.creating = true;
  await save({ ...state, status: 'syncing' });
  try {
    const file = await request('/drive/v3/files?fields=id', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'KOBO Brain', mimeType: MIME, appProperties: { koboSync: state.key } }) }, signal);
    return file.id;
  } catch (error) {
    // Definitive rejections can be retried. After a lost response, keep looking up
    // the marker rather than creating a second Doc while Drive indexes the first.
    if (error instanceof DriveError && error.status !== 'retry') state.creating = false;
    throw error;
  }
}

async function upload(id, html, signal) {
  // Drive converts HTML into a native Google Doc. Updating preserves the file ID and sharing settings.
  const boundary = 'kobo-' + crypto.randomUUID();
  const body = ['--' + boundary, 'Content-Type: application/json; charset=UTF-8', '',
    JSON.stringify({ mimeType: MIME }), '--' + boundary, 'Content-Type: text/html; charset=UTF-8', '', html,
    '--' + boundary + '--', ''].join('\r\n');
  if (new Blob([body]).size > 5_000_000) throw new RangeError('This brain exceeds the Drive upload limit. Your previous Drive copy is intact.');
  const file = await request('/upload/drive/v3/files/' + encodeURIComponent(id) + '?uploadType=multipart&fields=id,trashed', {
    method: 'PATCH', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body }, signal);
  if (file.id !== id) throw new Error('Drive did not confirm the document ID.');
  if (file.trashed) throw new DriveError('missing', 'Restore the KOBO Brain document from Drive trash, then choose Sync now.');
}

export function startDriveSync() {
  const store = chrome.storage.local;
  let queue = Promise.resolve();
  let active;
  let scheduled = false;
  let generation = 0;
  let stopping = false;
  const enqueue = operation => {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  };
  const save = state => store.set({ [KEY]: state });
  const stop = async () => { await store.remove(KEY); await chrome.alarms.clear(ALARM); };
  function disconnect() {
    generation++;
    stopping = true;
    active?.abort();
    return enqueue(async () => {
      try { await stop(); } finally { stopping = false; }
    });
  }

  async function sync(force = false) {
    const epoch = generation;
    const data = await store.get([KEY, BRAIN]);
    const state = data[KEY];
    if (!state || stopping || epoch !== generation) return;
    if (!data[BRAIN]) { await stop(); return; }
    if (!force && ['auth', 'missing', 'blocked'].includes(state.status)) return;
    active = new AbortController();
    const deadline = setTimeout(() => active?.abort(), 25000);
    try {
      const html = driveDocument(data[BRAIN]);
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html));
      const hash = [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
      if (!force && state.hash === hash && state.status === 'synced') return;
      await save({ ...state, status: 'syncing', message: '' });
      if (!state.id) {
        state.id = await destination(state, active.signal, save);
        delete state.creating;
        if (epoch !== generation) return;
        await save({ ...state, status: 'syncing', message: '' });
      }
      await upload(state.id, html, active.signal);
      if (epoch === generation) await save({ ...state, hash, status: 'synced', message: '', syncedAt: Date.now() });
    } catch (error) {
      if (epoch !== generation) return;
      const status = error instanceof DriveError && error.status !== 'throttled' ? error.status : error instanceof RangeError ? 'limit' : 'retry';
      await save({ ...state, status, message: error instanceof DriveError || error instanceof RangeError ? error.message : 'Saved locally. Drive sync will retry.' });
    } finally { clearTimeout(deadline); active = null; }
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    enqueue(async () => { scheduled = false; await sync(); });
  }

  async function ensureAlarm() {
    if (!(await chrome.alarms.get(ALARM))) await chrome.alarms.create(ALARM, { periodInMinutes: 5 });
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id || sender.url?.split('#')[0] !== chrome.runtime.getURL('brain.html')) return;
    if (!['drive.connect', 'drive.sync', 'drive.disconnect'].includes(message?.type)) return;
    const work = message.type === 'drive.disconnect' ? disconnect() : enqueue(async () => {
      if (message.type === 'drive.connect') {
        const data = await store.get([KEY, BRAIN]);
        if (!Object.keys(data[BRAIN]?.files || {}).length) throw new Error('Save a page before connecting Drive.');
        if (!data[KEY]) await save({ key: crypto.randomUUID(), status: 'pending' });
        await ensureAlarm();
      }
      await sync(true);
    });
    work.then(() => reply({ ok: true }), error => reply({ error: error.message }));
    return true;
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[BRAIN]) return;
    if (!changes[BRAIN].newValue) disconnect();
    else schedule();
  });
  chrome.permissions.onRemoved.addListener(removed => {
    if (removed.origins?.includes(API + '/*')) disconnect();
  });
  chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === ALARM) schedule(); });
  async function resume() {
    if ((await store.get(KEY))[KEY]) { await ensureAlarm(); schedule(); }
  }
  chrome.runtime.onStartup.addListener(resume);
  chrome.runtime.onInstalled.addListener(resume);
}
