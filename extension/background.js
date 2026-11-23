// KOBO Brain service worker: toolbar click opens the brain, right-click saves a selection.
const MENU = 'kobo-save-selection';

chrome.runtime.onInstalled.addListener(() => {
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
    url: typeof info.pageUrl === 'string' ? info.pageUrl.slice(0, 500) : '',
    pageTitle: tab && typeof tab.title === 'string' ? tab.title.slice(0, 200) : '',
    at: Date.now(),
  };
  scanPage(tab, info.frameId).then((page) => {
    const checked = !!(page && page.ok && page.text);
    const pending = checked
      ? { ...base, text: String(page.text).slice(0, 4000), hidden: Array.isArray(page.hidden) ? page.hidden.slice(0, 20) : [], pageScan: true }
      : { ...base, text: String(info.selectionText).slice(0, 4000), hidden: [], pageScan: false };
    return chrome.storage.local.set({ 'kobo.pending': pending });
  });
  opened.then((ok) => { if (ok === null) chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html') }); });
});
