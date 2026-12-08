import { el, sheet } from './ui.js';

const ORIGIN = 'https://www.googleapis.com/*';
const labels = { pending: 'Waiting to sync', syncing: 'Saving to Drive…', synced: 'Saved to Drive',
  retry: 'Waiting to retry', auth: 'Sign-in needed', missing: 'Document unavailable',
  blocked: 'Drive needs attention', limit: 'Document too large' };

export function setupDrive(button, badge, overlay) {
  if (!chrome.runtime.getManifest().oauth2?.client_id) return;
  button.hidden = false;
  let state;
  let dialog;
  let working = false;

  function paint() {
    badge.hidden = !state;
    badge.textContent = state ? labels[state.status] || 'Waiting to sync' : '';
    if (!dialog?.isConnected) return;
    dialog.replaceChildren();
    const status = el('p', { class: 'muted', role: 'status' });
    dialog.append(el('p', { text: state
      ? 'KOBO updates one Google Doc from your saved pages. Make edits in KOBO. The next sync replaces edits made in the Doc.'
      : 'Create one Google Doc with your saved pages and source links. Future changes in KOBO update this document automatically.' }));
    if (state?.id) {
      const url = 'https://docs.google.com/document/d/' + encodeURIComponent(state.id) + '/edit';
      const copy = el('button', { type: 'button', class: 'quiet', text: 'Copy link for Claude' });
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(url); copy.textContent = 'Link copied'; }
        catch { status.textContent = 'Open the Google Doc and copy its address for Claude.'; }
      };
      dialog.append(el('div', { class: 'row' },
        el('a', { href: url, target: '_blank', rel: 'noreferrer', text: 'Open KOBO Brain in Google Drive' }), copy),
        el('p', { text: 'In Claude, add this document from Google Drive to a private project once.' }));
    }
    status.textContent = state?.message || (state?.status === 'synced'
      ? 'Saved to Drive · ' + new Date(state.syncedAt).toLocaleString() : state ? labels[state.status] : '');
    const buttons = el('div', { class: 'row' });
    function action(text, type, authorize = false) {
      const control = el('button', { type: 'button', class: 'btn', text });
      control.disabled = working && type !== 'disconnect';
      control.onclick = async () => {
        working = true;
        control.disabled = true;
        let errorText;
        try {
          if (authorize) {
            if (!await chrome.permissions.request({ origins: [ORIGIN] })) throw new Error('Google Drive access was declined.');
            if (!(await chrome.identity.getAuthToken({ interactive: true })).token) throw new Error('Google sign-in was cancelled.');
          }
          const result = await chrome.runtime.sendMessage({ type: 'drive.' + type });
          if (!result?.ok) throw new Error(result?.error || 'Drive sync could not start.');
        } catch (error) { errorText = error.message; }
        finally { working = false; paint(); }
        if (errorText && dialog?.isConnected) dialog.querySelector('[role=status]').textContent = errorText;
      };
      buttons.append(control);
    }
    if (state) {
      if (state.status !== 'syncing') action(state.status === 'auth' ? 'Reconnect Google account' : 'Sync now', 'sync', state.status === 'auth');
      action('Disconnect', 'disconnect');
      dialog.append(el('p', { class: 'muted', text: 'Disconnecting stops updates and leaves the document in Drive.' }));
    } else action('Connect Google Drive', 'connect', true);
    dialog.append(status, buttons);
  }
  async function refresh() { state = (await chrome.storage.local.get('kobo.drive'))['kobo.drive']; paint(); }
  button.onclick = async () => {
    dialog = el('div', { class: 'stack' });
    sheet(overlay, { title: 'Google Drive sync', body: [dialog], actions: [{ label: 'Close', run: close => close() }] });
    await refresh();
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes['kobo.drive']) { state = changes['kobo.drive'].newValue; paint(); }
  });
  refresh();
}
