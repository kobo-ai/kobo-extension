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
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
});

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('brain.html') });
});

// Read the marked passage inside the page so styling that hides text can be detected.
// Allowed by activeTab for this one tab after the user's click. Fails on pages Chrome protects; then only the plain text is used.
function scanPage(tab, frameId) {
  if (!tab || tab.id === undefined) return Promise.resolve(null);
  return chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [frameId || 0] }, files: ['scan-page.js'] })
    .then((results) => (results && results[0] ? results[0].result : null)).catch(() => null);
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU || !info.selectionText) return;
  // Open the panel first: it must happen inside the user gesture.
  const opened = tab && tab.id !== undefined ? chrome.sidePanel.open({ tabId: tab.id }).catch(() => null) : Promise.resolve(null);
  const base = {
    url: /^https?:\/\//i.test(info.frameUrl || '') ? info.frameUrl : (info.pageUrl || ''),
    pageTitle: tab && typeof tab.title === 'string' ? tab.title.slice(0, 200) : '',
    at: Date.now(),
  };
  scanPage(tab, info.frameId).then((page) => {
    const checked = !!(page && page.ok && typeof page.text === 'string');
    const pending = checked
      ? { ...base, text: String(page.text).slice(0, 4000), hidden: Array.isArray(page.hidden) ? page.hidden.slice(0, 20) : [], pageScan: true }
      : { ...base, text: String(info.selectionText).slice(0, 4000), hidden: [], pageScan: false };
    return chrome.storage.local.set({ 'kobo.pending': pending });
  });
  opened.then((ok) => { if (ok === null) chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html') }); });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes[DEALS_KEY] || changes['kobo.brain'])) refreshWorkspace();
  if (area === 'local' && changes[DEALS_KEY]) refreshFolder(changes[DEALS_KEY]);
});
chrome.runtime.onStartup.addListener(() => { refreshFolder(); refreshWorkspace(); });
chrome.runtime.onInstalled.addListener(() => refreshWorkspace());
