import { mountCapture } from './lib/inline-capture.js';
import { readPage } from './scan-page.js';
import { DEALS_KEY } from './lib/deals.js';
import { refreshWorkspace } from './lib/workspace.js';
import { refreshFolder } from './lib/deal-folder.js';
import { startDriveSync } from './lib/drive-sync.js';

if (chrome.runtime.getManifest().oauth2?.client_id) startDriveSync();

// KOBO Brain service worker: toolbar click opens the brain, right-click saves a selection.
const MENU = 'kobo-save-selection';

chrome.runtime.onInstalled.addListener(() => {
  // Earlier versions recorded excerpts from cancelled captures.
  chrome.storage.local.get('kobo.trustlog').then(data => {
    const entries = data['kobo.trustlog'];
    if (!Array.isArray(entries)) return;
    const kept = entries.filter(entry => !/^(Cancelled|Discarded|Nothing visible left to store)/.test(entry.decision));
    if (kept.length !== entries.length) return chrome.storage.local.set({ 'kobo.trustlog': kept });
  });
  chrome.contextMenus.create({ id: MENU, title: 'Save to KOBO brain', contexts: ['selection'] }, () => void chrome.runtime.lastError);
  chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
});

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('brain.html') });
});

// Read the marked passage inside the page so styling that hides text can be detected.
// Allowed by activeTab for this one tab after the user's click. Fails on pages Chrome protects; then only the plain text is used.
function scanPage(tab, frameId) {
  if (!tab || tab.id === undefined) return Promise.resolve(null);
  return chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [frameId || 0] }, func: readPage })
    .then((results) => (results && results[0] ? results[0].result : null)).catch(() => null);
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU || !info.selectionText) return;
  // Open the panel first: it must happen inside the user gesture.
  const opened = tab && tab.id !== undefined && chrome.sidePanel?.open ? chrome.sidePanel.open({ tabId: tab.id }).catch(() => null) : Promise.resolve(null);
  const base = {
    url: /^https?:\/\//i.test(info.frameUrl || '') ? info.frameUrl : (info.pageUrl || ''),
    pageTitle: tab && typeof tab.title === 'string' ? tab.title.slice(0, 200) : '',
    at: Date.now(), captureId: crypto.randomUUID(),
  };
  scanPage(tab, info.frameId).then((page) => {
    const checked = !!(page && page.ok && typeof page.text === 'string');
    const pending = checked
      ? { ...base, text: String(page.text).slice(0, 4000), hidden: Array.isArray(page.hidden) ? page.hidden.slice(0, 20) : [], pageScan: true }
      : { ...base, text: String(info.selectionText).slice(0, 4000), hidden: [], pageScan: false };
    return chrome.storage.session.remove('kobo.panel.' + tab?.windowId)
      .then(() => chrome.storage.local.set({ 'kobo.pending': pending }));
  });
  opened.then((ok) => { if (ok === null) chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html') }); });
});

async function captureShortcut(tab, opened) {
  const globalCommand = !tab;
  const front = await chrome.windows.getLastFocused();
  if (!front.focused || (tab && tab.windowId !== front.id)) return;
  if (globalCommand) {
    [tab] = await chrome.tabs.query({ active: true, windowId: front.id });
  }
  if (tab?.id == null) return;
  const draft = await shortcutDraft(tab);
  if (draft.needsAccess) {
    draft.requestId = crypto.randomUUID();
    // Chromium permission prompts need a regular browser window in Dia.
    const setup = await chrome.tabs.create({ windowId: tab.windowId, url: chrome.runtime.getURL('sidepanel.html?shortcut') });
    await chrome.storage.session.set({ ['kobo.waiting.' + tab.id]: draft.requestId, ['kobo.capture.' + setup.id]: draft });
    return;
  }
  const panelKey = 'kobo.panel.' + front.id;
  if (await opened) {
    await chrome.storage.session.set({ [panelKey]: draft });
    return;
  }
  if (draft.kind && await showInline(tab.id, draft)) return;
  const url = chrome.runtime.getURL('sidepanel.html?shortcut');
  // Open after reading the selection so a focus change cannot collapse it.
  const width = Math.min(440, front.width || 440);
  const window = await chrome.windows.create({ url, type: 'popup', width,
    height: Math.min(740, front.height || 740), top: front.top || 0,
    left: (front.left || 0) + (front.width || width) - width }).catch(() => null);
  const review = window?.tabs?.[0] || (window ? (await chrome.tabs.query({ windowId: window.id }))[0] : await chrome.tabs.create({ url }));
  if (review?.id != null) await chrome.storage.session.set({ ['kobo.capture.' + review.id]: draft });
}

async function showInline(tabId, draft) {
  const token = crypto.randomUUID();
  await chrome.storage.session.set({ ['kobo.inlineToken.' + tabId]: token, ['kobo.inline.' + tabId]: draft });
  try {
    const [frame] = await chrome.scripting.executeScript({ target: { tabId }, func: mountCapture,
      args: [chrome.runtime.getURL('sidepanel.html'), token] });
    if (frame?.result) return true;
  } catch { /* The website can block embedded extension frames. */ }
  await chrome.storage.session.remove(['kobo.inlineToken.' + tabId, 'kobo.inline.' + tabId]);
  return false;
}

async function shortcutDraft(tab) {
  let page, needsAccess = false;
  if (!tab.url || /^https?:\/\//i.test(tab.url)) {
    try {
      const frames = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: readPage, args: [true] });
      page = frames.find(f => f.frameId !== 0 && f.result?.ok)?.result || frames.find(f => f.frameId === 0)?.result;
    } catch {
      const site = tab.url && new URL(tab.url);
      needsAccess = !site || !(await chrome.permissions.contains({ origins: [site.protocol + '//' + site.hostname + '/*'] }));
    }
  }
  let draft;
  if (page?.ok) draft = {
    at: Date.now(), captureId: crypto.randomUUID(), kind: page.kind, url: page.url, pageTitle: (tab.title || '').slice(0, 200),
    text: page.text, hidden: page.hidden, pageScan: !page.plain, truncated: page.truncated,
  };
  else if (needsAccess) draft = { needsAccess: true, url: tab.url || '' };
  else draft = { error: page?.blockedFrame
    ? 'Right-click the selected quote in this frame and choose Save to KOBO brain.'
    : 'KOBO could not read this page. Open a regular web page and try again.' };
  return { ...draft, sourceTabId: tab.id, sourceWindowId: tab.windowId, sourceUrl: tab.url || '' };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === 'kobo.verifyInline') {
    if (sender.url !== chrome.runtime.getURL('sidepanel.html') || !sender.frameId || !sender.tab || typeof message.token !== 'string') return;
    const id = sender.tab.id, key = 'kobo.inlineToken.' + id;
    chrome.storage.session.get(key).then(async data => {
      if (data[key] !== message.token) return respond(null);
      await chrome.storage.session.remove(key);
      respond(id);
    });
    return true;
  }
  if (message?.type !== 'kobo.resumeCapture' || sender.id !== chrome.runtime.id) return;
  const key = message.key;
  if (!/^kobo\.(panel|capture)\.\d+$/.test(key)) return;
  (async () => {
    const original = (await chrome.storage.session.get(key))[key];
    if (!original?.needsAccess) throw new Error('This capture expired. Use the shortcut on the article again.');
    const waitingKey = 'kobo.waiting.' + original.sourceTabId;
    const valid = original.requestId && (await chrome.storage.session.get(waitingKey))[waitingKey] === original.requestId;
    const source = valid && await chrome.tabs.get(original.sourceTabId).catch(() => null);
    const latest = source && (!original.sourceUrl || source.url === original.sourceUrl)
      ? await shortcutDraft(source) : { error: 'The source page changed. Use the shortcut on the page you want to save.' };
    if (latest.needsAccess) throw new Error('Access is still needed for the original website.');
    await chrome.storage.session.remove(waitingKey);
    if (latest.kind && key.startsWith('kobo.capture.') && await showInline(source.id, latest)) {
      await chrome.tabs.update(source.id, { active: true });
      await chrome.windows.update(source.windowId, { focused: true });
      await chrome.tabs.remove(sender.tab.id);
    } else await chrome.storage.session.set({ [key]: latest });
  })().then(() => respond({}), err => respond({ error: err.message }));
  return true;
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'capture-source') return;
  const opened = tab?.id != null && chrome.sidePanel?.open
    ? chrome.sidePanel.open({ tabId: tab.id }).then(() => true, () => false) : false;
  return captureShortcut(tab, opened);
});
chrome.windows.onRemoved.addListener(id => chrome.storage.session.remove('kobo.panel.' + id));
// A permission dialog can outlive the page the shortcut was pressed on.
chrome.tabs.onUpdated.addListener((id, change) => {
  if (change.status === 'loading') chrome.storage.session.remove(['kobo.waiting.' + id, 'kobo.inlineToken.' + id, 'kobo.inline.' + id]);
});
chrome.tabs.onRemoved.addListener(id => chrome.storage.session.remove(['kobo.capture.' + id, 'kobo.inline.' + id, 'kobo.inlineToken.' + id, 'kobo.waiting.' + id]));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes[DEALS_KEY] || changes['kobo.brain'])) refreshWorkspace();
  if (area === 'local' && changes[DEALS_KEY]) refreshFolder(changes[DEALS_KEY]);
});
chrome.runtime.onStartup.addListener(() => { refreshFolder(); refreshWorkspace(); });
chrome.runtime.onInstalled.addListener(() => refreshWorkspace());
