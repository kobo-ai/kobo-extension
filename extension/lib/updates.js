import { el, sheet } from './ui.js';

const releases = 'https://github.com/verun-ai/kobo-extension/releases';

export function showUpdates(overlay) {
  const installed = chrome.runtime.getManifest();
  const status = el('p', { class: 'muted', role: 'status' });
  const done = { label: 'Done', run: close => close() };
  const dialog = (body, action) => sheet(overlay, {
    title: 'Update extension', intro: 'Installed version ' + installed.version,
    body: [...body, status], actions: [action, done], modal: true,
  });

  if (installed.update_url) {
    const apply = { label: 'Restart to update', primary: true, run: () => chrome.runtime.reload() };
    dialog([], { label: 'Check for update', primary: true, run: () => {
      chrome.runtime.requestUpdateCheck((result, details) => {
        if (!status.isConnected) return;
        if (chrome.runtime.lastError) status.textContent = 'Could not check for updates. Try again later.';
        else if (result === 'update_available') {
          dialog([], apply);
          status.textContent = 'Version ' + details.version + ' is ready. Save open edits before restarting.';
        } else status.textContent = result === 'throttled' ? 'Checked recently. Try again later.' : 'You’re up to date.';
      });
    } });
    return;
  }

  const customBuild = installed.oauth2 && chrome.runtime.id !== 'eamjipemflfmonagngmociefkigoaajl';
  const archive = installed.oauth2 ? 'kobo-drive-pilot.zip' : 'kobo-extension.zip';
  const instructions = el('ol', {},
    customBuild ? el('li', {}, 'Get the newer build from whoever provided your Drive edition.') :
      el('li', {}, 'Find a newer version in ', el('a', { href: releases, target: '_blank', rel: 'noopener' }, 'KOBO releases'), ' and download ', el('strong', {}, archive), '.'),
    el('li', {}, 'Unzip it. Copy the files into your existing KOBO extension folder, replacing the old files.'),
    el('li', {}, 'Save any open edits, reload the extension, then reopen KOBO.'),
  );
  dialog([instructions], { label: 'Reload extension', primary: true, run: async () => {
    try {
      const response = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' });
      if (!response.ok) throw new Error();
      const next = await response.json();
      if (next.name !== installed.name || next.key !== installed.key || next.oauth2?.client_id !== installed.oauth2?.client_id) {
        status.textContent = 'These files belong to a different edition. Restore the files for your installed edition.';
      } else if (next.version.localeCompare(installed.version, 'en', { numeric: true }) <= 0) {
        status.textContent = 'No newer version in this folder. Copy the new files here first.';
      } else {
        chrome.runtime.reload();
      }
    } catch {
      status.textContent = 'Could not read the update. Finish copying the files and try again.';
    }
  } });
}
